import { useState } from 'react';
import { updateSettings, type WorkloadData } from '../data/repo';
import { fmtNum } from '../domain/units';
import { addWeeks, averagePerWeek, DAY, groupStatus, streak, weekStart, weeks, type GroupStatus, type Week } from '../domain/workload';
import { GROUPS, libraryExercise } from '../lib/library';

const short = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const groupOf = (id: string) => libraryExercise(id)?.group;
const STATUS: Record<GroupStatus, string> = { none: 'None', under: 'Under', on: 'On target', over: 'Above' };
const CHART_WEEKS = 8;

function weekLabel(start: number, thisWeek: number): string {
  if (start === thisWeek) return 'This week';
  if (start === addWeeks(thisWeek, -1)) return 'Last week';
  return `${short(start)} – ${short(addWeeks(start, 1) - DAY)}`;
}

/** Sets, volume and muscle-group balance for one week at a time, compared with the weeks before. */
export function WorkloadTab({ data, recordsBySession }: { data: WorkloadData; recordsBySession: Map<string, { exerciseId: string; count: number }[]> }) {
  const [offset, setOffset] = useState(0);
  const [chart, setChart] = useState<'volume' | 'sets'>('volume');
  const now = Date.now();
  const thisWeek = weekStart(now);
  const firstWeek = weekStart(Math.min(...data.sessions.map((s) => s.startedAt)));
  const selected = addWeeks(thisWeek, offset);
  const history = weeks(data.sessions, data.sets, groupOf, selected, CHART_WEEKS);
  const week = history[history.length - 1], prev = history[history.length - 2];
  const recs = data.sessions.filter((s) => s.startedAt >= week.start && s.startedAt < addWeeks(week.start, 1)).flatMap((s) => recordsBySession.get(s.id) ?? []);
  const recordCount = recs.reduce((a, r) => a + r.count, 0);
  const recordExercises = new Set(recs.filter((r) => r.count).map((r) => r.exerciseId)).size;
  const goal = data.weeklyGoal;
  const [tMin, tMax] = data.groupTarget;

  return (
    <>
      <section className="report">
        <div className="spread">
          <span className="stack" style={{ gap: 0 }}>
            <span className="eyebrow">Week report</span>
            <span className="report-week">{weekLabel(week.start, thisWeek)}</span>
          </span>
          <span className="row" style={{ gap: 4 }}>
            <button className="report-nav" aria-label="Previous week" disabled={selected <= firstWeek} onClick={() => setOffset(offset - 1)}>‹</button>
            <button className="report-nav" aria-label="Next week" disabled={offset >= 0} onClick={() => setOffset(offset + 1)}>›</button>
          </span>
        </div>

        <div className="row" style={{ gap: 16, flexWrap: 'nowrap' }}>
          <Ring done={week.sessions} goal={goal} />
          <span className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
            <b style={{ fontSize: 18 }}>{week.sessions >= goal ? 'Weekly goal met' : offset === 0 ? `${goal - week.sessions} to go this week` : 'Short of your goal'}</b>
            <span className="small report-muted">
              {week.sessions ? `Trained ${week.days.map((d) => ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d]).join(', ')}. ` : 'No sessions. '}Your goal is {goal} a week.
            </span>
          </span>
        </div>

        <div className="report-tiles">
          <Tile label={`Volume (${data.unit})`} value={week.volume.toLocaleString()} delta={pctDelta(week.volume, prev.volume)} />
          <Tile label="Sets" value={String(week.sets)} delta={numDelta(week.sets, prev.sets)} />
          <Tile label="Records" value={String(recordCount)} delta={recordCount ? { text: `in ${recordExercises} exercise${recordExercises === 1 ? '' : 's'}`, tone: '' } : null} />
        </div>
        {prev.sessions + week.sessions > 0 && <span className="small report-muted" style={{ marginTop: -8 }}>Arrows compare with the week before.</span>}

        <div className="stack" style={{ gap: 8 }}>
          <span className="eyebrow">Muscle balance · sets</span>
          <div className="balance">
            {GROUPS.map((g) => {
              const n = week.byGroup[g] ?? 0, a = Math.min(1, n / tMax);
              return (
                <div key={g} className={`balance-tile${n ? '' : ' none'}`} style={n ? { background: `rgba(248, 127, 59, ${(0.2 + a * 0.8).toFixed(2)})`, color: a > 0.55 ? '#2c2c24' : undefined } : undefined}>
                  <span className="small" style={{ fontWeight: 600 }}>{g}</span>
                  <span className="num balance-n">{n}</span>
                </div>
              );
            })}
          </div>
          <span className="small report-muted">Brighter means more sets. Your target is {tMin}–{tMax} per group a week.</span>
        </div>
      </section>

      <section className="card stack">
        <div className="spread">
          <h2 className="subtitle">Weekly {chart}</h2>
          <div className="seg seg-small" role="radiogroup" aria-label="Chart shows" style={{ minWidth: 160 }}>
            {(['volume', 'sets'] as const).map((c) => <button key={c} role="radio" aria-checked={chart === c} className={chart === c ? 'on' : ''} onClick={() => setChart(c)}>{c === 'volume' ? 'Volume' : 'Sets'}</button>)}
          </div>
        </div>
        <WeekBars weeks={history} value={(w) => (chart === 'volume' ? w.volume : w.sets)} suffix={chart === 'volume' ? data.unit : 'sets'} />
        <p className="small muted">Volume is weight × reps. Bodyweight exercises add sets and reps but no weight.</p>
      </section>

      <section className="stack">
        <h2 className="subtitle">Muscle groups</h2>
        <div className="list">
          {GROUPS.map((g) => {
            const n = week.byGroup[g] ?? 0, st = groupStatus(n, data.groupTarget);
            const names = (week.exercisesByGroup[g] ?? []).map((id) => libraryExercise(id)?.name ?? 'Exercise');
            return (
              <div key={g} className="group-row">
                <span className="grow" style={{ minWidth: 0 }}>
                  <span className="name" style={{ display: 'block' }}>{g}</span>
                  <span className="small muted group-ex">{names.length ? names.join(', ') : `Not trained ${offset === 0 ? 'this week' : 'that week'}`}</span>
                </span>
                <MiniBars values={history.map((w) => w.byGroup[g] ?? 0)} max={Math.max(tMax, ...history.map((w) => w.byGroup[g] ?? 0))} />
                <span className="num group-n">{n}</span>
                <span className={`chip chip-${st}`}>{STATUS[st]}</span>
              </div>
            );
          })}
        </div>
        <p className="small muted">Working sets per group. Each exercise counts toward its main group. Small bars: the last {CHART_WEEKS} weeks.</p>
      </section>

      <section className="card stack">
        <h2 className="subtitle">Your targets</h2>
        <div className="spread">
          <span>Sessions a week</span>
          <div className="stepper">
            <button aria-label="Fewer sessions a week" disabled={goal <= 1} onClick={() => updateSettings({ weeklyGoal: goal - 1 })}>−</button>
            <output>{goal}</output>
            <button aria-label="More sessions a week" disabled={goal >= 7} onClick={() => updateSettings({ weeklyGoal: goal + 1 })}>+</button>
          </div>
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <span>Sets per muscle group a week</span>
          <div className="row" style={{ flexWrap: 'nowrap', justifyContent: 'space-between' }}>
            <div className="stepper">
              <button aria-label="Lower the minimum" disabled={tMin <= 1} onClick={() => updateSettings({ groupTarget: [tMin - 1, tMax] })}>−</button>
              <output>{tMin}</output>
              <button aria-label="Raise the minimum" disabled={tMin >= tMax} onClick={() => updateSettings({ groupTarget: [tMin + 1, tMax] })}>+</button>
            </div>
            <span className="muted">to</span>
            <div className="stepper">
              <button aria-label="Lower the maximum" disabled={tMax <= tMin} onClick={() => updateSettings({ groupTarget: [tMin, tMax - 1] })}>−</button>
              <output>{tMax}</output>
              <button aria-label="Raise the maximum" disabled={tMax >= 40} onClick={() => updateSettings({ groupTarget: [tMin, tMax + 1] })}>+</button>
            </div>
          </div>
        </div>
        <p className="small muted">10–20 sets per group is common guidance for building muscle; a 2-day program like bone strength training starts at 6–12.</p>
      </section>
    </>
  );
}

