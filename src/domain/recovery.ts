// Recovery check before a Session: warn when it trains a muscle that was trained the day before or the same day.
// A muscle trained on one day is rested from the day after next (one full day off), counted in calendar days.

/** The main muscle an Exercise works ("Quads"), or null for a Custom Exercise, which only has a group ("Legs"). */
export interface Worked {
  muscle: string | null;
  group: string;
}

export interface PastSession {
  name: string;
  finishedAt: number;
  worked: Worked[];
}

export interface RecoveryWarning {
  /** The planned muscles that haven't recovered, in plan order. */
  muscles: string[];
  /** The most recent Session that trained them. */
  lastName: string;
  lastAt: number;
  /** Start of the first day all of them have recovered. */
  readyOn: number;
}

/** Days off needed between two Sessions training the same muscle. */
export const REST_DAYS = 1;

// A general muscle half-matches a part of it ("Chest" and "Upper chest"),
// but two different parts don't match ("Rear shoulders" and "Side shoulders", "Lower back" and "Upper back").
const base = (m: string) => m.split(' ').pop()!;
export const muscleMatch = (a: string, b: string): number => {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return x === y ? 1 : base(x) === base(y) && (x === base(x) || y === base(y)) ? 0.5 : 0;
};

/** Custom Exercises have no muscles, so they're compared by group. */
const overlaps = (a: Worked, b: Worked) => (a.muscle && b.muscle ? muscleMatch(a.muscle, b.muscle) > 0 : a.group === b.group);
const label = (w: Worked) => (w.muscle ?? w.group).toLowerCase();

const dayStart = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
const addDays = (t: number, n: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime(); };

/** Null when every planned muscle has had its rest. */
export function recoveryCheck(planned: Worked[], past: PastSession[], now: number): RecoveryWarning | null {
  const today = dayStart(now);
  const muscles: string[] = [];
  let last: PastSession | null = null, readyOn = today;
  for (const p of planned) {
    const hits = past.filter((s) => addDays(dayStart(s.finishedAt), REST_DAYS + 1) > today && s.worked.some((w) => overlaps(p, w)));
    if (!hits.length) continue;
    if (!muscles.includes(label(p))) muscles.push(label(p));
    for (const s of hits) {
      readyOn = Math.max(readyOn, addDays(dayStart(s.finishedAt), REST_DAYS + 1));
      if (!last || s.finishedAt > last.finishedAt) last = s;
    }
  }
  return last ? { muscles, lastName: last.name, lastAt: last.finishedAt, readyOn } : null;
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const weekday = (t: number) => new Date(t).toLocaleDateString(undefined, { weekday: 'long' });

/** "yesterday", "earlier today" or "on Monday", relative to now. */
function ago(t: number, now: number): string {
  const days = Math.round((dayStart(now) - dayStart(t)) / 86_400_000);
  return days <= 0 ? 'earlier today' : days === 1 ? 'yesterday' : `on ${weekday(t)}`;
}

/** "tomorrow (Wednesday)" or "Thursday", relative to now. */
export function readyDay(t: number, now: number): string {
  return t === addDays(dayStart(now), 1) ? `tomorrow (${weekday(t)})` : weekday(t);
}

/** The warning in plain words, e.g. "You trained your quads and lats yesterday in Full Body A." */
export function recoveryMessage(w: RecoveryWarning, now: number): string {
  return `You trained your ${list(w.muscles)} ${ago(w.lastAt, now)} in ${w.lastName}.`;
}
