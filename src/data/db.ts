import Dexie, { type Table } from 'dexie';
import type { AgeBand, Sex } from '../domain/levels';
import type { OutcomeKind } from '../domain/progression';
import type { Equipment, Unit } from '../domain/units';
import type { Group } from '../lib/library';

// Everything is stored on the device first (docs/adr/0002). Ids are random UUIDs so records can sync later.

export interface Settings {
  id: 'me';
  unit: Unit;
  /** Index into the Cycle (Templates by order) of the Template suggested next. */
  nextTemplate: number;
  onboarded: boolean;
  /** Sessions a week the Lifter aims for; absent means one per Template in the Cycle. */
  weeklyGoal?: number;
  /** Working Sets per muscle group a week, low and high; absent means a default from the Cycle's length. */
  groupTarget?: [number, number];
  /** For strength levels only. Absent or null means not given, and levels stay hidden. */
  sex?: Sex | null;
  ageBand?: AgeBand | null;
}

/** A Lifter's settings and progression state for one Exercise. */
export interface ExerciseState {
  id: string;
  repMin: number;
  repMax: number;
  increment: number;
  restSec: number;
  /** null until the Lifter enters a starting weight. */
  targetWeight: number | null;
  best: number | null;
  stallCount: number;
  /** Hidden from the "not in any workout" list. Cleared when the Exercise is added to a Template again. */
  archived?: boolean;
  updatedAt: number;
}

/** An Exercise the Lifter made themselves. It has no Demo; its defaults come from its equipment. */
export interface CustomExercise {
  id: string;
  name: string;
  group: Group;
  equipment: Equipment;
  perSide?: boolean;
  repsOnly?: boolean;
  updatedAt: number;
}

export interface Slot {
  exerciseId: string;
  sets: number;
  /** Set on a Session's plan when the Lifter Swapped this Slot's Exercise for the day. */
  swappedFrom?: string;
}

export interface Template {
  id: string;
  name: string;
  order: number;
  slots: Slot[];
  updatedAt: number;
}

export interface RestTimer {
  endsAt: number;
  durMs: number;
  exerciseId: string;
}

/** Where the Lifter is within a Session, kept so a Session can be resumed after the app is closed. */
export interface SessionUi {
  current: number;
  warm: Record<string, number>;
  /** Weight in use this Session after a Drop; absent means the Target. */
  weightNow: Record<string, number>;
  rest: RestTimer | null;
  restOver: boolean;
  /** Exercise with a Drop offer showing. */
  drop: string | null;
}

export interface ExerciseResult {
  exerciseId: string;
  kind: OutcomeKind;
  summary: string;
  detail: string;
  nextWeight: number;
}

export interface Session {
  id: string;
  templateId: string;
  templateName: string;
  startedAt: number;
  finishedAt: number | null;
  plan: Slot[];
  ui: SessionUi;
  results?: ExerciseResult[];
  /** Claude's coaching review of this Session, saved once it has arrived. */
  feedback?: SessionFeedback;
}

export interface SessionFeedback {
  text: string;
  model: string;
  at: number;
  /** Claude's Target for each Exercise performed, offered to the Lifter one change at a time. Absent on older feedback. */
  suggestions?: CoachSuggestion[];
}

/**
 * Claude's next Target for one Exercise. "agreed" means it matched what the app had already set; the rest are changes the
 * Lifter answers one by one. "stale" means the Exercise changed after the suggestion arrived, so it was not applied.
 */
export interface CoachSuggestion {
  exerciseId: string;
  weight: number;
  repMin: number;
  repMax: number;
  reason: string;
  /** The Exercise's Target and Rep Range when the suggestion arrived. */
  was: { weight: number | null; repMin: number; repMax: number };
  status: 'agreed' | 'pending' | 'accepted' | 'kept' | 'stale';
}

/** A logged Working Set. Sets are only ever added (or the last one undone), so they never conflict when syncing. */
export interface LoggedSet {
  id: string;
  sessionId: string;
  exerciseId: string;
  n: number;
  weight: number;
  reps: number;
  rir: number | null;
  loggedAt: number;
}

/** One weigh-in, in the Lifter's unit. */
export interface Bodyweight {
  id: string;
  at: number;
  weight: number;
}

/** One change Claude suggests in a Review, answered by the Lifter one at a time. */
export type ReviewChange =
  | ({ type: 'target' } & CoachSuggestion)
  | { type: 'add'; templateId: string; exerciseId: string; sets: number; reason: string; status: CoachSuggestion['status'] }
  | { type: 'swap'; templateId: string; from: string; to: string; reason: string; status: CoachSuggestion['status'] };

/** Claude's review of a month (or the last four weeks) of training. */
export interface Review {
  id: string;
  /** "2026-11" for a calendar month; "recent-<timestamp>" for an on-demand last-4-weeks review. */
  period: string;
  label: string;
  from: number;
  to: number;
  createdAt: number;
  model: string;
  headline: string;
  /** Markdown: What went well, Watch out for, Plan. */
  text: string;
  stats: { sessions: number; goal: number; records: number; volumeChangePct: number | null };
  changes: ReviewChange[];
  seen: boolean;
}

export class DailyRepDB extends Dexie {
  settings!: Table<Settings, string>;
  exercises!: Table<ExerciseState, string>;
  templates!: Table<Template, string>;
  sessions!: Table<Session, string>;
  sets!: Table<LoggedSet, string>;
  customExercises!: Table<CustomExercise, string>;
  bodyweights!: Table<Bodyweight, string>;
  reviews!: Table<Review, string>;

  constructor(name = 'dailyrep') {
    super(name);
    this.version(1).stores({
      settings: 'id',
      exercises: 'id',
      templates: 'id, order',
      sessions: 'id, startedAt, finishedAt',
      sets: 'id, sessionId, exerciseId, [exerciseId+loggedAt]',
    });
    this.version(2).stores({ customExercises: 'id' });
    this.version(3).stores({ bodyweights: 'id, at' });
    this.version(4).stores({ reviews: 'id, period, createdAt' });
  }
}

export const db = new DailyRepDB();
