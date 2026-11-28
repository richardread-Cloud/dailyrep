import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Go } from '../App';
import { db } from '../data/db';
import { ReviewBanner, ReviewList } from '../components/ReviewCards';
import { BodyweightCard, NeedsAttention } from '../components/StrengthCards';
import { maybeWriteLastMonth } from '../data/reviewJob';
import { allExerciseHistories, bodyweights, getSettings, listReviews, progressionEvents, workloadData, type HistoryPoint } from '../data/repo';
import { needsAttention } from '../domain/attention';
import { ConsistencyTab, WorkloadTab } from './ProgressWorkload';
import { measureFor, recordsSet, topWeight, valueOf, type RecordKind } from '../domain/strength';
import { fmtNum } from '../domain/units';
import { libraryExercise, type LibraryExercise } from '../lib/library';

type View = 'e1rm' | 'top';
export type ProgressTab = 'strength' | 'workload' | 'consistency';
const TABS: [ProgressTab, string][] = [['strength', 'Strength'], ['workload', 'Workload'], ['consistency', 'Consistency']];
const WEEK = 7 * 86_400_000;
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const RECORD_WORDS: Record<RecordKind, string> = { e1rm: '1RM', heaviest: 'heaviest set', reps: 'most reps', volume: 'volume' };

interface Row {
  id: string;
  lib: LibraryExercise | undefined;
  history: HistoryPoint[];
  values: number[];
  suffix: string;
  now: number;
  change: number;
  pct: number;
  /** Records set in the last 7 days. */
  recent: RecordKind[];
  stall: number;
}

function row(id: string, history: HistoryPoint[], stall: number, view: View, unit: string, since: number): Row {
  const lib = libraryExercise(id);
  const measure = measureFor(lib?.equipment ?? 'barbell');
  const values = history.map((p) => (measure === 'reps' ? valueOf(p, 'reps') : view === 'top' ? topWeight(p.sets) : valueOf(p, 'e1rm')));
  // "Now" is the best of the last three Sessions, so one off day doesn't read as lost strength (as on the Exercise screen).
  const now = Math.max(...values.slice(-3));
  const change = Math.round((now - values[0]) * 10) / 10;
  const recs = recordsSet(history, measure);
  const recent = [...new Set(history.flatMap((p, i) => (p.date >= since ? recs[i] : [])))];
  return {
    id, lib, history, values, now, change, recent, stall,
    suffix: measure === 'reps' ? 'reps' : unit,
    pct: values[0] > 0 ? Math.round((change / values[0]) * 100) : 0,
  };
}

