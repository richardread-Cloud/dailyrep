import { describe, expect, it } from 'vitest';
import { addWeeks, averagePerWeek, defaultGroupTarget, defaultWeeklyGoal, groupStatus, streak, weekStart, weeks, type WorkSession, type WorkSet } from './workload';

// Saturday 28 November 2026, mid-afternoon local time.
const NOW = new Date(2026, 10, 28, 15, 0).getTime();
const at = (y: number, m: number, d: number, h = 18) => new Date(y, m - 1, d, h).getTime();
const groups: Record<string, string> = { 'back-squat': 'Legs', 'bench-press': 'Chest', 'push-up': 'Chest' };

describe('weeks', () => {
  it('start on Monday in local time', () => {
    expect(new Date(weekStart(NOW))).toEqual(new Date(2026, 10, 23));
    expect(weekStart(at(2026, 11, 23, 0))).toBe(weekStart(at(2026, 11, 29, 23)));
    expect(new Date(addWeeks(weekStart(NOW), -1))).toEqual(new Date(2026, 10, 16));
  });

  it('sum sessions, sets, reps, volume and sets per main group', () => {
    const sessions: WorkSession[] = [{ id: 'a', startedAt: at(2026, 11, 23) }, { id: 'b', startedAt: at(2026, 11, 25) }, { id: 'old', startedAt: at(2026, 11, 20) }];
    const sets: WorkSet[] = [
      { sessionId: 'a', exerciseId: 'back-squat', weight: 100, reps: 5 }, { sessionId: 'a', exerciseId: 'back-squat', weight: 100, reps: 5 },
      { sessionId: 'b', exerciseId: 'bench-press', weight: 60, reps: 8 }, { sessionId: 'b', exerciseId: 'push-up', weight: 0, reps: 15 },
      { sessionId: 'old', exerciseId: 'back-squat', weight: 90, reps: 5 },
    ];
    const [last, current] = weeks(sessions, sets, (id) => groups[id], weekStart(NOW), 2);
    expect(current).toMatchObject({
      sessions: 2, sets: 4, reps: 33, volume: 1480, byGroup: { Legs: 2, Chest: 2 },
      exercisesByGroup: { Legs: ['back-squat'], Chest: ['bench-press', 'push-up'] }, days: [0, 2],
    });
    expect(last).toMatchObject({ sessions: 1, sets: 1, volume: 450, days: [4] });
  });
});

describe('consistency', () => {
  const thrice = (mondays: number[]) => mondays.flatMap((m, i) => [0, 2, 4].map((d) => ({ id: `${i}-${d}`, startedAt: m + d * 86_400_000 + 18 * 3_600_000 })));
  const mon = weekStart(NOW);

  it('counts weeks in a row meeting the goal, not breaking on an unfinished week', () => {
    const s = thrice([addWeeks(mon, -3), addWeeks(mon, -2), addWeeks(mon, -1)]);
    expect(streak(s, 3, NOW)).toBe(3);
    expect(streak([...s, { id: 'now', startedAt: mon + 3_600_000 * 20 }], 3, NOW)).toBe(3);
    expect(streak(s, 4, NOW)).toBe(0);
    expect(streak(thrice([addWeeks(mon, -3), addWeeks(mon, -1)]), 3, NOW)).toBe(1);
  });

  it('averages sessions per week since the first week', () => {
    expect(averagePerWeek(thrice([addWeeks(mon, -3), addWeeks(mon, -1)]), NOW)).toBe(1.5);
    expect(averagePerWeek([], NOW)).toBe(0);
  });

  it('defaults targets from the Cycle and grades each group', () => {
    expect(defaultGroupTarget(2)).toEqual([6, 12]);
    expect(defaultGroupTarget(3)).toEqual([10, 20]);
    expect(defaultWeeklyGoal(2)).toBe(2);
    expect(defaultWeeklyGoal(0)).toBe(3);
    expect([0, 4, 6, 12, 13].map((n) => groupStatus(n, [6, 12]))).toEqual(['none', 'under', 'on', 'on', 'over']);
  });
});
