import { describe, expect, it } from 'vitest';
import { currentStrength, personalRecords, recordsSet, repMaxes, volume, type SessionPoint } from './strength';

const pt = (n: number, sets: [number, number][]): SessionPoint => ({ sessionId: `s${n}`, date: n, sets: sets.map(([weight, reps]) => ({ weight, reps })) });

const squat = [
  pt(1, [[80, 8], [80, 8], [80, 7]]),       // e1RM 101.3
  pt(2, [[80, 10], [80, 9], [80, 9]]),      // 106.7
  pt(3, [[85, 7], [85, 6], [85, 6]]),       // 104.8, an off day
  pt(4, [[85, 10], [85, 9], [85, 8]]),      // 113.3
];

describe('strength measures', () => {
  it('marks the Sessions that beat every earlier one, never the first', () => {
    const r = recordsSet(squat, 'e1rm');
    expect(r[0]).toEqual([]);
    expect(r[1]).toEqual(['e1rm', 'reps', 'volume']);
    expect(r[2]).toEqual(['heaviest']);
    expect(r[3]).toEqual(['e1rm', 'reps', 'volume']);
  });

  it('lists all-time records with the first Session that reached them', () => {
    const recs = personalRecords(squat, 'e1rm');
    expect(recs.map((r) => [r.kind, r.value, r.date, r.latest])).toEqual([
      ['e1rm', 113.3, 4, true], ['heaviest', 85, 4, true], ['reps', 10, 4, true], ['volume', 2295, 4, true],
    ]);
    expect(recs.find((r) => r.kind === 'reps')?.set).toEqual({ weight: 85, reps: 10 });
  });

  it('takes the best of the last three Sessions as current, measured from the first', () => {
    const now = currentStrength(squat, 'e1rm')!;
    expect(now).toMatchObject({ now: 113.3, first: 101.3, change: 12, pct: 12 });
    expect(now.from.sessionId).toBe('s4');
    expect(currentStrength(squat.slice(0, 3), 'e1rm')!.now).toBe(106.7);
  });

  it('measures Bodyweight Exercises in reps', () => {
    const pushups = [pt(1, [[0, 12], [0, 10]]), pt(2, [[0, 15], [0, 12]])];
    expect(currentStrength(pushups, 'reps')).toMatchObject({ now: 15, first: 12, change: 3 });
    expect(volume(pushups[1].sets, 'reps')).toBe(27);
    expect(personalRecords(pushups, 'reps').map((r) => r.kind)).toEqual(['reps', 'volume']);
  });

  it('rounds rep maxes down to the Increment', () => {
    expect(repMaxes(117, 2.5)).toEqual([
      { reps: 1, weight: 115 }, { reps: 3, weight: 105 }, { reps: 5, weight: 100 },
      { reps: 8, weight: 90 }, { reps: 10, weight: 87.5 }, { reps: 12, weight: 82.5 },
    ]);
  });
});