/** Which days were trained, month by month, with the streak and average. */
export function ConsistencyTab({ data }: { data: WorkloadData }) {
  const [monthOffset, setMonthOffset] = useState(0);
  const now = new Date();
  const first = new Date(Math.min(...data.sessions.map((s) => s.startedAt)));
  const month = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const monthsBack = (now.getFullYear() - first.getFullYear()) * 12 + now.getMonth() - first.getMonth();
  const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  const trained = new Map<string, number>();
  for (const s of data.sessions) { const k = key(new Date(s.startedAt)); trained.set(k, (trained.get(k) ?? 0) + 1); }
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const lead = (month.getDay() + 6) % 7;
  const inMonth = data.sessions.filter((s) => { const d = new Date(s.startedAt); return d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth(); }).length;
  const run = streak(data.sessions, data.weeklyGoal, now.getTime());
  const todayKey = key(now);

  return (
    <>
      <section className="card stack">
        <div className="spread">
          <button className="report-nav light" aria-label="Previous month" disabled={-monthOffset >= monthsBack} onClick={() => setMonthOffset(monthOffset - 1)}>‹</button>
          <span className="stack" style={{ gap: 0, justifyItems: 'center' }}>
            <h2 className="subtitle">{month.toLocaleDateString(undefined, { month: 'long', year: monthOffset && month.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })}</h2>
            <span className="small muted">{inMonth} session{inMonth === 1 ? '' : 's'}</span>
          </span>
          <button className="report-nav light" aria-label="Next month" disabled={monthOffset >= 0} onClick={() => setMonthOffset(monthOffset + 1)}>›</button>
        </div>
        <div className="cal" role="grid" aria-label={`Training days in ${month.toLocaleDateString(undefined, { month: 'long' })}`}>
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="cal-head" aria-hidden="true">{d}</span>)}
          {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const d = new Date(month.getFullYear(), month.getMonth(), i + 1), k = key(d), n = trained.get(k) ?? 0;
            const future = d.getTime() > now.getTime();
            return (
              <span key={k} className={`cal-day${n ? ' on' : ''}${future ? ' future' : ''}${k === todayKey ? ' today' : ''}`}
                aria-label={`${d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}${n ? `, ${n > 1 ? `${n} sessions` : 'trained'}` : ''}`}>{i + 1}</span>
            );
          })}
        </div>
      </section>

      <div className="report-tiles light">
        <div className="tile accent">
          <span className="small">Current streak</span>
          <span className="num tile-val">{run} week{run === 1 ? '' : 's'}</span>
          <span className="small">hitting {data.weeklyGoal}+ sessions</span>
        </div>
        <div className="tile">
          <span className="small muted">Average</span>
          <span className="num tile-val">{fmtNum(averagePerWeek(data.sessions, now.getTime()))} / wk</span>
          <span className="small muted">since {short(first.getTime())}</span>
        </div>
        <div className="tile">
          <span className="small muted">All time</span>
          <span className="num tile-val">{data.sessions.length}</span>
          <span className="small muted">sessions</span>
        </div>
      </div>
      <p className="small muted">The streak counts weeks in a row that met your weekly goal. This week counts once it's met, so it never breaks mid-week. Change the goal on the Workload tab.</p>
    </>
  );
}

