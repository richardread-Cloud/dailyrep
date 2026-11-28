import type { ExerciseState, Settings } from '../data/db';
import { LevelChip, levelFor, LevelLadder } from './Levels';
import type { HistoryPoint } from '../data/repo';
import { estimate1RM } from '../domain/progression';
import {
  currentStrength, measureFor, mostRepsSet, personalRecords, recordsSet, repMaxes, valueOf, type PersonalRecord, type SetLike,
} from '../domain/strength';
import { timesBodyweight } from '../domain/attention';
import { fmtNum, fmtWeight, type Unit } from '../domain/units';
import type { LibraryExercise } from '../lib/library';
import { ProgressChart } from './ProgressChart';

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const big = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

/** An Exercise's strength at a glance: where it is now, how it got there, its records and what it could lift for each rep count. */
export function StrengthPanel({ history, lib, ex, settings, bodyweight }: { history: HistoryPoint[]; lib: LibraryExercise; ex: ExerciseState; settings: Settings; bodyweight: number | null }) {
  const unit = settings.unit;
  const measure = measureFor(lib.equipment);
  const now = currentStrength(history, measure);
  if (!now) return null;
  const suffix = measure === 'reps' ? 'reps' : unit;
  const w = (n: number) => fmtWeight(n, unit, lib.equipment);
  const setText = (s: SetLike) => (lib.repsOnly ? `${s.reps} reps` : `${w(s.weight)} × ${s.reps}`);
  const bestSet = measure === 'reps' ? mostRepsSet(now.from.sets) : now.from.sets.reduce((b, s) => (estimate1RM(s.weight, s.reps) > estimate1RM(b.weight, b.reps) ? s : b));
  const values = history.map((p) => valueOf(p, measure));
  const best = recordsSet(history, measure).map((kinds) => kinds.includes(measure === 'reps' ? 'reps' : 'e1rm'));
  const records = personalRecords(history, measure);
  const first = history[0];
  const inRange = (r: number) => r >= ex.repMin && r <= ex.repMax;
  const level = measure === 'e1rm' ? levelFor(lib.id, now.now, settings, bodyweight) : null;

  const trend = history.length < 2
    ? <span className="trend">First session: this is your baseline</span>
    : now.change > 0
      ? <span className="trend up">▲ {fmtNum(now.change)} {suffix} (+{now.pct}%) since {day(first.date)}</span>
      : now.change < 0
        ? <span className="trend down">▼ {fmtNum(-now.change)} {suffix} ({now.pct}%) since {day(first.date)}</span>
        : <span className="trend">No change since {day(first.date)}</span>;

  return (
    <>
      <section className="card stack strength-hero">
        <span className="eyebrow">{measure === 'reps' ? 'Best reps in a set' : 'Estimated 1-rep max'}</span>
        <div className="hero-num"><span className="num">{fmtNum(now.now)}</span><span className="num unit">{suffix}</span></div>
        <span className="row" style={{ gap: 8 }}>
          {trend}
          {measure === 'e1rm' && lib.equipment === 'barbell' && bodyweight ? <span className="trend">{timesBodyweight(now.now, bodyweight).toFixed(2)}× bodyweight</span> : null}
          {level && <LevelChip level={level.placement.level} />}
        </span>
        <span className="small muted">From your best recent set: {setText(bestSet)} on {day(now.from.date)}</span>
      </section>

      {level && <LevelLadder info={level} e1rm={now.now} unit={unit} increment={ex.increment} />}

      {history.length >= 2 && (
        <section className="card stack">
          <h2 className="subtitle">{measure === 'reps' ? 'Best reps over time' : 'Estimated 1RM over time'}</h2>
          <ProgressChart points={history} values={values} best={best} suffix={suffix} setLabel={setText}
            what={measure === 'reps' ? 'Best reps in a set' : 'Estimated 1-rep max'} />
          {best.some(Boolean) && <span className="small muted chart-key"><i aria-hidden="true" />New best</span>}
        </section>
      )}

      {history.length >= 2 && (
        <section className="stack">
          <h2 className="subtitle">Personal records</h2>
          <div className="pr-grid">
            {records.map((r) => <RecordTile key={r.kind} r={r} measure={measure} setText={setText} unit={unit} />)}
          </div>
        </section>
      )}

      {measure === 'e1rm' && (
        <section className="card stack">
          <h2 className="subtitle">What you could lift now</h2>
          <div className="rm-grid">
            {repMaxes(now.now, ex.increment).map((m) => (
              <div key={m.reps} className={`rm${inRange(m.reps) ? ' in-range' : ''}`}>
                <span className="num">{fmtNum(m.weight)}</span>
                <span className="small">{m.reps} rep{m.reps === 1 ? '' : 's'}</span>
              </div>
            ))}
          </div>
          <p className="small muted">
            In {unit}, rounded down to your {fmtNum(ex.increment)} {unit} step. Highlighted: your {ex.repMin}–{ex.repMax} rep range.
            Worked out from your best recent set, so you never need to test a true max. Most reliable between 3 and 10 reps.
          </p>
        </section>
      )}
    </>
  );
}

const LABELS: Record<PersonalRecord['kind'], string> = { e1rm: 'Best est. 1RM', heaviest: 'Heaviest set', reps: 'Most reps', volume: 'Best session volume' };

function RecordTile({ r, measure, setText, unit }: { r: PersonalRecord; measure: 'e1rm' | 'reps'; setText: (s: SetLike) => string; unit: Unit }) {
  const value =
    r.kind === 'e1rm' ? `${fmtNum(r.value)} ${unit}`
      : r.kind === 'heaviest' ? setText(r.set!)
        : r.kind === 'reps' ? (measure === 'reps' || r.set!.weight === 0 ? `${r.set!.reps} reps` : `${r.set!.reps} @ ${fmtNum(r.set!.weight)} ${unit}`)
          : measure === 'reps' ? `${big(r.value)} reps` : `${big(r.value)} ${unit}`;
  return (
    <div className="pr">
      <span className="small muted">{LABELS[r.kind]}</span>
      <span className="num pr-val">{value}</span>
      <span className={`small${r.latest ? ' pr-new' : ' muted'}`}>{day(r.date)}{r.latest ? ' · latest' : ''}</span>
    </div>
  );
}
