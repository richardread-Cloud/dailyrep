import { useState } from 'react';
import type { Go } from '../App';
import type { Bodyweight, Settings } from '../data/db';
import { LevelBar, LevelChip, levelFor, levelName, LevelsExplainer, LevelsPrompt } from './Levels';
import { logBodyweight, type HistoryPoint } from '../data/repo';
import { bodyweightAt, timesBodyweight, type Attention } from '../domain/attention';
import { currentStrength, valueOf } from '../domain/strength';
import { fmtNum, type Unit } from '../domain/units';
import { libraryExercise } from '../lib/library';

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ago = (t: number) => {
  const d = Math.floor((Date.now() - t) / 86_400_000);
  return d <= 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
};
const name = (id: string) => libraryExercise(id)?.name ?? 'Exercise';

/** The Lifter's bodyweight, and each barbell lift's Estimated 1RM as a multiple of it. */
export function BodyweightCard({ log, histories, settings, go }: { log: Bodyweight[]; histories: Map<string, HistoryPoint[]>; settings: Settings; go: Go }) {
  const unit = settings.unit;
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const latest = log[log.length - 1];
  const save = async () => {
    try { await logBodyweight(Number(text)); setEditing(false); setText(''); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  };

  // Barbell lifts only: a dumbbell's weight is per hand and a machine's stack isn't comparable to bodyweight.
  const lifts = latest ? [...histories.entries()]
    .filter(([id]) => libraryExercise(id)?.equipment === 'barbell')
    .map(([id, h]) => {
      const now = currentStrength(h, 'e1rm')!;
      const ratio = timesBodyweight(now.now, latest.weight);
      const firstBw = bodyweightAt(log, h[0].date) ?? latest.weight;
      const was = timesBodyweight(valueOf(h[0], 'e1rm'), firstBw);
      return { id, ratio, was, firstDate: h[0].date, sessions: h.length, e1rm: now.now, level: levelFor(id, now.now, settings, latest.weight) };
    })
    .sort((a, b) => b.ratio - a.ratio)
    .slice(0, 6) : [];

  const input = (
    <div className="row" style={{ flexWrap: 'nowrap' }}>
      <label className="field" style={{ flex: 1 }}>
        <span>Bodyweight ({unit})</span>
        <input type="number" inputMode="decimal" min={0} step="any" value={text} placeholder={latest ? fmtNum(latest.weight) : unit}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && Number(text) > 0) void save(); }} />
      </label>
      <button className="btn" style={{ alignSelf: 'end' }} disabled={!(Number(text) > 0)} onClick={save}>Save</button>
      {latest && <button className="btn" style={{ alignSelf: 'end' }} onClick={() => { setEditing(false); setError(null); }}>Cancel</button>}
    </div>
  );

  if (!latest) {
    return (
      <section className="card stack">
        <h2 className="subtitle">Strength for your size</h2>
        <p className="small muted">Add your bodyweight to see each lift as a multiple of it, e.g. a squat of 1.5× bodyweight, and how it compares with typical levels for your size and age. It stays on this phone.</p>
        {input}
        {error && <p className="small" role="alert">{error}</p>}
      </section>
    );
  }

  return (
    <section className="card stack" style={{ gap: 14 }}>
      <div className="spread">
        <span className="stack" style={{ gap: 0 }}>
          <span className="eyebrow">Bodyweight</span>
          <span className="num bw-now">{fmtNum(latest.weight)} {unit}</span>
          <span className="small muted">Updated {ago(latest.at)}</span>
        </span>
        {!editing && <button className="btn" onClick={() => setEditing(true)}>Update</button>}
      </div>
      {editing && input}
      {error && <p className="small" role="alert">{error}</p>}
      {lifts.length > 0 && (
        <>
          <div className="stack" style={{ gap: 0 }}>
            <h2 className="subtitle">Strength for your size</h2>
            {lifts.some((l) => l.level) && <span className="small muted">{lifts.find((l) => l.level)!.level!.profile}</span>}
          </div>
          {(!settings.sex || !settings.ageBand) && <LevelsPrompt go={go} needsBodyweight={false} />}
          {lifts.map((l) => l.level ? (
            <div key={l.id} className="rel">
              <div className="spread">
                <span className="name">{name(l.id)}</span>
                <LevelChip level={l.level.placement.level} />
              </div>
              <LevelBar info={l.level} label={name(l.id)} />
              <div className="spread small">
                <span className="muted">{fmtNum(l.e1rm)} {unit} est. 1RM · {l.ratio.toFixed(2)}×</span>
                <b>{l.level.placement.next ? `${levelName(l.level.placement.next.level)} at ${fmtNum(Math.round(l.level.placement.next.weight))} ${unit}` : 'Top level'}</b>
              </div>
            </div>
          ) : (
            <div key={l.id} className="rel">
              <div className="spread">
                <span className="name">{name(l.id)}</span>
                <span><span className="num rel-val">{l.ratio.toFixed(2)}</span> <span className="small muted">× bodyweight</span></span>
              </div>
              <span className="rel-track" role="img" aria-label={`${l.ratio.toFixed(2)} times bodyweight`}>
                <span className="rel-bar" style={{ width: `${Math.min(100, (l.ratio / 2.5) * 100)}%` }} />
                <i style={{ left: '40%' }} /><i style={{ left: '60%' }} /><i style={{ left: '80%' }} />
              </span>
              <span className="small muted">
                {l.sessions < 2 ? 'First session: your starting point'
                  : l.ratio > l.was ? `Up from ${l.was.toFixed(2)}× on ${day(l.firstDate)}`
                    : l.ratio < l.was ? `Down from ${l.was.toFixed(2)}× on ${day(l.firstDate)}` : `Same as ${day(l.firstDate)}`}
              </span>
            </div>
          ))}
          {lifts.some((l) => l.level) && (
            <div className="level-key small muted" aria-hidden="true"><span>Active</span><span>Beginner</span><span>Inter­mediate</span><span>Advanced</span><span>Elite</span></div>
          )}
          {lifts.some((l) => !l.level) && <div className="spread small muted"><span>Marks at 1×, 1.5× and 2×</span><span>est. 1RM ÷ bodyweight</span></div>}
          {lifts.some((l) => l.level) && <LevelsExplainer />}
        </>
      )}
    </section>
  );
}

