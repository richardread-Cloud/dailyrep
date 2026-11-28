// Periods for Claude's progress reviews: a calendar month (written automatically once it ends) or the last four weeks.

export interface Period { key: string; label: string; from: number; to: number }

const monthName = (d: Date, withYear = true) => d.toLocaleDateString(undefined, withYear ? { month: 'long', year: 'numeric' } : { month: 'long' });

/** The calendar month before the one containing `now`, in local time. */
export function lastMonth(now: number): Period {
  const d = new Date(now);
  const from = new Date(d.getFullYear(), d.getMonth() - 1, 1), to = new Date(d.getFullYear(), d.getMonth(), 1);
  return { key: `${from.getFullYear()}-${String(from.getMonth() + 1).padStart(2, '0')}`, label: monthName(from), from: from.getTime(), to: to.getTime() };
}

/** The 28 days up to `now`. */
export function lastFourWeeks(now: number): Period {
  const to = new Date(now), from = new Date(now);
  from.setDate(from.getDate() - 28);
  return { key: `recent-${now}`, label: `4 weeks to ${to.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`, from: from.getTime(), to: now };
}

/** What the plan section is for: the month after a monthly review, or "the next 4 weeks". */
export const planFor = (p: Period) => (p.key.startsWith('recent-') ? 'the next 4 weeks' : monthName(new Date(p.to), false));
