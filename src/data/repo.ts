import { evaluate, roundTo, withRepRange, withTarget, type ProgressState } from '../domain/progression';
import { recoveryCheck, type PastSession, type RecoveryWarning, type Worked } from '../domain/recovery';
import { planFor, type Period } from '../domain/review';
import { STARTER_PROGRAMS, starterProgram, startingWeight } from '../domain/starterProgram';
import { measureFor, recordsSet } from '../domain/strength';
import { defaultGroupTarget, defaultWeeklyGoal } from '../domain/workload';
import { barWeight, defaultIncrement, fmtNum, fmtWeight, type Unit } from '../domain/units';
import { customExercise, LIBRARY, libraryExercise, mainMuscle, registerCustomExercise, type CustomDef, type LibraryExercise } from '../lib/library';
import {
  db, type Bodyweight, type CoachSuggestion, type Review, type ReviewChange, type CustomExercise, type ExerciseResult, type ExerciseState, type LoggedSet, type Session, type SessionFeedback, type SessionUi,
  type Settings,
  type Slot, type Template,
} from './db';

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const DEFAULT_SETTINGS: Settings = { id: 'me', unit: 'kg', nextTemplate: 0, onboarded: false };

// ---------- settings ----------

export async function getSettings(): Promise<Settings> {
  return (await db.settings.get('me')) ?? DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Omit<Settings, 'id'>>): Promise<void> {
  await db.settings.put({ ...(await getSettings()), ...patch });
}

// ---------- exercises ----------

/** A Built-in Exercise, or one of the Lifter's Custom Exercises read straight from the database. */
async function findExercise(id: string): Promise<LibraryExercise | undefined> {
  const lib = libraryExercise(id);
  if (lib) return lib;
  const custom = await db.customExercises.get(id);
  return custom && customExercise(custom);
}

function newExerciseState(lib: LibraryExercise, unit: Unit): ExerciseState {
  const id = lib.id;
  return {
    id,
    repMin: lib.min,
    repMax: lib.max,
    increment: defaultIncrement(lib.inc, unit),
    restSec: lib.rest,
    targetWeight: lib.equipment === 'bodyweight' ? 0 : null,
    best: null,
    stallCount: 0,
    updatedAt: Date.now(),
  };
}

/** Create a Lifter's state for any of these Exercises that don't have one yet. */
export async function ensureExercises(ids: string[]): Promise<void> {
  const { unit } = await getSettings();
  const existing = new Set((await db.exercises.bulkGet(ids)).filter(Boolean).map((e) => e!.id));
  const fresh: ExerciseState[] = [];
  for (const id of new Set(ids)) {
    if (existing.has(id)) continue;
    const lib = await findExercise(id);
    if (!lib) throw new Error(`Unknown exercise: ${id}`);
    fresh.push(newExerciseState(lib, unit));
  }
  if (fresh.length) await db.exercises.bulkPut(fresh);
}

/** Make a Custom Exercise and the Lifter's state for it. Returns its id. */
export async function createCustomExercise(def: Omit<CustomDef, 'id'>): Promise<string> {
  const name = def.name.trim();
  if (!name) throw new Error('Give the exercise a name.');
  const id = `custom-${uid()}`;
  const row: CustomExercise = { ...def, name, id, updatedAt: Date.now() };
  await db.customExercises.put(row);
  registerCustomExercise(row);
  await ensureExercises([id]);
  return id;
}

/** Rename or regroup a Custom Exercise. Its settings, target and history stay as they are. */
export async function updateCustomExercise(id: string, patch: Partial<Pick<CustomExercise, 'name' | 'group' | 'perSide'>>): Promise<void> {
  const cur = await db.customExercises.get(id);
  if (!cur) return;
  const name = patch.name?.trim();
  const row: CustomExercise = { ...cur, ...patch, name: name || cur.name, updatedAt: Date.now() };
  await db.customExercises.put(row);
  registerCustomExercise(row);
}

export async function setTarget(exerciseId: string, weight: number): Promise<void> {
  const ex = await db.exercises.get(exerciseId);
  if (!ex) return;
  const next = withTarget(weight);
  await db.exercises.put({ ...ex, ...next, updatedAt: Date.now() });
}

export async function updateExerciseSettings(
  exerciseId: string,
  patch: Pick<ExerciseState, 'repMin' | 'repMax' | 'increment' | 'restSec'>,
): Promise<void> {
  const ex = await db.exercises.get(exerciseId);
  if (!ex) return;
  let next: ExerciseState = { ...ex, ...patch, updatedAt: Date.now() };
  if (patch.repMin !== ex.repMin || patch.repMax !== ex.repMax) {
    next = { ...next, ...withRepRange({ targetWeight: ex.targetWeight ?? 0, best: ex.best, stallCount: ex.stallCount }, patch.repMin, patch.repMax), targetWeight: ex.targetWeight };
  }
  await db.exercises.put(next);
}

// ---------- templates (the Cycle is the Templates in order) ----------

export async function cycle(): Promise<Template[]> {
  return db.templates.orderBy('order').toArray();
}

/**
 * Copy a Starter Program into the Lifter's Cycle. With their bodyweight (in their unit), Exercises the program suggests
 * starting weights for get a first Target, unless they already have one.
 */
export async function acceptStarterProgram(programId = STARTER_PROGRAMS[0].id, bodyweight?: number): Promise<void> {
  const { templates, startingWeights } = starterProgram(programId);
  const existing = await db.templates.count();
  const now = Date.now();
  await db.templates.bulkPut(templates.map((t, i) => ({ id: uid(), name: t.name, order: existing + i, slots: t.slots.map((s) => ({ ...s })), updatedAt: now })));
  await ensureExercises(templates.flatMap((t) => t.slots.map((s) => s.exerciseId)));
  if (bodyweight && bodyweight > 0) await logBodyweight(bodyweight);
  if (bodyweight && bodyweight > 0 && startingWeights) {
    const { unit } = await getSettings();
    for (const [id, { ratio, bar }] of Object.entries(startingWeights)) {
      const ex = await db.exercises.get(id);
      if (ex?.targetWeight === null) await setTarget(id, startingWeight(ratio, bodyweight, ex.increment, bar ? barWeight(unit) : 0));
    }
  }
  await updateSettings({ onboarded: true });
}