type Delta = { text: string; tone: '' | 'up' | 'down' } | null;
const pctDelta = (now: number, before: number): Delta =>
  before > 0 ? { text: `${now >= before ? '▲' : '▼'} ${Math.abs(Math.round(((now - before) / before) * 100))}%`, tone: now >= before ? 'up' : 'down' } : null;
const numDelta = (now: number, before: number): Delta =>
  now === before ? { text: 'same', tone: '' } : { text: `${now > before ? '▲' : '▼'} ${Math.abs(now - before)}`, tone: now > before ? 'up' : 'down' };

function Tile({ label, value, delta }: { label: string; value: string; delta: Delta }) {
  return (
    <div className="tile">
      <span className="small report-muted">{label}</span>
      <span className="num tile-val">{value}</span>
      {delta && <span className={`small tile-delta ${delta.tone}`}>{delta.text}</span>}
    </div>
  );
}

function Ring({ done, goal }: { done: number; goal: number }) {
  const c = 2 * Math.PI * 40, f = Math.min(1, done / goal);
  return (
    <svg className="goal-ring" width="88" height="88" viewBox="0 0 96 96" role="img" aria-label={`${done} of ${goal} sessions`}>
      <circle cx="48" cy="48" r="40" className="ring-track" />
      {f > 0 && <circle cx="48" cy="48" r="40" className="ring-fill" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 48 48)" />}
      <text x="48" y="56" textAnchor="middle" className="ring-text">{done}/{goal}</text>
    </svg>
  );
}

function WeekBars({ weeks: ws, value, suffix }: { weeks: Week[]; value: (w: Week) => number; suffix: string }) {
  const W = 340, H = 150, base = 124, top = 18;
  const vals = ws.map(value), max = Math.max(1, ...vals);
  const step = W / ws.length, bw = Math.min(32, step - 10);
  const last = ws.length - 1;
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Weekly ${suffix === 'sets' ? 'sets' : 'volume'} for the last ${ws.length} weeks, ${vals[last].toLocaleString()} ${suffix} in the selected week`}>
        <line className="grid" x1="0" x2={W} y1={base} y2={base} />
        {ws.map((w, i) => {
          const h = (vals[i] / max) * (base - top), x = i * step + (step - bw) / 2;
          return <rect key={w.start} className={`wbar${i === last ? ' on' : ''}`} x={x} y={base - h} width={bw} height={Math.max(h, vals[i] ? 2 : 0)} rx="4" />;
        })}
        <text className="end-label" x={last * step + step / 2} y={Math.max(12, base - (vals[last] / max) * (base - top) - 6)} textAnchor="middle">{vals[last].toLocaleString()}</text>
        {[0, Math.round(last / 2), last].map((i) => (
          <text key={i} className="axis-label" x={i * step + step / 2} y={H - 6} textAnchor="middle">{short(ws[i].start)}</text>
        ))}
      </svg>
    </div>
  );
}

function MiniBars({ values, max }: { values: number[]; max: number }) {
  return (
    <span className="mini-bars" aria-hidden="true">
      {values.map((v, i) => <span key={i} className={i === values.length - 1 ? 'on' : ''} style={{ height: `${Math.max(2, (v / (max || 1)) * 26)}px` }} />)}
    </span>
  );
}
