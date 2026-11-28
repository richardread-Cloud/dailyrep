import type { Go } from '../App';
import type { Settings } from '../data/db';
import { KG_PER_LB, LEVEL_LIFTS, LEVELS, levelThresholds, place, type Placement } from '../domain/levels';
import { fmtNum, type Unit } from '../domain/units';

const SEX_LABEL = { male: 'Man', female: 'Woman' } as const;
export const LEVEL_CLASS = ['lv0', 'lv1', 'lv2', 'lv3', 'lv4'];

export interface LevelInfo { placement: Placement; thresholds: number[]; profile: string }

/**
 * Where an Exercise's Estimated 1RM sits among the strength levels, in the Lifter's unit; null when the Exercise has no
 * levels or the Lifter hasn't given their sex, age group and bodyweight.
 */
export function levelFor(exerciseId: string, e1rm: number, settings: Pick<Settings, 'sex' | 'ageBand' | 'unit'>, bodyweight: number | null): LevelInfo | null {
  const lift = LEVEL_LIFTS[exerciseId];
  if (!lift || !settings.sex || !settings.ageBand || !bodyweight) return null;
  const toKg = settings.unit === 'lb' ? KG_PER_LB : 1;
  const thresholds = levelThresholds(lift, settings.sex, settings.ageBand, bodyweight * toKg).map((t) => Math.round((t / toKg) * 10) / 10);
  const age = settings.ageBand === '80+' ? '80+' : settings.ageBand.replace('-', '–');
  return { placement: place(e1rm, thresholds), thresholds, profile: `${SEX_LABEL[settings.sex]} · ${age} · ${fmtNum(bodyweight)} ${settings.unit}` };
}

export const levelName = (i: number) => (i < 0 ? 'Getting started' : LEVELS[i].name);

/** The level as a small coloured label. */
export function LevelChip({ level }: { level: number }) {
  return <span className={`level-chip ${level < 0 ? 'lv-none' : LEVEL_CLASS[level]}`}>{levelName(level)}</span>;
}

/** Five equal coloured bands with a marker where the lift sits. */
export function LevelBar({ info, label }: { info: LevelInfo; label: string }) {
  return (
    <span className="level-bar" role="img" aria-label={`${label}: ${levelName(info.placement.level)}`}>
      {LEVELS.map((_, i) => <span key={i} className={LEVEL_CLASS[i]} />)}
      <i style={{ left: `calc(${(info.placement.position / 5) * 100}% - 2px)` }} />
    </span>
  );
}

/** Asks for the details levels need, when any are missing. */
export function LevelsPrompt({ go, needsBodyweight }: { go: Go; needsBodyweight: boolean }) {
  return (
    <p className="small muted">
      See how your lifts compare with typical levels for your size and age: {needsBodyweight ? 'add your bodyweight here, and ' : ''}
      <button className="link small" onClick={() => go({ name: 'settings' })}>add your sex and age group in Settings</button>.
    </p>
  );
}

/** What the levels mean and how they're worked out. */
export function LevelsExplainer() {
  return (
    <details className="levels-explainer">
      <summary className="link small">What the levels mean</summary>
      <ul className="small">
        {LEVELS.map((l, i) => <li key={l.name}><span className={`level-dot ${LEVEL_CLASS[i]}`} aria-hidden="true" /><b>{l.name}</b>: {l.note}.</li>)}
      </ul>
      <p className="small muted">
        DailyRep's own guide, built from round multiples of bodyweight that coaches commonly use, scaled for your bodyweight
        and adjusted for age. People progress at different speeds, so treat levels as milestones, not a ranking.
      </p>
    </details>
  );
}

/** The next level as a goal, and the full ladder with the Lifter placed on it. For an Exercise's screen. */
export function LevelLadder({ info, e1rm, unit, increment }: { info: LevelInfo; e1rm: number; unit: Unit; increment: number }) {
  const { placement, thresholds } = info;
  const step = increment > 0 ? increment : 1;
  const next = placement.next;
  const nextReps8 = next ? Math.floor(next.weight / (1 + 8 / 30) / step + 1e-9) * step : 0;
  const rungs = [...LEVELS.map((l, i) => ({ kind: 'level' as const, i, weight: thresholds[i], name: l.name, note: l.note })), { kind: 'you' as const, i: -1, weight: e1rm, name: 'You now', note: '' }]
    .sort((a, b) => b.weight - a.weight || (a.kind === 'you' ? -1 : 1));

  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="subtitle">Your level</h2>
        <span className="small muted">{info.profile}</span>
      </div>
      {next ? (
        <div className="milestone">
          <span className="small milestone-label">Next milestone: {LEVELS[next.level].name}</span>
          <span className="num milestone-val">{fmtNum(Math.round(next.weight))} {unit} for 1, or {fmtNum(nextReps8)} {unit} × 8</span>
          <span className="small milestone-label">{fmtNum(Math.round(next.weight - e1rm))} {unit} above your estimate now. {LEVELS[next.level].note}.</span>
        </div>
      ) : <div className="milestone"><b>You're at Elite level for your size and age.</b></div>}
      <ol className="ladder">
        {rungs.map((r) => (
          <li key={r.kind === 'you' ? 'you' : r.i} className={r.kind === 'you' ? 'you' : ''}>
            <span className={`level-dot ${r.kind === 'you' ? 'you' : LEVEL_CLASS[r.i]}`} aria-hidden="true" />
            <span className="grow stack" style={{ gap: 0 }}>
              <span className="ladder-name">{r.name}</span>
              {r.note && <span className="small muted">{r.note}</span>}
            </span>
            <span className="num ladder-kg">{fmtNum(Math.round(r.weight))} {unit}</span>
          </li>
        ))}
      </ol>
      <p className="small muted">Estimated 1-rep max at the start of each level for your sex, age group and bodyweight. A guide to milestones, not targets you must hit.</p>
      <LevelsExplainer />
    </section>
  );
}