export async function addTemplate(name: string): Promise<string> {
  const last = await db.templates.orderBy('order').last();
  const id = uid();
  await db.templates.put({ id, name, order: (last?.order ?? -1) + 1, slots: [], updatedAt: Date.now() });
  return id;
}

export async function saveTemplate(t: Template): Promise<void> {
  const ids = t.slots.map((s) => s.exerciseId);
  await ensureExercises(ids);
  await db.templates.put({ ...t, updatedAt: Date.now() });
  const archived = (await db.exercises.bulkGet(ids)).filter((e) => e?.archived);
  if (archived.length) await db.exercises.bulkPut(archived.map((e) => ({ ...e!, archived: false, updatedAt: Date.now() })));
}

/** Add an Exercise to the end of a Template with 3 Working Sets. */
export async function addToTemplate(templateId: string, exerciseId: string): Promise<void> {
  const t = await db.templates.get(templateId);
  if (t) await saveTemplate({ ...t, slots: [...t.slots, { exerciseId, sets: 3 }] });
}

/** Exercises the Lifter has trained or set a weight for that aren't in any Template and haven't been archived. */
export async function unusedExercises(): Promise<ExerciseState[]> {
  const inProgram = new Set((await cycle()).flatMap((t) => t.slots.map((s) => s.exerciseId)));
  const trained = new Set((await db.sets.toArray()).map((x) => x.exerciseId));
  return (await db.exercises.toArray())
    .filter((e) => !e.archived && !inProgram.has(e.id) && (trained.has(e.id) || (e.targetWeight ?? 0) > 0));
}

export async function archiveExercise(id: string): Promise<void> {
  await db.exercises.update(id, { archived: true, updatedAt: Date.now() });
}

/** Exercises in the program that still need a starting weight. */
export async function exercisesWithoutTarget(): Promise<string[]> {
  const ids = [...new Set((await cycle()).flatMap((t) => t.slots.map((s) => s.exerciseId)))];
  const states = await db.exercises.bulkGet(ids);
  return ids.filter((_, i) => states[i]?.targetWeight === null);
}

export async function deleteTemplate(id: string): Promise<void> {
  await db.templates.delete(id);
  const rest = await cycle();
  await db.templates.bulkPut(rest.map((t, i) => ({ ...t, order: i })));
  const s = await getSettings();
  if (s.nextTemplate >= rest.length) await updateSettings({ nextTemplate: 0 });
}

