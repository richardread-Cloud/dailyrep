import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import type { Go } from '../App';
import { cleanKey, getClaudeKey, keyProblem, setClaudeKey } from '../data/coachKey';
import { eraseAll, exportAll, getSettings, importAll, trainingReport, updateSettings } from '../data/repo';
import { AGE_BANDS, type AgeBand } from '../domain/levels';

// Embedded test pages (inside another page's frame) can't start downloads, so only offer a file when running on its own.
const canDownload = (() => { try { return window.self === window.top; } catch { return false; } })();

export function SettingsScreen({ go }: { go: Go }) {
  const settings = useLiveQuery(() => getSettings(), []);
  const [msg, setMsg] = useState<string | null>(null);
  const [paste, setPaste] = useState<string | null>(null);
  const [confirmErase, setConfirmErase] = useState(false);
  const [report, setReport] = useState<string | null>(null);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  if (!settings) return null;

  const backupText = async () => JSON.stringify(await exportAll());
  const today = new Date().toISOString().slice(0, 10);

  const saveFile = async (text: string, name: string, type: string, title: string, setNote: (m: string) => void) => {
    const blob = new Blob([text], { type });
    // On iPhone the share sheet is the reliable way to save a file (Save to Files, AirDrop, Mail).
    const file = new File([blob], name, { type });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title }); setNote(`${title} shared.`); } catch { /* cancelled */ }
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setNote(`${title} saved. If nothing downloaded, use Copy instead.`);
  };
  const copy = async () => {
    const text = await backupText();
    try { await navigator.clipboard.writeText(text); setMsg('Backup copied. Paste it into Notes or an email to keep it safe.'); }
    catch { setPaste(text); setMsg("Couldn't copy automatically. Select the text below and copy it."); }
  };
  const copyReport = async () => {
    const text = await trainingReport();
    try { await navigator.clipboard.writeText(text); setReportMsg('Training log copied. Paste it into a chat with Claude.'); setReport(null); }
    catch { setReport(text); setReportMsg("Couldn't copy automatically. Select the text below and copy it."); }
  };
  const restore = async (text: string) => {
    try { await importAll(text); setMsg('Backup restored.'); setPaste(null); }
    catch (e) { setMsg(e instanceof Error ? e.message : 'That backup could not be read.'); }
  };

  return (
    <main className="screen">
      <button className="back" style={{ alignSelf: 'start' }} onClick={() => go({ name: 'home' })}>‹ Home</button>
      <h1 className="title">Settings</h1>

      <section className="stack">
        <span className="eyebrow">Weights in</span>
        <div className="seg" role="radiogroup" aria-label="Weight unit">
          {(['kg', 'lb'] as const).map((u) => (
            <button key={u} role="radio" aria-checked={settings.unit === u} className={settings.unit === u ? 'on' : ''} onClick={() => updateSettings({ unit: u })}>
              {u === 'kg' ? 'Kilograms (kg)' : 'Pounds (lb)'}
            </button>
          ))}
        </div>
        <p className="small muted">Changing this relabels your weights. It doesn't convert numbers you've already entered.</p>
      </section>

      <section className="card stack">
        <h2 className="subtitle">Backup</h2>
        <p className="small muted">Your training is stored on this phone only. Keep a backup until syncing arrives.</p>
        <div className="row">
          <button className="btn" onClick={copy}>Copy backup</button>
          {canDownload && <button className="btn" onClick={async () => saveFile(await backupText(), `dailyrep-backup-${today}.json`, 'application/json', 'DailyRep backup', setMsg)}>Save backup file</button>}
        </div>
        <label className="btn" style={{ textAlign: 'center' }}>
          Restore from a file
          <input type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) await restore(await f.text()); e.target.value = ''; }} />
        </label>
        {paste === null
          ? <button className="link muted" onClick={() => setPaste('')}>Restore by pasting a backup</button>
          : (
            <div className="stack">
              <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="Paste a DailyRep backup here" aria-label="Backup text" />
              <div className="row">
                <button className="btn" disabled={!paste.trim()} onClick={() => restore(paste)}>Restore this backup</button>
                <button className="btn" onClick={() => setPaste(null)}>Cancel</button>
              </div>
            </div>
          )}
        {msg && <p className="small" role="status">{msg}</p>}
      </section>

      <section className="card stack">
        <h2 className="subtitle">Analyse with Claude</h2>
        <p className="small muted">Every finished workout, your current weights and your program as readable text. Paste it into Claude and ask how you're progressing.</p>
        <div className="row">
          <button className="btn" onClick={copyReport}>Copy training log</button>
          {canDownload && <button className="btn" onClick={async () => saveFile(await trainingReport(), `dailyrep-log-${today}.md`, 'text/markdown', 'Training log', setReportMsg)}>Save as file</button>}
        </div>
        {report !== null && <textarea rows={8} readOnly value={report} aria-label="Training log" onFocus={(e) => e.target.select()} />}
        {reportMsg && <p className="small" role="status">{reportMsg}</p>}
      </section>

      <section className="card stack">
        <h2 className="subtitle">About you</h2>
        <p className="small muted">Optional. Used only to show how your lifts compare with typical strength levels for your sex, age and bodyweight. It stays on this phone.</p>
        <div className="seg" role="radiogroup" aria-label="Sex">
          {([['male', 'Man'], ['female', 'Woman'], [null, 'Prefer not to say']] as const).map(([v, label]) => (
            <button key={label} role="radio" aria-checked={(settings.sex ?? null) === v} className={(settings.sex ?? null) === v ? 'on' : ''} onClick={() => updateSettings({ sex: v })}>{label}</button>
          ))}
        </div>
        <label className="field">
          <span>Age group</span>
          <select value={settings.ageBand ?? ''} onChange={(e) => updateSettings({ ageBand: (e.target.value || null) as AgeBand | null })}>
            <option value="">Prefer not to say</option>
            {AGE_BANDS.map((a) => <option key={a} value={a}>{a === '80+' ? '80 or over' : a.replace('-', '–')}</option>)}
          </select>
        </label>
      </section>

      <CoachSettings />

      <section className="stack">
        {confirmErase ? (
          <div className="notice warn">
            <span><b>Erase everything?</b> All workouts, sessions and progress on this phone will be deleted. This can't be undone.</span>
            <div className="row">
              <button className="btn danger" onClick={async () => { await eraseAll(); go({ name: 'home' }); }}>Erase all data</button>
              <button className="btn" onClick={() => setConfirmErase(false)}>Cancel</button>
            </div>
          </div>
        ) : <button className="link muted" onClick={() => setConfirmErase(true)}>Erase all data</button>}
        <p className="small muted">DailyRep {__APP_VERSION__} · data stays on this device</p>
      </section>
    </main>
  );
}