/** Exercises about to Deload, recently Deloaded, or stuck on reps, each linking to its screen. */
export function NeedsAttention({ items, unit, go }: { items: Attention[]; unit: Unit; go: Go }) {
  if (!items.length) return null;
  const w = (n: number) => `${fmtNum(n)} ${unit}`;
  return (
    <section className="attention">
      <div className="spread">
        <h2 className="subtitle">Needs attention</h2>
        <span className="small attention-count">{items.length} exercise{items.length === 1 ? '' : 's'}</span>
      </div>
      {items.map((a) => (
        <button key={`${a.kind}-${a.exerciseId}`} className="attention-item" onClick={() => go({ name: 'exercise', id: a.exerciseId, from: { name: 'progress', tab: 'strength' } })}>
          <span className="spread">
            <b>{name(a.exerciseId)}</b>
            <span className={`small attention-tag ${a.kind}`}>
              {a.kind === 'stalling' ? `Stalled · ${a.misses} sessions` : a.kind === 'deloaded' ? `Deloaded ${day(a.date)}` : 'No more reps'}
            </span>
          </span>
          <span className="small">
            {a.kind === 'stalling' && `No progress at ${w(a.target)}${a.since ? ` since ${day(a.since)}` : ''}. If next session doesn't progress, it deloads to ${w(a.deloadTo)} and builds back up.`}
            {a.kind === 'deloaded' && `Dropped from ${w(a.from)} to ${w(a.to)}. ${a.now >= a.best ? `Back to ${w(a.now)}, matching or beating your old best.` : `Now at ${w(a.now)}, ${fmtNum(a.best - a.now)} ${unit} below your old best.`}`}
            {a.kind === 'stuck' && '3 sessions without more reps. Try a lower rep range or an easier variation for a while.'}
          </span>
          <span className="small attention-link">{a.kind === 'stalling' ? 'Alternatives and rep range ›' : 'See its history ›'}</span>
        </button>
      ))}
    </section>
  );
}