export async function moveTemplate(id: string, dir: -1 | 1): Promise<void> {
  const list = await cycle();
  const i = list.findIndex((t) => t.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  await db.templates.bulkPut(list.map((t, k) => ({ ...t, order: k })));
}

// ---------- sessions ----------

const freshUi = (): SessionUi => ({ current: 0, warm: {}, weightNow: {}, rest: null, restOver: false, drop: null });

export async function activeSession(): Promise<Session | undefined> {
  return db.sessions.filter((s) => s.finishedAt === null).first();
}

export async function startSession(templateId: string): Promise<string> {
  const t = await db.templates.get(templateId);
  if (!t) throw new Error('Template not found');
  await ensureExercises(t.slots.map((s) => s.exerciseId));
  const id = uid();
  await db.sessions.put({ id, templateId, templateName: t.name, startedAt: Date.now(), finishedAt: null, plan: t.slots.map((s) => ({ ...s })), ui: freshUi() });
  return id;
}

export async function updateSessionUi(id: string, patch: Partial<SessionUi>): Promise<void> {
  const s = await db.sessions.get(id);
  if (s) await db.sessions.put({ ...s, ui: { ...s.ui, ...patch } });
}

export async function logSet(sessionId: string, exerciseId: string, weight: number, reps: number, rir: number | null): Promise<LoggedSet> {
  const n = (await db.sets.where('sessionId').equals(sessionId).filter((x) => x.exerciseId === exerciseId).count()) + 1;
  const set: LoggedSet = { id: uid(), sessionId, exerciseId, n, weight, reps, rir, loggedAt: Date.now() };
  await db.sets.put(set);
  return set;
}

export async function undoLastSet(sessionId: string, exerciseId: string): Promise<void> {
  const sets = await sessionSets(sessionId, exerciseId);
  const last = sets.at(-1);
  if (last) await db.sets.delete(last.id);
}

export async function sessionSets(sessionId: string, exerciseId?: string): Promise<LoggedSet[]> {
  const all = await db.sets.where('sessionId').equals(sessionId).toArray();
  return all.filter((x) => !exerciseId || x.exerciseId === exerciseId).sort((a, b) => a.loggedAt - b.loggedAt || a.n - b.n);
}

/** Number an Exercise's sets in a Session 1, 2, 3… in the order they were logged. */
async function renumber(sessionId: string, exerciseId: string): Promise<void> {
  const sets = await sessionSets(sessionId, exerciseId);
  await db.sets.bulkPut(sets.map((x, i) => ({ ...x, n: i + 1 })));
}

/**
 * Correct a logged Set's weight, reps, RIR or Exercise. Targets are left as they are:
 * progression already ran when the Session finished, and the Lifter can change a Target on the Exercise screen.
 */
export async function updateSet(id: string, patch: Partial<Pick<LoggedSet, 'exerciseId' | 'weight' | 'reps' | 'rir'>>): Promise<void> {
  const cur = await db.sets.get(id);
  if (!cur) return;
  const next = { ...cur, ...patch };
  if (!(next.weight >= 0) || !Number.isInteger(next.reps) || next.reps < 0) throw new Error('Enter a weight of 0 or more and a whole number of reps.');
  if (next.exerciseId !== cur.exerciseId) await ensureExercises([next.exerciseId]);
  await db.transaction('rw', db.sets, async () => {
    await db.sets.put(next);
    if (next.exerciseId !== cur.exerciseId) {
      await renumber(cur.sessionId, cur.exerciseId);
      await renumber(cur.sessionId, next.exerciseId);
    }
  });
}

/** Delete a logged Set. A finished Session left with no sets is deleted too. */
export async function deleteSet(id: string): Promise<void> {
  const cur = await db.sets.get(id);
  if (!cur) return;
  await db.transaction('rw', db.sets, db.sessions, async () => {
    await db.sets.delete(id);
    await renumber(cur.sessionId, cur.exerciseId);
    const s = await db.sessions.get(cur.sessionId);
    if (s && s.finishedAt !== null && !(await db.sets.where('sessionId').equals(cur.sessionId).count())) await db.sessions.delete(cur.sessionId);
  });
}

/** Delete finished Sessions that have no sets, such as ones finished empty before that was prevented. */
export async function removeEmptySessions(): Promise<void> {
  await db.transaction('rw', db.sets, db.sessions, async () => {
    const withSets = new Set((await db.sets.toArray()).map((x) => x.sessionId));
    const empty = await db.sessions.filter((s) => s.finishedAt !== null && !withSets.has(s.id)).primaryKeys();
    await db.sessions.bulkDelete(empty);
  });
}

/** Put `exerciseId` in place of `original` in a Template, keeping the Slot's sets. */
async function replaceInTemplate(templateId: string, original: string, exerciseId: string): Promise<void> {
  const t = await db.templates.get(templateId);
  const i = t?.slots.findIndex((p) => p.exerciseId === original) ?? -1;
  if (t && i >= 0) await saveTemplate({ ...t, slots: t.slots.map((p, k) => (k === i ? { ...p, exerciseId } : p)) });
}

/**
 * Swap a Slot's Exercise. Only allowed before any of its sets are logged. A one-off Swap is a substitution for this Session
 * only; a permanent one also replaces the Exercise in the Template.
 */
export async function swapSlot(sessionId: string, index: number, exerciseId: string, permanent = false): Promise<void> {
  const s = await db.sessions.get(sessionId);
  if (!s) return;
  const slot = s.plan[index];
  if ((await sessionSets(sessionId, slot.exerciseId)).length) return;
  await ensureExercises([exerciseId]);
  const original = slot.swappedFrom ?? slot.exerciseId;
  if (permanent) await replaceInTemplate(s.templateId, original, exerciseId);
  const plan = s.plan.map((p, i): Slot => (i !== index ? p : permanent ? { exerciseId, sets: p.sets } : { exerciseId, sets: p.sets, swappedFrom: original }));
  await db.sessions.put({ ...s, plan });
}

/** Exercises with sets logged in a Session that aren't in its plan, e.g. after correcting a set's Exercise in History. */
export async function unplannedExercises(sessionId: string): Promise<{ exerciseId: string; sets: number; unlogged: string[] }[]> {
  const s = await db.sessions.get(sessionId);
  if (!s) return [];
  const sets = await sessionSets(sessionId);
  const planned = new Set(s.plan.map((p) => p.exerciseId));
  const logged = new Set(sets.map((x) => x.exerciseId));
  const unlogged = s.plan.filter((p) => !logged.has(p.exerciseId)).map((p) => p.exerciseId);
  return [...logged].filter((id) => !planned.has(id))
    .map((exerciseId) => ({ exerciseId, sets: sets.filter((x) => x.exerciseId === exerciseId).length, unlogged }));
}

/**
 * Settle an Exercise logged outside a Session's plan. With `replaces` it takes that Slot's place; without, it's added as an extra.
 * Permanent also changes the Template; one-off records a substitution for that Session only.
 */
export async function resolveUnplanned(sessionId: string, exerciseId: string, replaces: string | null, permanent: boolean): Promise<void> {
  const s = await db.sessions.get(sessionId);
  if (!s) return;
  const count = (await sessionSets(sessionId, exerciseId)).length;
  let plan: Slot[];
  if (replaces) {
    const original = s.plan.find((p) => p.exerciseId === replaces)?.swappedFrom ?? replaces;
    plan = s.plan.map((p) => (p.exerciseId !== replaces ? p : permanent ? { exerciseId, sets: p.sets } : { exerciseId, sets: p.sets, swappedFrom: original }));
    if (permanent) await replaceInTemplate(s.templateId, original, exerciseId);
  } else {
    plan = [...s.plan, { exerciseId, sets: count }];
    if (permanent) await addToTemplate(s.templateId, exerciseId);
  }
  await db.sessions.put({ ...s, plan });
}

/** A Session must last a minute to count; a shorter one is treated as empty. */
export const MIN_SESSION_MS = 60_000;
export const tooShort = (s: Pick<Session, 'startedAt'>, endedAt: number) => endedAt - s.startedAt < MIN_SESSION_MS;
/** A finished Session that counts: it lasted at least a minute. Sessions with no sets are deleted, so they never get here. */
export const counts = (s: Session) => s.finishedAt !== null && !tooShort(s, s.finishedAt);

/** True when no other counting Session has sets of this Exercise. */
async function firstTime(exerciseId: string, sessionId: string): Promise<boolean> {
  const others = new Set((await db.sets.where('exerciseId').equals(exerciseId).toArray()).map((x) => x.sessionId).filter((id) => id !== sessionId));
  const sessions = await db.sessions.bulkGet([...others]);
  return !sessions.some((s) => s && counts(s));
}

/** Whether this Session is the first time each of these Exercises is being trained. */
export async function firstTimes(exerciseIds: string[], sessionId: string): Promise<Record<string, boolean>> {
  return Object.fromEntries(await Promise.all(exerciseIds.map(async (id) => [id, await firstTime(id, sessionId)] as const)));
}

/** Finished Sessions that lasted under a minute, from before such Sessions were refused. */
export async function shortSessions(): Promise<Session[]> {
  return db.sessions.filter((s) => s.finishedAt !== null && !counts(s)).toArray();
}

/**
 * Finish a Session: run Double Progression for every Exercise with logged sets and advance the Cycle.
 * A Session with no sets logged is deleted instead, and the Cycle stays where it was. One under a minute old can't be finished:
 * the Lifter is offered to delete it or keep training.
 */
export async function finishSession(sessionId: string): Promise<ExerciseResult[]> {
  return db.transaction('rw', [db.sessions, db.sets, db.exercises, db.settings, db.templates, db.customExercises], async () => {
    const s = await db.sessions.get(sessionId);
    if (!s) throw new Error('Session not found');
    if (!(await db.sets.where('sessionId').equals(sessionId).count())) {
      await db.sessions.delete(sessionId);
      return [];
    }
    if (tooShort(s, Date.now())) throw new Error("A session under a minute long doesn't count. Delete it or keep training.");
    const { unit } = await getSettings();
    const results: ExerciseResult[] = [];
    const seen = new Set<string>();
    for (const slot of s.plan) {
      if (seen.has(slot.exerciseId)) continue;
      seen.add(slot.exerciseId);
      const sets = await sessionSets(sessionId, slot.exerciseId);
      const ex = await db.exercises.get(slot.exerciseId);
      const lib = await findExercise(slot.exerciseId);
      if (!sets.length || !ex || !lib) continue;
      const planned = s.plan.filter((p) => p.exerciseId === slot.exerciseId).reduce((a, p) => a + p.sets, 0);
      const state: ProgressState = { targetWeight: ex.targetWeight ?? sets[0].weight, best: ex.best, stallCount: ex.stallCount };
      const rules = { repMin: ex.repMin, repMax: ex.repMax, increment: ex.increment, repsOnly: lib.repsOnly, bodyweight: lib.equipment === 'bodyweight' };
      const out = evaluate(state, rules, sets, planned, (w) => fmtWeight(w, unit, lib.equipment), { first: await firstTime(slot.exerciseId, sessionId) });
      await db.exercises.put({ ...ex, ...out.next, updatedAt: Date.now() });
      results.push({ exerciseId: slot.exerciseId, kind: out.kind, summary: out.summary, detail: out.detail, nextWeight: out.next.targetWeight });
    }
    const list = await db.templates.orderBy('order').toArray();
    const idx = list.findIndex((t) => t.id === s.templateId);
    if (idx >= 0 && list.length) await updateSettings({ nextTemplate: (idx + 1) % list.length });
    await db.sessions.put({ ...s, finishedAt: Date.now(), results, ui: { ...s.ui, rest: null } });
    return results;
  });
}

export async function discardSession(sessionId: string): Promise<void> {
  await db.transaction('rw', [db.sessions, db.sets], async () => {
    await db.sets.where('sessionId').equals(sessionId).delete();
    await db.sessions.delete(sessionId);
  });
}

// ---------- recovery ----------

export interface RecoveryAdvice extends RecoveryWarning {
  /** Another Template in the Cycle that's fine to do today, if there is one. */
  instead: { id: string; name: string } | null;
}

async function worked(exerciseIds: string[]): Promise<Worked[]> {
  const out: Worked[] = [];
  for (const id of new Set(exerciseIds)) {
    const e = await findExercise(id);
    if (e) out.push({ muscle: mainMuscle(e), group: e.group });
  }
  return out;
}

/** Warns when this Template trains a muscle that hasn't had a day's rest since it was last trained; null when it's fine. */
export async function recoveryAdvice(templateId: string, now = Date.now()): Promise<RecoveryAdvice | null> {
  const recent = await db.sessions.where('startedAt').above(now - 3 * 86_400_000).filter(counts).toArray();
  const past: PastSession[] = [];
  for (const s of recent) past.push({ name: s.templateName, finishedAt: s.finishedAt!, worked: await worked((await sessionSets(s.id)).map((x) => x.exerciseId)) });
  const check = async (t: Template) => recoveryCheck(await worked(t.slots.map((s) => s.exerciseId)), past, now);
  const templates = await cycle();
  const t = templates.find((x) => x.id === templateId);
  const warning = t && await check(t);
  if (!t || !warning) return null;
  // The first Template after this one in the Cycle that needs no rest.
  const at = templates.indexOf(t);
  let instead: Template | null = null;
  for (let i = 1; i < templates.length && !instead; i++) {
    const other = templates[(at + i) % templates.length];
    if (other.slots.length && !(await check(other))) instead = other;
  }
  return { ...warning, instead: instead && { id: instead.id, name: instead.name } };
}

// ---------- history ----------

/** The sets from the most recent other Session in which this Exercise was performed. */
export async function lastSessionSets(exerciseId: string, excludeSessionId?: string): Promise<LoggedSet[]> {
  const latest = await db.sets
    .where('[exerciseId+loggedAt]').between([exerciseId, -Infinity], [exerciseId, Infinity])
    .reverse().filter((x) => x.sessionId !== excludeSessionId).first();
  if (!latest) return [];
  return sessionSets(latest.sessionId, exerciseId);
}

export interface HistoryPoint {
  sessionId: string;
  date: number;
  sets: LoggedSet[];
  topWeight: number;
  e1rm: number;
}

/** One Exercise's Sets grouped into finished Sessions, oldest first. */
function toHistory(sets: LoggedSet[], finished: Set<string>): HistoryPoint[] {
  const bySession = new Map<string, LoggedSet[]>();
  for (const x of sets) if (finished.has(x.sessionId)) bySession.set(x.sessionId, [...(bySession.get(x.sessionId) ?? []), x]);
  return [...bySession.entries()]
    .map(([sessionId, list]) => {
      list.sort((a, b) => a.n - b.n);
      return {
        sessionId,
        date: Math.min(...list.map((x) => x.loggedAt)),
        sets: list,
        topWeight: Math.max(...list.map((x) => x.weight)),
        e1rm: Math.max(...list.map((x) => (x.reps <= 1 ? x.weight : x.weight * (1 + x.reps / 30)))),
      };
    })
    .sort((a, b) => a.date - b.date);
}

const finishedIds = async () => new Set((await db.sessions.filter((s) => s.finishedAt !== null).toArray()).map((s) => s.id));

export async function exerciseHistory(exerciseId: string): Promise<HistoryPoint[]> {
  return toHistory(await db.sets.where('exerciseId').equals(exerciseId).toArray(), await finishedIds());
}

/** Every Exercise's history at once, for the Progress list. Exercises never performed are left out. */
export async function allExerciseHistories(): Promise<Map<string, HistoryPoint[]>> {
  const finished = await finishedIds();
  const byEx = new Map<string, LoggedSet[]>();
  for (const x of await db.sets.toArray()) byEx.set(x.exerciseId, [...(byEx.get(x.exerciseId) ?? []), x]);
  const out = new Map<string, HistoryPoint[]>();
  for (const [id, sets] of byEx) { const h = toHistory(sets, finished); if (h.length) out.set(id, h); }
  return out;
}

// ---------- training report (plain text to paste into an AI assistant for analysis) ----------

const day = (t: number) => new Date(t).toISOString().slice(0, 10);

const FULL_REVIEW_ASK = 'Please analyse my progress per exercise, my current working weights, any stalls or imbalances, and suggest what to focus on next.';

/** Every finished Session, plus current Targets and the Cycle, as Markdown a person can paste into a chat. */
export async function trainingReport(ask = FULL_REVIEW_ASK): Promise<string> {
  const { unit } = await getSettings();
  const sessions = (await db.sessions.filter(counts).toArray()).sort((a, b) => a.startedAt - b.startedAt);
  const sets = await db.sets.toArray();
  const names = new Map<string, LibraryExercise | undefined>();
  const ex = async (id: string) => {
    if (!names.has(id)) names.set(id, await findExercise(id));
    return names.get(id);
  };
  const name = async (id: string) => (await ex(id))?.name ?? id;
  const w = async (id: string, kg: number) => {
    const e = await ex(id);
    return e?.repsOnly ? 'bodyweight' : fmtWeight(kg, unit, e?.equipment);
  };

  const out: string[] = [
    '# My DailyRep training log',
    '',
    'I track my strength training in DailyRep, which uses double progression: each exercise has a target weight and a rep range;',
    'when every planned set reaches the top of the range the weight goes up by the increment (more if the reps went well past the range),',
    'and after 3 sessions with no progress it deloads. "Baseline" marks the first time an exercise was logged.',
    ask,
    '',
    `Exported ${day(Date.now())}. Weights are in ${unit}. "RIR" = reps in reserve. "per side" = weight of one dumbbell or one side.`,
    `${sessions.length} finished session${sessions.length === 1 ? '' : 's'}${sessions.length ? `, ${day(sessions[0].startedAt)} to ${day(sessions.at(-1)!.startedAt)}` : ''}.`,
    '',
    '## Current working weights',
    '',
    '| Exercise | Group | Target | Rep range | Increment | Sessions without progress |',
    '|---|---|---|---|---|---|',
  ];
  const states = await db.exercises.toArray();
  const rows: [string, string][] = [];
  for (const s of states) {
    const e = await ex(s.id);
    const target = s.targetWeight === null ? 'not set' : await w(s.id, s.targetWeight);
    const inc = e?.repsOnly ? '—' : `${fmtNum(s.increment)} ${unit}`;
    rows.push([e?.group ?? '', `| ${e?.name ?? s.id}${e?.perSide ? ' (per side)' : ''} | ${e?.group ?? ''} | ${target} | ${s.repMin}–${s.repMax} | ${inc} | ${s.stallCount} |`]);
  }
  out.push(...rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1])).map((r) => r[1]));

  out.push('', '## Program (the cycle of workouts, in order)', '');
  for (const t of await cycle()) {
    const slots = await Promise.all(t.slots.map(async (s) => `${await name(s.exerciseId)} ${s.sets}×`));
    out.push(`- **${t.name}**: ${slots.join(', ') || '(empty)'}`);
  }

  out.push('', '## Session log (oldest first)');
  for (const s of sessions) {
    const mins = Math.round(((s.finishedAt ?? s.startedAt) - s.startedAt) / 60000);
    out.push('', `### ${day(s.startedAt)} — ${s.templateName} (${mins} min)`);
    const mine = sets.filter((x) => x.sessionId === s.id).sort((a, b) => a.loggedAt - b.loggedAt || a.n - b.n);
    const ids = [...new Set([...s.plan.map((p) => p.exerciseId), ...mine.map((x) => x.exerciseId)])];
    for (const id of ids) {
      const done = mine.filter((x) => x.exerciseId === id);
      const slot = s.plan.find((p) => p.exerciseId === id);
      const swapped = slot?.swappedFrom ? ` (substitution for ${await name(slot.swappedFrom)})` : '';
      if (!done.length) { out.push(`- ${await name(id)}${swapped}: skipped`); continue; }
      const list = await Promise.all(done.map(async (x) => `${await w(id, x.weight)} × ${x.reps}${x.rir === null ? '' : ` @RIR ${x.rir}`}`));
      const result = s.results?.find((r) => r.exerciseId === id);
      out.push(`- ${await name(id)}${swapped}: ${list.join(', ')}${result ? ` → ${result.summary}` : ''}`);
    }
  }
  return out.join('\n') + '\n';
}

