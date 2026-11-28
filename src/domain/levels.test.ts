import { describe, expect, it } from 'vitest';
import { AGE_BANDS, levelThresholds, place, type Lift, type Sex } from './levels';

describe('strength levels', () => {
  it('match the reference multiples for an 80 kg man in his twenties', () => {
    expect(levelThresholds('squat', 'male', '20-29', 80)).toEqual([48, 80, 112, 152, 192]);
  });

  it('scale less than proportionally with bodyweight', () => {
    const light = levelThresholds('squat', 'male', '20-29', 60)[2], heavy = levelThresholds('squat', 'male', '20-29', 120)[2];
    expect(heavy / light).toBeGreaterThan(1.5);
    expect(heavy / light).toBeLessThan(2);
  });

  it('always rise through the levels and fall with age after 40', () => {
    for (const sex of ['male', 'female'] as Sex[]) for (const lift of ['squat', 'bench', 'deadlift', 'press'] as Lift[]) {
      const byAge = AGE_BANDS.map((a) => levelThresholds(lift, sex, a, 70));
      for (const t of byAge) for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
      for (let i = 3; i < byAge.length; i++) expect(byAge[i][2]).toBeLessThan(byAge[i - 1][2]);
    }
  });

  it('place an estimated 1RM within and around the bands', () => {
    const t = [48, 80, 112, 152, 192];
    expect(place(117, t)).toEqual({ level: 2, position: 2.125, next: { level: 3, weight: 152 } });
    expect(place(24, t)).toMatchObject({ level: -1, position: 0.25, next: { level: 0, weight: 48 } });
    expect(place(200, t)).toMatchObject({ level: 4, next: null });
  });
});
