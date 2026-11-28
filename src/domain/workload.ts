// Workload and consistency for the Progress screen: what was done each week, per muscle group, and how regularly.
// Weeks run Monday to Sunday in local time. Each Exercise counts toward its main group only.

export interface WorkSession { id: string; startedAt: number }
export interface WorkSet { sessionId: string; exerciseId: string; weight: number; reps: number }

export const DAY = 86_400_000;

/** Local midnight on the Monday of the week containing `t`. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** The Monday `n` weeks after (or before, if negative) the given Monday; robust to clock changes. */
export function addWeeks(monday: number, n: number): number {
  const d = new Date(monday);
  d.setDate(d.getDate() + 7 * n);
  return d.getTime();
}

export interface Week {
  start: number;
  sessions: number;
  sets: number;
  reps: number;
  /** Weight × reps; Bodyweight Exercises add sets and reps but no weight. */
  volume: number;
  /** Working Sets per muscle group. */
  byGroup: Record<string, number>;
  /** Exercises done per muscle group, in the order first done. */
  exercisesByGroup: Record<string, string[]>;
  /** Weekdays trained, 0 = Monday. */
  days: number[];
}

/** One summary per week for `count` weeks ending with the week starting `lastMonday`, oldest first. */
export function weeks(sessions: WorkSession[], sets: WorkSet[], groupOf: (exerciseId: string) => string | undefined, lastMonday: number, count: number): Week[] {
  const out: Week[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = addWeeks(lastMonday, -i), end = addWeeks(start, 1);
    const inWeek = sessions.filter((s) => s.startedAt >= start && s.startedAt < end);
    const ids = new Set(inWeek.map((s) => s.id));
    const mine = sets.filter((x) => ids.has(x.sessionId));
    const byGroup: Record<string, number> = {}, exercisesByGroup: Record<string, string[]> = {};
    for (const x of mine) {
      const g = groupOf(x.exerciseId);
      if (!g) continue;
      byGroup[g] = (byGroup[g] ?? 0) + 1;
      const list = (exercisesByGroup[g] ??= []);
      if (!list.includes(x.exerciseId)) list.push(x.exerciseId);
    }
    out.push({
      start, byGroup, exercisesByGroup,
      sessions: inWeek.length,
      sets: mine.length,
      reps: mine.reduce((a, x) => a + x.reps, 0),
      volume: Math.round(mine.reduce((a, x) => a + x.weight * x.reps, 0)),
      days: [...new Set(inWeek.map((s) => (new Date(s.startedAt).getDay() + 6) % 7))].sort(),
    });
  }
  return out;
}

/**
 * Weeks in a row that met the weekly goal, counting back from the current week. The current week only counts once it's
 * met, so an unfinished week doesn't break the streak.
 */
export function streak(sessions: WorkSession[], goal: number, now: number): number {
  if (!sessions.length || goal < 1) return 0;
  const first = weekStart(Math.min(...sessions.map((s) => s.startedAt)));
  const countIn = (monday: number) => sessions.filter((s) => s.startedAt >= monday && s.startedAt < addWeeks(monday, 1)).length;
  let monday = weekStart(now), n = 0;
  if (countIn(monday) < goal) monday = addWeeks(monday, -1);
  while (monday >= first && countIn(monday) >= goal) { n++; monday = addWeeks(monday, -1); }
  return n;
}

/** Sessions per week since the first week trained, including the current one. */
export function averagePerWeek(sessions: WorkSession[], now: number): number {
  if (!sessions.length) return 0;
  const first = weekStart(Math.min(...sessions.map((s) => s.startedAt)));
  const weeksSoFar = Math.max(1, Math.round((weekStart(now) - first) / (7 * DAY)) + 1);
  return Math.round((sessions.length / weeksSoFar) * 10) / 10;
}

/** Common guidance is 10–20 sets per muscle group a week; a 2-day program can't reach that, so it starts lower. */
export const defaultGroupTarget = (daysInCycle: number): [number, number] => (daysInCycle <= 2 ? [6, 12] : [10, 20]);
/** A Cycle of N Templates suggests N sessions a week, between 2 and 6. */
export const defaultWeeklyGoal = (daysInCycle: number): number => Math.min(6, Math.max(2, daysInCycle || 3));

export type GroupStatus = 'none' | 'under' | 'on' | 'over';
export const groupStatus = (sets: number, [min, max]: [number, number]): GroupStatus =>
  sets === 0 ? 'none' : sets < min ? 'under' : sets > max ? 'over' : 'on';