/**
 * The full training log followed by the Session just finished in detail: every set, what Double Progression decided,
 * and the Target it set for next time. This is what's sent to Claude for a coaching review of that Session.
 */
export async function sessionReviewPrompt(sessionId: string): Promise<string> {
  const s = await db.sessions.get(sessionId);
  if (!s || s.finishedAt === null) throw new Error('Only a finished session can be reviewed.');
  const { unit } = await getSettings();
  const log = await trainingReport('I have just finished the session described at the end. Please review it and set my targets for next time.');
  const sets = await sessionSets(sessionId);
  const mins = Math.round((s.finishedAt - s.startedAt) / 60000);
  const out = [
    '', '## The session to review', '',
    `${day(s.startedAt)}, ${s.templateName}, ${mins} min, ${sets.length} working sets. Rest is timed between sets.`,
  ];
  const ids = [...new Set([...s.plan.map((p) => p.exerciseId), ...sets.map((x) => x.exerciseId)])];
  for (const id of ids) {
    const e = await findExercise(id);
    const st = await db.exercises.get(id);
    const planned = s.plan.filter((p) => p.exerciseId === id).reduce((a, p) => a + p.sets, 0);
    const done = sets.filter((x) => x.exerciseId === id);
    const w = (kg: number) => (e?.repsOnly ? 'bodyweight' : fmtWeight(kg, unit, e?.equipment));
    out.push('', `### ${e?.name ?? id}${e?.perSide ? ' (per side)' : ''} (exerciseId: ${id})`);
    out.push(`- Equipment: ${e?.equipment ?? 'unknown'}. Planned ${planned} set${planned === 1 ? '' : 's'}${st ? `, rep range ${st.repMin}–${st.repMax}, increment ${e?.repsOnly ? '—' : `${fmtNum(st.increment)} ${unit}`}` : ''}.`);
    if (!done.length) { out.push('- Skipped this session.'); continue; }
    for (const x of done) out.push(`- Set ${x.n}: ${w(x.weight)} × ${x.reps}${x.rir === null ? '' : ` @RIR ${x.rir === 4 ? '4+' : x.rir}`}`);
    const r = s.results?.find((x) => x.exerciseId === id);
    if (r) out.push(`- App's decision: ${r.summary}. ${r.detail} Next target: ${w(r.nextWeight)} for ${st ? `${st.repMin}–${st.repMax}` : 'the same'} reps.`);
    if (st && st.targetWeight !== null && st.targetWeight !== r?.nextWeight) out.push(`- Target has since been changed to ${w(st.targetWeight)}.`);
  }
  return log + out.join('\n') + '\n';
}

