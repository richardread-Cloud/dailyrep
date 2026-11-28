import { useEffect, useState } from 'react';
import type { Go } from '../App';
import { getClaudeKey } from '../data/coachKey';
import type { CoachSuggestion, Session } from '../data/db';
import { answerSuggestion } from '../data/repo';
import { fmtWeight, type Unit } from '../domain/units';
import { libraryExercise } from '../lib/library';
import { Markdown } from './Markdown';

/**
 * Claude's review of a finished Session with next-session weight and rep targets.
 * Requested automatically the first time a finished Session is shown, then kept on the Session.
 */
export function CoachFeedback({ session, go, unit }: { session: Session; go: Go; unit: Unit }) {
  const [live, setLive] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasKey = !!getClaudeKey();
  const saved = session.feedback;

  const ask = () => {
    setError(null);
    setBusy(true);
    const onText = (t: string) => setLive(t);
    const coach = import('../data/coach');
    coach
      .then(({ reviewSession }) => reviewSession(session.id, onText))
      .catch((e: unknown) => setError(e instanceof Error && !/dynamically imported module|Importing a module script/i.test(e.message)
        ? e.message : "Couldn't load the coach. Check your signal and try again."))
      .finally(() => setBusy(false));
    return () => { void coach.then(({ stopListening }) => stopListening(session.id, onText)); };
  };

  useEffect(() => {
    // Safe to call again (e.g. on remount): a request already running for this Session is reused.
    if (saved || !hasKey || session.finishedAt === null) return;
    return ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.id]);

  if (!hasKey && !saved) {
    return (
      <section className="card stack">
        <h2 className="subtitle">Coach feedback</h2>
        <p className="small muted">Add your Claude API key in Settings and Claude will review each session you finish and suggest weights and reps for next time.</p>
        <div className="row"><button className="btn" onClick={() => go({ name: 'settings' })}>Set up in Settings</button></div>
      </section>
    );
  }

  const text = saved?.text ?? live;
  return (
    <section className="card stack" aria-live="polite">
      <div className="spread">
        <h2 className="subtitle">Coach feedback</h2>
        {busy && <span className="small muted">Claude is reviewing…</span>}
      </div>
      {text ? <Markdown text={text} /> : busy && <p className="small muted">Reading your session and history. This takes up to a minute.</p>}
      {!text && !busy && !error && <div className="row"><button className="btn" onClick={ask}>Get feedback from Claude</button></div>}
      {error && (
        <div className="notice warn">
          <span>{error}</span>
          <div className="row"><button className="btn" onClick={ask} disabled={busy}>Try again</button></div>
        </div>
      )}
      {saved?.suggestions && <Offers sessionId={session.id} list={saved.suggestions} unit={unit} />}
    </section>
  );
}

/** Claude's changes to Targets, offered one at a time; accepting one updates the Exercise straight away. */
function Offers({ sessionId, list, unit }: { sessionId: string; list: CoachSuggestion[]; unit: Unit }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changes = list.filter((x) => x.status !== 'agreed');
  const agreed = list.filter((x) => x.status === 'agreed');
  const current = changes.find((x) => x.status === 'pending');
  const answered = changes.filter((x) => x.status !== 'pending');
  const name = (id: string) => libraryExercise(id)?.name ?? 'Exercise';
  const target = (t: { weight: number | null; repMin: number; repMax: number }, id: string) => {
    const lib = libraryExercise(id);
    const reps = `${t.repMin}–${t.repMax} reps`;
    return lib?.repsOnly || t.weight === null ? reps : `${fmtWeight(t.weight, unit, lib?.equipment)} × ${reps}`;
  };
  const answer = async (exerciseId: string, accept: boolean) => {
    setSaving(true);
    setError(null);
    try { await answerSuggestion(sessionId, exerciseId, accept); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };

  return (
    <div className="stack">
      <h3 className="md-h">Next session targets</h3>
      {current && (
        <div className="notice info offer">
          <span className="small muted">Suggested change {answered.length + 1} of {changes.length}</span>
          <b>{name(current.exerciseId)}</b>
          <span className="num">{target(current.was, current.exerciseId)} → <b>{target(current, current.exerciseId)}</b></span>
          {current.reason && <span className="small">{current.reason}</span>}
          <div className="row">
            <button className="btn-primary" disabled={saving} onClick={() => answer(current.exerciseId, true)}>Accept</button>
            <button className="btn" disabled={saving} onClick={() => answer(current.exerciseId, false)}>Keep current</button>
          </div>
          {error && <span className="small" role="alert">{error}</span>}
        </div>
      )}
      {answered.map((x) => (
        <p key={x.exerciseId} className="small">
          {x.status === 'accepted' && <>✓ <b>{name(x.exerciseId)}</b> updated to {target(x, x.exerciseId)}.</>}
          {x.status === 'kept' && <><b>{name(x.exerciseId)}</b>: kept {target(x.was, x.exerciseId)}.</>}
          {x.status === 'stale' && <><b>{name(x.exerciseId)}</b> changed since this review, so the suggestion wasn't applied.</>}
        </p>
      ))}
      {agreed.length > 0 && (
        <p className="small muted">Claude agrees with the app's targets for {agreed.map((x) => `${name(x.exerciseId)} (${target(x, x.exerciseId)})`).join(', ')}.</p>
      )}
      {list.length === 0 && <p className="small muted">No target suggestions came with this review. Your targets are unchanged.</p>}
    </div>
  );
}
