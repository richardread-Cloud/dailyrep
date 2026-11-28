// Strength levels: DailyRep's own guide to where a lift sits for the Lifter's sex, age group and bodyweight.
//
// These are not copied from any published table. Each level is a round multiple of bodyweight for a reference lifter
// (80 kg man or 60 kg woman, aged 20–39), in line with commonly quoted coaching rules of thumb. They're scaled to other
// bodyweights by the two-thirds power rule (strength grows with muscle cross-section, roughly bodyweight^(2/3)), so
// heavier lifters aren't held to straight multiples, and adjusted for age by a factor per age group. Treat them as a
// rough guide to stages of training, not a ranking.

export type Sex = 'male' | 'female';
export type AgeBand = '15-19' | '20-29' | '30-39' | '40-49' | '50-59' | '60-69' | '70-79' | '80+';
export type Lift = 'squat' | 'bench' | 'deadlift' | 'press';

export const AGE_BANDS: AgeBand[] = ['15-19', '20-29', '30-39', '40-49', '50-59', '60-69', '70-79', '80+'];

export const LEVELS = [
  { name: 'Physically active', note: 'Regular exercise, no lifting program yet' },
  { name: 'Beginner', note: 'Following a program for a month or more' },
  { name: 'Intermediate', note: 'Typical after 6–18 months on a program' },
  { name: 'Advanced', note: 'Typical after 18–24 months or more' },
  { name: 'Elite', note: 'Years of focused training; a small minority get here' },
] as const;

/** Exercises with levels, by exercise id. Only the classic barbell lifts, where comparisons are meaningful. */
export const LEVEL_LIFTS: Record<string, Lift> = {
  'back-squat': 'squat', 'bench-press': 'bench', deadlift: 'deadlift', 'overhead-press': 'press',
};

/** Multiples of bodyweight at each level for the reference lifter. */
const MULTIPLES: Record<Sex, Record<Lift, number[]>> = {
  male: {
    squat: [0.6, 1.0, 1.4, 1.9, 2.4],
    bench: [0.45, 0.75, 1.05, 1.4, 1.8],
    deadlift: [0.75, 1.25, 1.75, 2.3, 2.8],
    press: [0.3, 0.5, 0.7, 0.9, 1.15],
  },
  female: {
    squat: [0.45, 0.75, 1.1, 1.5, 1.95],
    bench: [0.3, 0.5, 0.7, 0.95, 1.25],
    deadlift: [0.55, 0.95, 1.35, 1.8, 2.3],
    press: [0.2, 0.33, 0.47, 0.62, 0.8],
  },
};
const REFERENCE_KG: Record<Sex, number> = { male: 80, female: 60 };

/** Strength rises into the twenties, holds to about 40, then falls gently and faster after 60. */
const AGE_FACTOR: Record<AgeBand, number> = {
  '15-19': 0.92, '20-29': 1, '30-39': 1, '40-49': 0.95, '50-59': 0.88, '60-69': 0.78, '70-79': 0.66, '80+': 0.55,
};

export const KG_PER_LB = 0.45359237;

/** Estimated 1RM, in kg, at the start of each level. Always rising. */
export function levelThresholds(lift: Lift, sex: Sex, age: AgeBand, bodyweightKg: number): number[] {
  const ref = REFERENCE_KG[sex];
  const scale = ref * Math.pow(bodyweightKg / ref, 2 / 3) * AGE_FACTOR[age];
  return MULTIPLES[sex][lift].map((m) => Math.round(m * scale * 10) / 10);
}

export interface Placement {
  /** -1 below Physically active, otherwise the index into LEVELS reached. */
  level: number;
  /** Position along five equal bands, 0 to 5, for drawing a marker. */
  position: number;
  /** The next level up and its threshold, or null at Elite. */
  next: { level: number; weight: number } | null;
}

/** Where an Estimated 1RM sits among the thresholds (same unit as the thresholds). */
export function place(e1rm: number, thresholds: number[]): Placement {
  let level = -1;
  thresholds.forEach((t, i) => { if (e1rm >= t) level = i; });
  const top = thresholds[thresholds.length - 1];
  let position: number;
  if (level < 0) position = Math.max(0, e1rm / thresholds[0]) * 0.5;   // within the first band's lower half
  else if (level === thresholds.length - 1) position = Math.min(5, 4 + Math.min(1, (e1rm - top) / (top * 0.2)));
  else position = level + (e1rm - thresholds[level]) / (thresholds[level + 1] - thresholds[level]);
  const n = level + 1;
  return { level, position: Math.min(5, position), next: n < thresholds.length ? { level: n, weight: thresholds[n] } : null };
}