/** Claude's raw per-Exercise Target, before it's checked against the Exercise. */
export interface RawSuggestion {
  exerciseId: string;
  weight: number;
  repMin: number;
  repMax: number;
  reason: string;
}

const sameTarget = (a: { weight: number | null; repMin: number; repMax: number }, b: { weight: number | null; repMin: number; repMax: number }) =>
  a.weight === b.weight && a.repMin === b.repMin && a.repMax === b.repMax;

/**
 * Turn Claude's Targets into suggestions the Lifter can answer: only Exercises performed in this Session, one each, weights
 * rounded to the Exercise's Increment (Reps-only Exercises keep their weight), reps whole and in a sensible order.
 * A suggestion matching the current Target and Rep Range is "agreed"; anything else waits for the Lifter.
 */
export async function checkSuggestions(sessionId: string, raw: RawSuggestion[]): Promise<CoachSuggestion[]> {
  return checkTargets(raw, new Set((await sessionSets(sessionId)).map((x) => x.exerciseId)));
}

/** The shared checks behind checkSuggestions, for any set of Exercises the suggestions may cover. */
async function checkTargets(raw: RawSuggestion[], allowed: Set<string>): Promise<CoachSuggestion[]> {
  const out: CoachSuggestion[] = [];
  for (const r of raw) {
    if (!allowed.has(r.exerciseId) || out.some((x) => x.exerciseId === r.exerciseId)) continue;
    const st = await db.exercises.get(r.exerciseId);
    const lib = await findExercise(r.exerciseId);
    if (!st || !lib || !Number.isFinite(r.weight) || !Number.isFinite(r.repMin) || !Number.isFinite(r.repMax)) continue;
    const was = { weight: st.targetWeight, repMin: st.repMin, repMax: st.repMax };
    const weight = lib.repsOnly ? (st.targetWeight ?? 0) : Math.max(0, roundTo(r.weight, st.increment));
    let [repMin, repMax] = [Math.round(r.repMin), Math.round(r.repMax)].sort((a, b) => a - b);
    repMin = Math.min(Math.max(repMin, 1), 100);
    repMax = Math.min(Math.max(repMax, repMin), 100);
    const next = { weight, repMin, repMax };
    out.push({ exerciseId: r.exerciseId, ...next, reason: r.reason.trim(), was, status: sameTarget(next, was) ? 'agreed' : 'pending' });
  }
  return out;
}

