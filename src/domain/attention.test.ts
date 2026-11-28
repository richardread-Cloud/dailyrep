import { describe, expect, it } from 'vitest';
import { bodyweightAt, needsAttention, timesBodyweight, type AttentionInput } from './attention';

const D = 86_400_000, NOW = 100 * D;
const base = (over: Partial<AttentionInput>): AttentionInput => ({
  exerciseId: 'ohp', stallCount: 0, targetWeight: 45, increment: 2.5, repsOnly: false, events: [], tops: [], ...over,
});

describe('needs attention', () => {
  it('flags an Exercise one miss from a Deload, with the weight it would drop to', () => {
    const [a] = needsAttention([base({ stallCount: 2, targetWeight: 67.5, events: [
      { date: 80 * D, kind: 'up', nextWeight: 67.5 }, { date: 90 * D, kind: 'none', nextWeight: 67.5 }, { date: 95 * D, kind: 'none', nextWeight: 67.5 },
    ] })], NOW);
    expect(a).toEqual({ kind: 'stalling', exerciseId: 'ohp', misses: 2, target: 67.5, deloadTo: 60, since: 80 * D });
  });

  it('shows a recent Deload against the best before it', () => {
    const [a] = needsAttention([base({
      targetWeight: 45,
      events: [{ date: 70 * D, kind: 'up', nextWeight: 47.5 }, { date: 84 * D, kind: 'deload', nextWeight: 42.5 }, { date: 91 * D, kind: 'up', nextWeight: 45 }],
      tops: [{ date: 70 * D, weight: 45 }, { date: 77 * D, weight: 47.5 }, { date: 84 * D, weight: 47.5 }, { date: 91 * D, weight: 42.5 }],
    })], NOW);
    expect(a).toEqual({ kind: 'deloaded', exerciseId: 'ohp', date: 84 * D, from: 47.5, to: 42.5, now: 45, best: 47.5 });
  });

  it('ignores old Deloads, healthy Exercises and one-off misses', () => {
    expect(needsAttention([
      base({ events: [{ date: 40 * D, kind: 'deload', nextWeight: 40 }] }),
      base({ stallCount: 1, events: [{ date: 99 * D, kind: 'none', nextWeight: 45 }] }),
    ], NOW)).toEqual([]);
  });

  it('flags a Reps-only Exercise that stopped gaining reps', () => {
    expect(needsAttention([base({ repsOnly: true, stallCount: 0, events: [{ date: 98 * D, kind: 'stall', nextWeight: 0 }] })], NOW))
      .toEqual([{ kind: 'stuck', exerciseId: 'ohp', date: 98 * D }]);
  });
});

describe('bodyweight', () => {
  it('uses the weigh-in that applied at the time', () => {
    const log = [{ at: 10, weight: 84 }, { at: 50, weight: 82 }];
    expect(bodyweightAt(log, 5)).toBe(84);
    expect(bodyweightAt(log, 60)).toBe(82);
    expect(bodyweightAt([], 60)).toBeNull();
    expect(timesBodyweight(117, 82.4)).toBe(1.42);
  });
});