/** The Lifter's Anthropic API key for the Coach. It stays in this browser and is left out of backups. */
function CoachSettings() {
  const [saved, setSaved] = useState(getClaudeKey());
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  /** Ask Anthropic whether the key works. Resolves to the problem, or null when it's fine. */
  const check = async (key: string): Promise<string | null> => {
    setChecking(true);
    try { return await (await import('../data/coach')).testClaudeKey(key); }
    catch { return "Couldn't load the coach. Check your signal and try again."; }
    finally { setChecking(false); }
  };
  const save = async () => {
    const problem = keyProblem(draft);
    if (problem) { setNote(problem); return; }
    setNote('Checking the key with Anthropic…');
    const result = await check(cleanKey(draft));
    if (result && !result.startsWith("Couldn't reach") && !result.startsWith("Couldn't load")) { setNote(result); return; }
    setClaudeKey(draft);
    setSaved(getClaudeKey());
    setDraft('');
    setNote(result ? `Key saved, but it couldn't be checked: ${result}` : 'Key works and is saved. Claude will review each session you finish.');
  };
  const test = async () => setNote((await check(saved)) ?? 'Key works. Anthropic accepted it.');
  const remove = () => { setClaudeKey(''); setSaved(''); setNote('Key removed. Sessions won’t be sent to Claude.'); };

  return (
    <section className="card stack">
      <h2 className="subtitle">Coach feedback from Claude</h2>
      <p className="small muted">
        When you finish a session, DailyRep sends its log and your training history to Claude, which reviews the session and suggests
        weights and reps for next time. This uses your own Anthropic API key, charged to your Anthropic account (a few cents per session).
        Create one at console.anthropic.com. The key stays on this phone and isn’t included in backups.
      </p>
      {saved ? (
        <div className="stack">
          <span className="small num">Key saved: {saved.slice(0, 14)}…{saved.slice(-4)} ({saved.length} characters)</span>
          <div className="row">
            <button className="btn" disabled={checking} onClick={test}>{checking ? 'Checking…' : 'Test key'}</button>
            <button className="btn" onClick={remove}>Remove key</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <input type="text" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="sk-ant-api03-…" aria-label="Anthropic API key"
            value={draft} onChange={(e) => setDraft(e.target.value)} style={{ flex: 1 }} />
          <button className="btn" disabled={!draft.trim() || checking} onClick={save}>{checking ? 'Checking…' : 'Save key'}</button>
        </div>
      )}
      {note && <p className="small" role="status">{note}</p>}
    </section>
  );
}