export async function saveSessionFeedback(sessionId: string, feedback: Omit<SessionFeedback, 'suggestions'>, raw: RawSuggestion[] = []): Promise<void> {
  const suggestions = await checkSuggestions(sessionId, raw);
  await db.sessions.update(sessionId, { feedback: { ...feedback, suggestions } });
}

/**
 * The Lifter's answer to one of Claude's suggested changes. Accepting sets the new Rep Range and Target weight, unless the
 * Exercise's Target or Rep Range has changed since the suggestion arrived (trained again, or edited by hand): then nothing
 * is applied and the suggestion is marked "stale".
 */
/** Set a suggested Target and Rep Range, unless the Exercise has changed since the suggestion was made. */
async function applyTarget(sug: CoachSuggestion): Promise<CoachSuggestion['status']> {
  const st = await db.exercises.get(sug.exerciseId);
  if (!st || !sameTarget({ weight: st.targetWeight, repMin: st.repMin, repMax: st.repMax }, sug.was)) return 'stale';
  if (sug.repMin !== st.repMin || sug.repMax !== st.repMax) {
    await updateExerciseSettings(sug.exerciseId, { repMin: sug.repMin, repMax: sug.repMax, increment: st.increment, restSec: st.restSec });
  }
  if (sug.weight !== st.targetWeight) await setTarget(sug.exerciseId, sug.weight);
  return 'accepted';
}

export async function answerSuggestion(sessionId: string, exerciseId: string, accept: boolean): Promise<CoachSuggestion['status']> {
  return db.transaction('rw', [db.sessions, db.exercises], async () => {
    const s = await db.sessions.get(sessionId);
    const list = s?.feedback?.suggestions;
    const i = list?.findIndex((x) => x.exerciseId === exerciseId) ?? -1;
    if (!s?.feedback || !list || i < 0) throw new Error('That suggestion no longer exists.');
    const sug = list[i];
    if (sug.status !== 'pending') return sug.status;
    const status = accept ? await applyTarget(sug) : 'kept';
    const suggestions = list.map((x, j) => (j === i ? { ...x, status } : x));
    await db.sessions.update(sessionId, { feedback: { ...s.feedback, suggestions } });
    return status;
  });
}

// ---------- backup ----------

export interface Backup {
  app: 'DailyRep';
  version: 1;
  exportedAt: string;
  settings: Settings[];
  exercises: ExerciseState[];
  templates: Template[];
  sessions: Session[];
  sets: LoggedSet[];
  /** Absent in backups made before Custom Exercises existed. */
  customExercises?: CustomExercise[];
  /** Absent in backups made before the bodyweight log existed. */
  bodyweights?: Bodyweight[];
  /** Absent in backups made before monthly reviews existed. */
  reviews?: Review[];
}

const allTables = () => [db.settings, db.exercises, db.templates, db.sessions, db.sets, db.customExercises, db.bodyweights, db.reviews];

export async function exportAll(): Promise<Backup> {
  return {
    app: 'DailyRep', version: 1, exportedAt: new Date().toISOString(),
    settings: await db.settings.toArray(), exercises: await db.exercises.toArray(), templates: await db.templates.toArray(),
    sessions: await db.sessions.toArray(), sets: await db.sets.toArray(), customExercises: await db.customExercises.toArray(), bodyweights: await db.bodyweights.toArray(), reviews: await db.reviews.toArray(),
  };
}

