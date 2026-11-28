import { describe, expect, it } from 'vitest';
import { lastFourWeeks, lastMonth, planFor } from './review';

describe('review periods', () => {
  it('last month runs from the 1st to the 1st in local time', () => {
    const p = lastMonth(new Date(2026, 11, 1, 9).getTime());
    expect(p.key).toBe('2026-11');
    expect(new Date(p.from)).toEqual(new Date(2026, 10, 1));
    expect(new Date(p.to)).toEqual(new Date(2026, 11, 1));
    expect(planFor(p)).toMatch(/December/);
  });

  it('wraps over the new year', () => {
    expect(lastMonth(new Date(2027, 0, 3).getTime()).key).toBe('2026-12');
  });

  it('the last four weeks is 28 days and plans for the next four', () => {
    const now = new Date(2026, 10, 28, 15).getTime(), p = lastFourWeeks(now);
    expect(Math.round((p.to - p.from) / 86_400_000)).toBe(28);
    expect(p.key).toBe(`recent-${now}`);
    expect(planFor(p)).toBe('the next 4 weeks');
  });
});
