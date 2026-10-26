// The Starter Programs offered to a new Lifter. Each is a Cycle of Templates copied into their own on acceptance.
export interface StarterTemplate {
  name: string;
  slots: { exerciseId: string; sets: number }[];
}

export interface StarterProgram {
  id: string;
  name: string;
  tag: string;
  blurb: string;
  templates: StarterTemplate[];
  /** Cautious first Targets as a fraction of the Lifter's bodyweight; `bar` means never below the empty barbell. */
  startingWeights?: Record<string, { ratio: number; bar?: boolean }>;
}

/** A first Target from bodyweight: `ratio` × bodyweight rounded to the Increment, and at least `floor`. Same unit throughout. */
export function startingWeight(ratio: number, bodyweight: number, increment: number, floor = 0): number {
  const w = increment > 0 ? Math.round((ratio * bodyweight) / increment) * increment : ratio * bodyweight;
  return Math.max(floor, Math.round(w * 100) / 100);
}

// A 3-day full-body Cycle for strength and size.
const FULL_BODY: StarterTemplate[] = [
  { name: 'Full Body A', slots: [
    { exerciseId: 'back-squat', sets: 3 }, { exerciseId: 'bench-press', sets: 3 }, { exerciseId: 'barbell-row', sets: 3 },
    { exerciseId: 'db-lateral-raise', sets: 3 }, { exerciseId: 'triceps-pushdown', sets: 2 }] },
  { name: 'Full Body B', slots: [
    { exerciseId: 'romanian-deadlift', sets: 3 }, { exerciseId: 'overhead-press', sets: 3 }, { exerciseId: 'lat-pulldown', sets: 3 },
    { exerciseId: 'lying-leg-curl', sets: 3 }, { exerciseId: 'db-curl', sets: 2 }] },
  { name: 'Full Body C', slots: [
    { exerciseId: 'deadlift', sets: 3 }, { exerciseId: 'incline-db-press', sets: 3 }, { exerciseId: 'seated-cable-row', sets: 3 },
    { exerciseId: 'leg-press', sets: 3 }, { exerciseId: 'face-pull', sets: 2 }] },
];

// A 2-day Cycle for bone strength, after the LIFTMOR trial: impact first while fresh, then heavy lifts that load the hips
// and spine, presses and pulls that load the arms and wrists, and back-extensor and single-leg work for posture and balance.
const BONE_STRENGTH: StarterTemplate[] = [
  { name: 'Bone Strength A', slots: [
    { exerciseId: 'jump-and-land', sets: 3 }, { exerciseId: 'back-squat', sets: 3 }, { exerciseId: 'overhead-press', sets: 3 },
    { exerciseId: 'seated-cable-row', sets: 3 }, { exerciseId: 'reverse-lunge', sets: 2 }] },
  { name: 'Bone Strength B', slots: [
    { exerciseId: 'drop-landing', sets: 3 }, { exerciseId: 'deadlift', sets: 3 }, { exerciseId: 'db-bench-press', sets: 3 },
    { exerciseId: 'lat-pulldown', sets: 3 }, { exerciseId: 'back-extension', sets: 2 }] },
];

export const STARTER_PROGRAMS: StarterProgram[] = [
  { id: 'full-body', name: '3-day full-body starter program', tag: 'Recommended', templates: FULL_BODY,
    blurb: 'Three workouts you rotate through, about an hour each. Main lifts for strength, accessories for size.' },
  { id: 'bone-strength', name: '2-day bone strength program', tag: 'Bone health', templates: BONE_STRENGTH,
    // Light enough for someone new to lifting to learn the movements; Double Progression takes it from there.
    // Lunges start without dumbbells; jumps, landings and back extensions are Bodyweight Exercises and start at 0 anyway.
    startingWeights: {
      'back-squat': { ratio: 0.3, bar: true }, 'deadlift': { ratio: 0.4, bar: true }, 'overhead-press': { ratio: 0.15 },
      'db-bench-press': { ratio: 0.06 }, 'seated-cable-row': { ratio: 0.3 }, 'lat-pulldown': { ratio: 0.3 }, 'reverse-lunge': { ratio: 0 },
    },
    blurb: 'Two workouts a week, at least two days apart, about 45 minutes each. Jumps and landings, then heavy squats, deadlifts and presses: the loading shown to build bone density.' },
];

export const starterProgram = (id: string): StarterProgram => STARTER_PROGRAMS.find((p) => p.id === id) ?? STARTER_PROGRAMS[0];