export async function importAll(text: string): Promise<void> {
  const b = JSON.parse(text) as Backup;
  if (b?.app !== 'DailyRep' || b.version !== 1) throw new Error("That isn't a DailyRep backup file.");
  await db.transaction('rw', allTables(), async () => {
    await Promise.all(allTables().map((t) => t.clear()));
    await db.settings.bulkPut(b.settings);
    await db.exercises.bulkPut(b.exercises);
    await db.templates.bulkPut(b.templates);
    await db.sessions.bulkPut(b.sessions);
    await db.sets.bulkPut(b.sets);
    await db.customExercises.bulkPut(b.customExercises ?? []);
    await db.bodyweights.bulkPut(b.bodyweights ?? []);
    await db.reviews.bulkPut(b.reviews ?? []);
  });
}

export async function eraseAll(): Promise<void> {
  await db.transaction('rw', allTables(), async () => {
    await Promise.all(allTables().map((t) => t.clear()));
  });
}

// ---------- workload (Progress: Workload and Consistency tabs) ----------

export interface WorkloadData {
  sessions: { id: string; startedAt: number }[];
  sets: { sessionId: string; exerciseId: string; weight: number; reps: number }[];
  weeklyGoal: number;
  groupTarget: [number, number];
  unit: Unit;
}

/** Every counting Session and its Sets, with the Lifter's weekly goals (or defaults from the Cycle). */
export async function workloadData(): Promise<WorkloadData> {
  const settings = await getSettings();
  const days = (await cycle()).filter((t) => t.slots.length).length;
  const sessions = (await db.sessions.filter(counts).toArray()).map((s) => ({ id: s.id, startedAt: s.startedAt }));
  const ids = new Set(sessions.map((s) => s.id));
  const sets = (await db.sets.toArray()).filter((x) => ids.has(x.sessionId)).map(({ sessionId, exerciseId, weight, reps }) => ({ sessionId, exerciseId, weight, reps }));
  return {
    sessions, sets, unit: settings.unit,
    weeklyGoal: settings.weeklyGoal ?? defaultWeeklyGoal(days),
    groupTarget: settings.groupTarget ?? defaultGroupTarget(days),
  };
}

// ---------- bodyweight and progression history (Progress: Strength tab, Exercise screen) ----------

export async function logBodyweight(weight: number, at = Date.now()): Promise<void> {
  if (!(weight > 0)) throw new Error('Enter your bodyweight.');
  await db.bodyweights.put({ id: uid(), at, weight });
}

/** Every weigh-in, oldest first. */
export async function bodyweights(): Promise<Bodyweight[]> {
  return db.bodyweights.orderBy('at').toArray();
}

/** One Double Progression decision for an Exercise, from a finished Session. */
export interface ProgressionEvent extends ExerciseResult { sessionId: string; date: number }

/** Every Exercise's progression decisions, oldest first, from Sessions that count. */
export async function progressionEvents(): Promise<Map<string, ProgressionEvent[]>> {
  const sessions = (await db.sessions.filter(counts).toArray()).sort((a, b) => a.startedAt - b.startedAt);
  const out = new Map<string, ProgressionEvent[]>();
  for (const s of sessions) for (const r of s.results ?? []) out.set(r.exerciseId, [...(out.get(r.exerciseId) ?? []), { ...r, sessionId: s.id, date: s.startedAt }]);
  return out;
}

// ---------- monthly reviews (Claude's progress review, offered on the Progress screen) ----------

export interface RawReviewChanges {
  targets: RawSuggestion[];
  additions: { templateId: string; exerciseId: string; sets: number; reason: string }[];
  swaps: { templateId: string; from: string; to: string; reason: string }[];
}

const GROUPS_ORDER = ['Legs', 'Chest', 'Shoulders', 'Back', 'Arms', 'Core'];
const MAX_REVIEW_CHANGES = 5;
const WEEK_MS = 7 * 86_400_000;

/** The numbers shown on a Review's headline card: Sessions against the Weekly Goal, records set, and volume against the period before. */
export async function reviewStats(p: Period): Promise<Review['stats']> {
  const w = await workloadData();
  const len = p.to - p.from;
  const ids = (from: number, to: number) => new Set(w.sessions.filter((s) => s.startedAt >= from && s.startedAt < to).map((s) => s.id));
  const inP = ids(p.from, p.to), before = ids(p.from - len, p.from);
  const vol = (set: Set<string>) => w.sets.filter((x) => set.has(x.sessionId)).reduce((a, x) => a + x.weight * x.reps, 0);
  let records = 0;
  for (const [id, h] of await allExerciseHistories()) {
    const recs = recordsSet(h, measureFor(libraryExercise(id)?.equipment ?? 'barbell'));
    h.forEach((pt, i) => { if (inP.has(pt.sessionId)) records += recs[i].length; });
  }
  const prev = vol(before);
  return {
    sessions: inP.size,
    goal: Math.round(w.weeklyGoal * (len / WEEK_MS)),
    records,
    volumeChangePct: prev > 0 ? Math.round(((vol(inP) - prev) / prev) * 100) : null,
  };
}

