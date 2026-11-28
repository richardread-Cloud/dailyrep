import { useState } from 'react';
import type { HistoryPoint, ProgressionEvent } from '../data/repo';
import { fmtWeight, type Unit } from '../domain/units';
import type { LibraryExercise } from '../lib/library';

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const TONE: Record<string, { sym: string; cls: string }> = {
  up: { sym: '▲', cls: 'good' }, prog: { sym: '▲', cls: 'good' }, top: { sym: '▲', cls: 'good' },
  hold: { sym: '=', cls: 'warn' }, none: { sym: '=', cls: 'warn' }, stall: { sym: '=', cls: 'warn' },
  deload: { sym: '▼', cls: 'bad' }, baseline: { sym: '•', cls: 'base' },
};
const SHOWN = 8;

/** Every step up, miss and Deload for one Exercise, newest first, with the reps behind each. */
export function ProgressTimeline({ events, history, lib, unit }: { events: ProgressionEvent[]; history: HistoryPoint[]; lib: LibraryExercise; unit: Unit }) {
  const [all, setAll] = useState(false);
  if (events.length < 2) return null;
  const list = [...events].reverse();
  const shown = all ? list : list.slice(0, SHOWN);
  const deloads = events.filter((e) => e.kind === 'deload').length;
  const sets = new Map(history.map((h) => [h.sessionId, h.sets]));

  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="subtitle">Progress and setbacks</h2>
        <span className="small muted">{deloads ? `${deloads} deload${deloads === 1 ? '' : 's'}` : 'No deloads'}</span>
      </div>
      <ol className="timeline">
        {shown.map((e, i) => {
          const t = TONE[e.kind] ?? TONE.none, s = sets.get(e.sessionId) ?? [];
          const top = Math.max(0, ...s.map((x) => x.weight));
          return (
            <li key={e.sessionId} className={i === shown.length - 1 ? 'tl-end' : ''}>
              <span className="small muted tl-date">{day(e.date)}</span>
              <span className="tl-rail"><span className={`tl-dot ${t.cls}`} aria-hidden="true">{t.sym}</span></span>
              <span className="tl-body">
                <span className={`tl-title${e.kind === 'deload' ? ' bad' : ''}`}>{e.summary}</span>
                {s.length > 0 && <span className="small muted">{s.map((x) => x.reps).join(', ')} reps{lib.repsOnly ? '' : ` at ${fmtWeight(top, unit, lib.equipment)}`}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {list.length > SHOWN && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button>}
    </section>
  );
}
