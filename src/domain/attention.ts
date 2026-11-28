import { deloadWeight, STALL_LIMIT, type OutcomeKind } from './progression';

// "Needs attention" on the Progress screen: Exercises about to Deload, recently Deloaded, or stuck on reps.

export interface AttentionInput {
  exerciseId: string;
  stallCount: number;
  targetWeight: number | null;
  increment: number;
  repsOnly: boolean;
  /** Double Progression decisions, oldest first. */
  events: { date: number; kind: OutcomeKind; nextWeight: number }[];
  /** Heaviest weight used in each Session, oldest first. */
  tops: { date: number; weight: number }[];
}

export type Attention =
  /** One more Session without progress and the Target Deloads. */
  | { kind: 'stalling'; exerciseId: string; misses: number; target: number; deloadTo: number; since: number | null }
  /** A Reps-only Exercise that stopped gaining reps recently. */
  | { kind: 'stuck'; exerciseId: string; date: number }
  /** Deloaded recently; shows how far it has rebuilt toward the old best. */
  | { kind: 'deloaded'; exerciseId: string; date: number; from: number; to: number; now: number; best: number };

const PROGRESS: OutcomeKind[] = ['up', 'prog', 'top', 'baseline'];

export function needsAttention(inputs: AttentionInput[], now: number, windowDays = 28): Attention[] {
  const since = now - windowDays * 86_400_000;
  const stalling: Attention[] = [], recent: Attention[] = [];
  for (const x of inputs) {
    if (!x.repsOnly && x.targetWeight !== null && x.stallCount >= STALL_LIMIT - 1) {
      const lastGood = [...x.events].reverse().find((e) => PROGRESS.includes(e.kind));
      stalling.push({ kind: 'stalling', exerciseId: x.exerciseId, misses: x.stallCount, target: x.targetWeight, deloadTo: deloadWeight(x.targetWeight, x.increment), since: lastGood?.date ?? null });
      continue;
    }
    const last = x.events[x.events.length - 1];
    if (!last || last.date < since) continue;
    if (last.kind === 'stall' && x.repsOnly) recent.push({ kind: 'stuck', exerciseId: x.exerciseId, date: last.date });
    const d = [...x.events].reverse().find((e) => e.kind === 'deload' && e.date >= since);
    if (d && !x.repsOnly) {
      const before = x.events.filter((e) => e.date < d.date);
      const best = Math.max(0, ...x.tops.filter((t) => t.date <= d.date).map((t) => t.weight));
      const from = before.length ? before[before.length - 1].nextWeight : best;
      recent.push({ kind: 'deloaded', exerciseId: x.exerciseId, date: d.date, from, to: d.nextWeight, now: x.targetWeight ?? d.nextWeight, best });
    }
  }
  return [...stalling, ...recent.sort((a, b) => ('date' in b ? b.date : 0) - ('date' in a ? a.date : 0))];
}

/** Estimated 1RM ÷ bodyweight, to two decimals. */
export const timesBodyweight = (e1rm: number, bodyweight: number) => (bodyweight > 0 ? Math.round((e1rm / bodyweight) * 100) / 100 : 0);

/** The weigh-in that applied at a moment: the latest one before it, or the first one if none came earlier. */
export function bodyweightAt(log: { at: number; weight: number }[], t: number): number | null {
  if (!log.length) return null;
  const before = log.filter((b) => b.at <= t);
  return (before.length ? before[before.length - 1] : log[0]).weight;
}
