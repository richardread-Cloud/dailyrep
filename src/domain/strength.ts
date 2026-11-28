import { estimate1RM } from './progression';

// Strength measures for the Progress screens, worked out from an Exercise's logged Working Sets, one point per Session.
// Weighted Exercises are measured by Estimated 1RM; Bodyweight Exercises by the most reps done in one Set.

export interface SetLike { weight: number; reps: number }

export interface SessionPoint {
  sessionId: string;
  date: number;
  sets: SetLike[];
}

export type Measure = 'e1rm' | 'reps';

/** Bodyweight Exercises are measured in reps: an Estimated 1RM of the added load alone would mean little. */
export const measureFor = (equipment: string): Measure => (equipment === 'bodyweight' ? 'reps' : 'e1rm');

const r1 = (x: number) => Math.round(x * 10) / 10;
const r2 = (x: number) => Math.round(x * 100) / 100;

export const bestE1rm = (sets: SetLike[]) => r1(Math.max(0, ...sets.map((s) => estimate1RM(s.weight, s.reps))));
export const topWeight = (sets: SetLike[]) => Math.max(0, ...sets.map((s) => s.weight));
export const maxReps = (sets: SetLike[]) => Math.max(0, ...sets.map((s) => s.reps));
/** Weight × reps over the Session; for Bodyweight Exercises, total reps. */
export const volume = (sets: SetLike[], measure: Measure) =>
  r2(sets.reduce((a, s) => a + (measure === 'reps' ? s.reps : s.weight * s.reps), 0));

/** The Session's value of the measure: Estimated 1RM, or most reps in a Set. */
export const valueOf = (p: SessionPoint, measure: Measure) => (measure === 'reps' ? maxReps(p.sets) : bestE1rm(p.sets));

/** The heaviest Set, with the most reps breaking ties. */
export const heaviestSet = (sets: SetLike[]): SetLike =>
  sets.reduce((b, s) => (s.weight > b.weight || (s.weight === b.weight && s.reps > b.reps) ? s : b), { weight: 0, reps: 0 });
/** The Set with the most reps, with the heavier weight breaking ties. */
export const mostRepsSet = (sets: SetLike[]): SetLike =>
  sets.reduce((b, s) => (s.reps > b.reps || (s.reps === b.reps && s.weight > b.weight) ? s : b), { weight: 0, reps: 0 });

export type RecordKind = 'e1rm' | 'heaviest' | 'reps' | 'volume';

const beats = (kind: RecordKind, p: SessionPoint, prev: SessionPoint[], measure: Measure): boolean => {
  if (!prev.length) return false;   // the first Session is a Baseline, not a record
  const all = prev.flatMap((x) => x.sets);
  switch (kind) {
    case 'e1rm': return bestE1rm(p.sets) > bestE1rm(all);
    // More reps at the same weight is a reps record, not a heavier set.
    case 'heaviest': return topWeight(p.sets) > topWeight(all);
    case 'reps': { const a = mostRepsSet(p.sets), b = mostRepsSet(all); return a.reps > b.reps || (a.reps === b.reps && a.weight > b.weight); }
    case 'volume': return volume(p.sets, measure) > Math.max(...prev.map((x) => volume(x.sets, measure)));
  }
};

/** The records each Session set: beating every earlier Session of the Exercise. Points must be oldest first. */
export function recordsSet(points: SessionPoint[], measure: Measure): RecordKind[][] {
  const kinds: RecordKind[] = measure === 'reps' ? ['reps', 'heaviest', 'volume'] : ['e1rm', 'heaviest', 'reps', 'volume'];
  return points.map((p, i) => kinds.filter((k) => beats(k, p, points.slice(0, i), measure)));
}

export interface PersonalRecord { kind: RecordKind; set?: SetLike; value: number; date: number; latest: boolean }

/** Each all-time record and the first Session that reached it. Points must be oldest first. */
export function personalRecords(points: SessionPoint[], measure: Measure): PersonalRecord[] {
  if (!points.length) return [];
  const last = points[points.length - 1].sessionId;
  const firstReaching = (score: (p: SessionPoint) => number) => {
    const best = Math.max(...points.map(score));
    return points.find((p) => score(p) === best)!;
  };
  const out: PersonalRecord[] = [];
  const add = (kind: RecordKind, p: SessionPoint, value: number, set?: SetLike) => out.push({ kind, set, value, date: p.date, latest: p.sessionId === last });
  if (measure === 'e1rm') { const p = firstReaching((x) => bestE1rm(x.sets)); add('e1rm', p, bestE1rm(p.sets)); }
  // Heaviest and most-reps compare (weight, reps) pairs, so score them as one sortable number.
  const hp = firstReaching((x) => { const s = heaviestSet(x.sets); return s.weight * 1000 + s.reps; });
  if (heaviestSet(hp.sets).weight > 0) add('heaviest', hp, heaviestSet(hp.sets).weight, heaviestSet(hp.sets));
  const rp = firstReaching((x) => { const s = mostRepsSet(x.sets); return s.reps * 100000 + s.weight; });
  add('reps', rp, mostRepsSet(rp.sets).reps, mostRepsSet(rp.sets));
  const vp = firstReaching((x) => volume(x.sets, measure));
  add('volume', vp, volume(vp.sets, measure));
  return out;
}

/**
 * Where the Lifter is now: the best value from the last three Sessions, so one off day doesn't look like lost strength.
 * Change is measured from the first Session.
 */
export function currentStrength(points: SessionPoint[], measure: Measure): { now: number; from: SessionPoint; first: number; change: number; pct: number } | null {
  if (!points.length) return null;
  const recent = points.slice(-3);
  const from = recent.reduce((b, p) => (valueOf(p, measure) > valueOf(b, measure) ? p : b));
  const now = valueOf(from, measure);
  const first = valueOf(points[0], measure);
  const change = r1(now - first);
  return { now, from, first, change, pct: first > 0 ? Math.round((change / first) * 100) : 0 };
}

export const REP_MAX_REPS = [1, 3, 5, 8, 10, 12];

/** Estimated weight for each rep count (Epley, reversed), rounded down to the Increment so it can be loaded. */
export function repMaxes(e1rm: number, increment: number): { reps: number; weight: number }[] {
  const step = increment > 0 ? increment : 0.5;
  return REP_MAX_REPS.map((reps) => {
    const raw = reps <= 1 ? e1rm : e1rm / (1 + reps / 30);
    return { reps, weight: r2(Math.floor(raw / step + 1e-9) * step) };
  });
}