/** Progress in three tabs: each Exercise's strength trend, weekly workload, and how consistently the Lifter trains. */
export function ProgressScreen({ go, tab }: { go: Go; tab: ProgressTab }) {
  const [view, setView] = useState<View>('e1rm');
  useEffect(() => { void maybeWriteLastMonth(); }, []);
  const data = useLiveQuery(async () => ({
    histories: await allExerciseHistories(),
    states: new Map((await db.exercises.toArray()).map((e) => [e.id, e])),
    events: await progressionEvents(),
    bodyweights: await bodyweights(),
    reviews: await listReviews(),
    unit: (await getSettings()).unit,
    settings: await getSettings(),
    workload: await workloadData(),
  }), []);
  if (!data) return null;
  const since = Date.now() - WEEK;
  const rows = [...data.histories.entries()]
    .map(([id, h]) => row(id, h, data.states.get(id)?.stallCount ?? 0, view, data.unit, since))
    .sort((a, b) => b.history[b.history.length - 1].date - a.history[a.history.length - 1].date);
  const withRecords = rows.filter((r) => r.recent.length);
  const recordCount = withRecords.reduce((a, r) => a + r.recent.length, 0);
  // Records each Session set, for the Workload tab's week report.
  const recordsBySession = new Map<string, { exerciseId: string; count: number }[]>();
  for (const r of rows) {
    const recs = recordsSet(r.history, measureFor(r.lib?.equipment ?? 'barbell'));
    r.history.forEach((p, i) => { if (recs[i].length) recordsBySession.set(p.sessionId, [...(recordsBySession.get(p.sessionId) ?? []), { exerciseId: r.id, count: recs[i].length }]); });
  }
  const attention = needsAttention([...data.histories.entries()].flatMap(([id, h]) => {
    const st = data.states.get(id);
    if (!st) return [];
    return [{
      exerciseId: id, stallCount: st.stallCount, targetWeight: st.targetWeight, increment: st.increment, repsOnly: !!libraryExercise(id)?.repsOnly,
      events: (data.events.get(id) ?? []).map((e) => ({ date: e.date, kind: e.kind, nextWeight: e.nextWeight })),
      tops: h.map((p) => ({ date: p.date, weight: p.topWeight })),
    }];
  }), Date.now());
  const setTab = (t: ProgressTab) => go({ name: 'progress', tab: t });

  return (
    <main className="screen">
      <button className="back" style={{ alignSelf: 'start' }} onClick={() => go({ name: 'home' })}>‹ Home</button>
      <h1 className="title">Progress</h1>
      {rows.length > 0 && (
        <div className="tabs" role="tablist" aria-label="Progress views">
          {TABS.map(([t, label]) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{label}</button>)}
        </div>
      )}
      {rows.length > 0 && tab === 'workload' && <WorkloadTab data={data.workload} recordsBySession={recordsBySession} />}
      {rows.length > 0 && tab === 'consistency' && <ConsistencyTab data={data.workload} />}
      {tab !== 'strength' && rows.length > 0 ? null : rows.length === 0 ? (
        <div className="empty card"><p>Finish your first session to see your progress here.</p></div>
      ) : (
        <>
          <ReviewBanner reviews={data.reviews} go={go} />
          <BodyweightCard log={data.bodyweights} histories={data.histories} settings={data.settings} go={go} />
          <NeedsAttention items={attention} unit={data.unit} go={go} />
          {recordCount > 0 && (
            <section className="records-banner">
              <Trophy size={30} />
              <span className="stack" style={{ gap: 2 }}>
                <b>{recordCount} new record{recordCount === 1 ? '' : 's'} this week</b>
                <span className="small">{withRecords.map((r) => `${r.lib?.name ?? 'Exercise'} ${r.recent.map((k) => RECORD_WORDS[k]).join(', ')}`).join(' · ')}</span>
              </span>
            </section>
          )}

          <div className="spread">
            <span className="eyebrow">Show</span>
            <div className="seg seg-small" role="radiogroup" aria-label="Number shown for each exercise">
              {([['e1rm', 'Est. 1RM'], ['top', 'Top weight']] as const).map(([v, label]) => (
                <button key={v} role="radio" aria-checked={view === v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>
              ))}
            </div>
          </div>

          <div className="list">
            {rows.map((r) => {
              const last = r.history[r.history.length - 1];
              const stalled = r.stall >= 2;
              return (
                <button key={r.id} className="list-row prog-row" onClick={() => go({ name: 'exercise', id: r.id, from: { name: 'progress', tab: 'strength' } })}>
                  <span className="grow">
                    <span className="name prog-name">{r.lib?.name ?? 'Exercise'}{r.recent.length > 0 && <Trophy size={16} label="New record this week" />}</span>
                    {stalled
                      ? <span className="small stall-note">No gain in {r.stall} sessions</span>
                      : <span className="small muted" style={{ display: 'block' }}>{r.history.length} session{r.history.length === 1 ? '' : 's'} · last {day(last.date)}</span>}
                  </span>
                  <Sparkline values={r.values} warn={stalled} />
                  <span className="prog-val">
                    <span className="num">{fmtNum(r.now)} {r.suffix}</span>
                    {r.history.length < 2 ? <span className="small muted">baseline</span>
                      : r.change > 0 ? <span className="small trend-up">▲ {r.suffix === 'reps' ? `${fmtNum(r.change)} reps` : `${r.pct}%`}</span>
                        : r.change < 0 ? <span className="small trend-down">▼ {r.suffix === 'reps' ? `${fmtNum(-r.change)} reps` : `${-r.pct}%`}</span>
                          : <span className="small muted">— 0%</span>}
                  </span>
                  <span className="chev" aria-hidden="true">›</span>
                </button>
              );
            })}
          </div>
          <p className="small muted">"Now" is the best of your last three sessions; change is since each exercise's first. Bodyweight exercises show your best reps in a set.</p>
          <ReviewList reviews={data.reviews} go={go} />
        </>
      )}
    </main>
  );
}

function Sparkline({ values, warn }: { values: number[]; warn: boolean }) {
  const v = values.slice(-8);
  if (v.length < 2) return <span className="spark" aria-hidden="true" />;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((n, i) => `${(1 + (i * 70) / (v.length - 1)).toFixed(1)},${(hi === lo ? 14 : 25 - ((n - lo) / span) * 22).toFixed(1)}`).join(' ');
  return (
    <svg className={`spark${warn ? ' warn' : ''}`} width="72" height="28" viewBox="0 0 72 28" aria-hidden="true">
      <polyline points={pts} />
    </svg>
  );
}

function Trophy({ size, label }: { size: number; label?: string }) {
  return (
    <svg className="trophy" width={size} height={size} viewBox="0 0 24 24" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4z" />
      <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3" />
    </svg>
  );
}