/** The training log, plus the period in numbers and everything Claude may name in a suggested change, with ids. */
export async function reviewPrompt(p: Period): Promise<string> {
  const log = await trainingReport(`Please review my training in ${p.label} and plan ${planFor(p)}.`);
  const stats = await reviewStats(p);
  const w = await workloadData();
  const inP = new Set(w.sessions.filter((s) => s.startedAt >= p.from && s.startedAt < p.to).map((s) => s.id));
  const groupSets: Record<string, number> = {};
  for (const x of w.sets) {
    if (!inP.has(x.sessionId)) continue;
    const g = libraryExercise(x.exerciseId)?.group ?? 'Other';
    groupSets[g] = (groupSets[g] ?? 0) + 1;
  }
  const weeks = (p.to - p.from) / WEEK_MS;
  const vs = stats.volumeChangePct === null ? 'no earlier data' : `${stats.volumeChangePct > 0 ? '+' : ''}${stats.volumeChangePct}%`;
  const perGroup = GROUPS_ORDER.map((g) => `${g} ${fmtNum(Math.round(((groupSets[g] ?? 0) / weeks) * 10) / 10)}`).join(', ');
  const out = [
    '', `## The period to review: ${p.label} (${day(p.from)} to ${day(p.to - 1)})`, '',
    `- Sessions: ${stats.sessions} (weekly goal ${w.weeklyGoal}, so about ${stats.goal} planned)`,
    `- Personal records set: ${stats.records}`,
    `- Volume vs the ${Math.round(weeks)} weeks before: ${vs}`,
    `- Working sets per muscle group per week (target ${w.groupTarget[0]}–${w.groupTarget[1]}): ${perGroup}`,
    '', '## Workouts (templateId and exerciseIds, for suggested program changes)', '',
  ];
  for (const t of await cycle()) {
    const slots = await Promise.all(t.slots.map(async (s) => `${s.exerciseId} (${(await findExercise(s.exerciseId))?.name ?? s.exerciseId}) ${s.sets} sets`));
    out.push(`- ${t.name} (templateId: ${t.id}): ${slots.join('; ') || 'empty'}`);
  }
  out.push('', '## Current settings per exercise (exerciseId: target, rep range, increment)', '');
  for (const st of await db.exercises.toArray()) {
    if (st.archived) continue;
    const e = await findExercise(st.id);
    const target = e?.repsOnly ? 'reps only' : st.targetWeight === null ? 'no target yet' : `${fmtNum(st.targetWeight)} ${w.unit}`;
    out.push(`- ${st.id} (${e?.name ?? st.id}): ${target}, ${st.repMin}–${st.repMax} reps, increment ${fmtNum(st.increment)} ${w.unit}`);
  }
  out.push('', '## Exercises that can be added or swapped in (exerciseId: name, group, equipment)', '');
  const customs = (await db.customExercises.toArray()).map(customExercise);
  for (const e of [...LIBRARY, ...customs]) out.push(`- ${e.id}: ${e.name}, ${e.group}, ${e.equipment}${e.repsOnly ? ', reps only' : ''}`);
  return log + out.join('\n') + '\n';
}

/** Keep only changes the app can carry out: real Exercises and Templates, nothing already true, at most five in all. */
export async function checkReviewChanges(raw: RawReviewChanges): Promise<ReviewChange[]> {
  const out: ReviewChange[] = [];
  const known = new Set((await db.exercises.toArray()).filter((e) => !e.archived).map((e) => e.id));
  for (const t of await checkTargets(raw.targets ?? [], known)) if (t.status === 'pending') out.push({ type: 'target', ...t });
  const templates = new Map((await db.templates.toArray()).map((t) => [t.id, t]));
  for (const a of raw.additions ?? []) {
    const t = templates.get(a.templateId);
    if (!t || !(await findExercise(a.exerciseId)) || t.slots.some((s) => s.exerciseId === a.exerciseId)) continue;
    if (out.some((c) => c.type === 'add' && c.templateId === a.templateId && c.exerciseId === a.exerciseId)) continue;
    out.push({ type: 'add', templateId: a.templateId, exerciseId: a.exerciseId, sets: Math.min(6, Math.max(1, Math.round(a.sets) || 3)), reason: a.reason.trim(), status: 'pending' });
  }
  for (const x of raw.swaps ?? []) {
    const t = templates.get(x.templateId);
    if (!t || x.from === x.to || !t.slots.some((s) => s.exerciseId === x.from) || t.slots.some((s) => s.exerciseId === x.to) || !(await findExercise(x.to))) continue;
    out.push({ type: 'swap', templateId: x.templateId, from: x.from, to: x.to, reason: x.reason.trim(), status: 'pending' });
  }
  return out.slice(0, MAX_REVIEW_CHANGES);
}

export async function saveReview(p: Period, r: { headline: string; text: string; model: string }, raw: RawReviewChanges): Promise<string> {
  const id = uid();
  await db.reviews.put({
    id, period: p.key, label: p.label, from: p.from, to: p.to, createdAt: Date.now(), model: r.model,
    headline: r.headline.trim(), text: r.text, stats: await reviewStats(p), changes: await checkReviewChanges(raw), seen: false,
  });
  return id;
}

/** Newest first. */
export async function listReviews(): Promise<Review[]> {
  return (await db.reviews.toArray()).sort((a, b) => b.createdAt - a.createdAt);
}

export async function markReviewSeen(id: string): Promise<void> {
  await db.reviews.update(id, { seen: true });
}

/** True when last month had Sessions that count and has no Review yet: time to write one. */
export async function monthNeedsReview(p: Period): Promise<boolean> {
  if (await db.reviews.where('period').equals(p.key).count()) return false;
  return (await db.sessions.where('startedAt').between(p.from, p.to).filter(counts).count()) > 0;
}

/**
 * The Lifter's answer to one suggested change. Accepting carries it out unless things have moved on since the Review:
 * a Target already changed, an Exercise already in the workout, or the Exercise to swap out already gone ("stale").
 */
export async function answerReviewChange(reviewId: string, index: number, accept: boolean): Promise<CoachSuggestion['status']> {
  return db.transaction('rw', [db.reviews, db.exercises, db.templates, db.settings, db.customExercises], async () => {
    const r = await db.reviews.get(reviewId);
    const c = r?.changes[index];
    if (!r || !c) throw new Error('That suggestion no longer exists.');
    if (c.status !== 'pending') return c.status;
    let status: CoachSuggestion['status'] = 'kept';
    if (accept) {
      if (c.type === 'target') status = await applyTarget(c);
      else {
        const t = await db.templates.get(c.templateId);
        if (c.type === 'add') {
          if (!t || t.slots.some((s) => s.exerciseId === c.exerciseId)) status = 'stale';
          else { await saveTemplate({ ...t, slots: [...t.slots, { exerciseId: c.exerciseId, sets: c.sets }] }); status = 'accepted'; }
        } else if (!t || !t.slots.some((s) => s.exerciseId === c.from) || t.slots.some((s) => s.exerciseId === c.to)) status = 'stale';
        else { await saveTemplate({ ...t, slots: t.slots.map((s) => (s.exerciseId === c.from ? { ...s, exerciseId: c.to } : s)) }); status = 'accepted'; }
      }
    }
    await db.reviews.update(reviewId, { changes: r.changes.map((x, j) => (j === index ? { ...x, status } : x)) as ReviewChange[] });
    return status;
  });
}
