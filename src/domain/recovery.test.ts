import { describe, expect, it } from 'vitest';
import { readyDay, recoveryCheck, recoveryMessage, type PastSession, type Worked } from './recovery';

const at = (day: number, hour: number) => new Date(2026, 9, day, hour).getTime();   // October 2026; the 19th is a Monday
const w = (muscle: string | null, group = 'Legs'): Worked => ({ muscle, group });
const legsMon: PastSession = { name: 'Full Body A', finishedAt: at(19, 18), worked: [w('Quads'), w('Chest', 'Chest'), w('Lats', 'Back')] };

describe('recovery check', () => {
  it('warns the next day when a main muscle repeats, and is fine the day after', () => {
    const plan = [w('Hamstrings'), w('Lats', 'Back')];
    const warn = recoveryCheck(plan, [legsMon], at(20, 7));
    expect(warn).toMatchObject({ muscles: ['lats'], lastName: 'Full Body A', readyOn: at(21, 0) });
    expect(recoveryCheck(plan, [legsMon], at(21, 6))).toBeNull();
  });

  it('is fine the next day when no main muscle repeats', () => {
    expect(recoveryCheck([w('Hamstrings'), w('Side shoulders', 'Shoulders')], [legsMon], at(20, 7))).toBeNull();
  });

  it('matches a part of a muscle with the whole, but not two different parts', () => {
    expect(recoveryCheck([w('Upper chest', 'Chest')], [legsMon], at(20, 7))?.muscles).toEqual(['upper chest']);
    const rear: PastSession = { ...legsMon, worked: [w('Rear shoulders', 'Shoulders')] };
    expect(recoveryCheck([w('Side shoulders', 'Shoulders')], [rear], at(20, 7))).toBeNull();
  });

  it('compares Custom Exercises by group', () => {
    expect(recoveryCheck([w(null, 'Legs')], [legsMon], at(20, 7))?.muscles).toEqual(['legs']);
    expect(recoveryCheck([w(null, 'Arms')], [legsMon], at(20, 7))).toBeNull();
    const custom: PastSession = { ...legsMon, worked: [w(null, 'Legs')] };
    expect(recoveryCheck([w('Quads')], [custom], at(20, 7))?.muscles).toEqual(['quads']);
  });

  it('waits for the latest Session and names it', () => {
    const tue: PastSession = { name: 'Full Body B', finishedAt: at(20, 9), worked: [w('Quads')] };
    const warn = recoveryCheck([w('Quads'), w('Chest', 'Chest')], [legsMon, tue], at(20, 19))!;
    expect(warn).toMatchObject({ muscles: ['quads', 'chest'], lastName: 'Full Body B', readyOn: at(22, 0) });
    expect(recoveryMessage(warn, at(20, 19))).toBe('You trained your quads and chest earlier today in Full Body B.');
  });

  it('says when the better day is', () => {
    expect(recoveryMessage(recoveryCheck([w('Quads')], [legsMon], at(20, 7))!, at(20, 7))).toContain('yesterday');
    expect(readyDay(at(21, 0), at(20, 7))).toMatch(/^tomorrow \(.+\)$/);
    expect(readyDay(at(22, 0), at(20, 7))).not.toContain('tomorrow');
  });
});
