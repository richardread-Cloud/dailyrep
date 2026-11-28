import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  acceptStarterProgram, activeSession, addToTemplate, archiveExercise, createCustomExercise, cycle, deleteSet, ensureExercises, exerciseHistory,
  exercisesWithoutTarget, exportAll, finishSession, getSettings, importAll, lastSessionSets, logSet, removeEmptySessions, resolveUnplanned, saveTemplate,
  answerReviewChange, answerSuggestion, checkReviewChanges, monthNeedsReview, recoveryAdvice, reviewPrompt, saveReview, saveSessionFeedback, sessionReviewPrompt, sessionSets, setTarget, shortSessions, startSession, swapSlot, trainingReport, unplannedExercises, unusedExercises, updateCustomExercise,
  updateExerciseSettings, updateSet,
} from './repo';
import { libraryExercise, registerCustomExercises } from '../lib/library';

/** Start a Session that began half an hour ago, so it's long enough to count when finished. */
async function start(templateId: string): Promise<string> {
  const id = await startSession(templateId);
  await db.sessions.update(id, { startedAt: Date.now() - 30 * 60_000 });
  return id;
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  registerCustomExercises([]);
});

describe('a full session', () => {
  it('starts from the Cycle, logs sets, progresses and moves to the next Template', async () => {
    await acceptStarterProgram();
    const templates = await cycle();
    expect(templates.map((t) => t.name)).toEqual(['Full Body A', 'Full Body B', 'Full Body C']);
    expect((await db.exercises.get('back-squat'))?.targetWeight).toBeNull();
    expect((await db.exercises.get('dip'))).toBeUndefined();

    await setTarget('back-squat', 80);
    const sid = await start(templates[0].id);
    expect((await activeSession())?.id).toBe(sid);
    for (const reps of [8, 8, 8]) await logSet(sid, 'back-squat', 80, reps, 2);

    const results = await finishSession(sid);
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ exerciseId: 'back-squat', kind: 'up', nextWeight: 82.5 });
    expect((await db.exercises.get('back-squat'))?.targetWeight).toBe(82.5);
    expect((await getSettings()).nextTemplate).toBe(1);
    expect(await activeSession()).toBeUndefined();
  });

  it('can start from the 2-day bone strength program, with its jumps and landings as reps-only exercises', async () => {
    await acceptStarterProgram('bone-strength');
    const templates = await cycle();
    expect(templates.map((t) => t.name)).toEqual(['Bone Strength A', 'Bone Strength B']);
    expect(templates.map((t) => t.slots[0].exerciseId)).toEqual(['jump-and-land', 'drop-landing']);
    for (const id of ['jump-and-land', 'drop-landing']) expect(libraryExercise(id)?.repsOnly, id).toBe(true);
    expect(await exercisesWithoutTarget()).not.toContain('jump-and-land');
  });

  it('sets the bone strength program’s starting weights from bodyweight, never below the empty bar', async () => {
    await acceptStarterProgram('bone-strength', 59);
    const target = async (id: string) => (await db.exercises.get(id))?.targetWeight;
    expect(await target('back-squat')).toBe(20); // 0.3 × 59 = 17.7, but the bar weighs 20
    expect(await target('deadlift')).toBe(25);
    expect(await target('overhead-press')).toBe(10);
    expect(await target('db-bench-press')).toBe(4);
    expect(await target('seated-cable-row')).toBe(17.5);
    expect(await target('lat-pulldown')).toBe(17.5);
    expect(await target('reverse-lunge')).toBe(0);
    expect(await exercisesWithoutTarget()).toEqual([]);
  });

  it('keeps a starting weight the Lifter already set, and ignores bodyweight for programs without suggestions', async () => {
    await ensureExercises(['deadlift']);
    await setTarget('deadlift', 60);
    await acceptStarterProgram('bone-strength', 59);
    expect((await db.exercises.get('deadlift'))?.targetWeight).toBe(60);

    await acceptStarterProgram('full-body', 59);
    expect((await db.exercises.get('bench-press'))?.targetWeight).toBeNull();
  });

  it('shows last session’s sets for an exercise, excluding the current session', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('bench-press', 60);
    const first = await start(a.id);
    await logSet(first, 'bench-press', 60, 8, null);
    await logSet(first, 'bench-press', 60, 7, 1);
    await finishSession(first);
    const second = await start(a.id);
    await logSet(second, 'bench-press', 60, 9, null);
    const last = await lastSessionSets('bench-press', second);
    expect(last.map((x) => x.reps)).toEqual([8, 7]);
    expect((await exerciseHistory('bench-press')).map((h) => h.topWeight)).toEqual([60]);
  });

  it('a swapped exercise progresses on its own and leaves the original alone', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    await swapSlot(sid, 1, 'db-bench-press');
    await setTarget('db-bench-press', 24);
    for (const reps of [12, 12, 12]) await logSet(sid, 'db-bench-press', 24, reps, null);
    await finishSession(sid);
    expect((await db.exercises.get('db-bench-press'))?.targetWeight).toBe(26);
    expect((await db.exercises.get('bench-press'))?.targetWeight).toBeNull();
  });
});

describe('custom exercises', () => {
  it('starts from equipment defaults, can be trained and progresses like any other', async () => {
    await acceptStarterProgram();
    const id = await createCustomExercise({ name: '  Hack Squat ', group: 'Legs', equipment: 'machine' });
    expect(libraryExercise(id)).toMatchObject({ name: 'Hack Squat', custom: true, equipment: 'machine' });
    expect(await db.exercises.get(id)).toMatchObject({ repMin: 10, repMax: 15, increment: 5, targetWeight: null });

    const [a] = await cycle();
    await saveTemplate({ ...a, slots: [{ exerciseId: id, sets: 2 }] });
    await setTarget(id, 100);
    // Read from the database, not the in-memory registry, so finishing works even before the app has registered it.
    registerCustomExercises([]);
    const sid = await start(a.id);
    for (const reps of [15, 15]) await logSet(sid, id, 100, reps, null);
    expect((await finishSession(sid))[0]).toMatchObject({ exerciseId: id, kind: 'up', nextWeight: 105 });
  });

  it('a reps-only bodyweight exercise never adds weight', async () => {
    const id = await createCustomExercise({ name: 'Bear Crawl', group: 'Core', equipment: 'bodyweight', repsOnly: true });
    expect(libraryExercise(id)).toMatchObject({ repsOnly: true, inc: null });
    expect(await db.exercises.get(id)).toMatchObject({ increment: 0, targetWeight: 0 });
  });

  it('renaming keeps its settings, and it survives a backup', async () => {
    const id = await createCustomExercise({ name: 'Hack Sqat', group: 'Legs', equipment: 'machine' });
    await setTarget(id, 90);
    await updateCustomExercise(id, { name: 'Hack Squat', group: 'Legs' });
    expect(libraryExercise(id)?.name).toBe('Hack Squat');
    const backup = JSON.stringify(await exportAll());
    await db.delete(); await db.open();
    await importAll(backup);
    expect(await db.customExercises.get(id)).toMatchObject({ name: 'Hack Squat' });
    expect((await db.exercises.get(id))?.targetWeight).toBe(90);
  });

  it('rejects a blank name', async () => {
    await expect(createCustomExercise({ name: '  ', group: 'Arms', equipment: 'cable' })).rejects.toThrow('name');
  });
});

describe('empty sessions', () => {
  it('finishing with no sets deletes the session and keeps the Cycle where it was', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    expect(await finishSession(sid)).toEqual([]);
    expect(await db.sessions.get(sid)).toBeUndefined();
    expect((await getSettings()).nextTemplate).toBe(0);
  });

  it('deleting the last set of a finished session deletes the session', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    const s1 = await logSet(sid, 'bench-press', 60, 8, null);
    const s2 = await logSet(sid, 'bench-press', 60, 8, null);
    await finishSession(sid);
    await deleteSet(s1.id);
    expect(await db.sessions.get(sid)).toBeDefined();
    await deleteSet(s2.id);
    expect(await db.sessions.get(sid)).toBeUndefined();
  });

  it('clears out empty finished sessions but leaves the one in progress', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await db.sessions.put({ id: 'old', templateId: a.id, templateName: a.name, startedAt: 1, finishedAt: 2, plan: [], ui: {} as never });
    const live = await start(a.id);
    await removeEmptySessions();
    expect(await db.sessions.get('old')).toBeUndefined();
    expect(await db.sessions.get(live)).toBeDefined();
  });
});

describe('sessions under a minute', () => {
  it("can't be finished, so they never touch progression or the Cycle", async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await startSession(a.id);
    for (const reps of [8, 8, 8]) await logSet(sid, 'back-squat', 80, reps, null);
    await expect(finishSession(sid)).rejects.toThrow('under a minute');
    expect((await db.exercises.get('back-squat'))?.targetWeight).toBe(80);
    expect((await getSettings()).nextTemplate).toBe(0);
  });

  it("old ones don't count in the export, or as an earlier session for a Baseline", async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('bench-press', 60);
    // A session finished within seconds, from before they were refused.
    await db.sessions.put({ id: 'quick', templateId: a.id, templateName: a.name, startedAt: 1000, finishedAt: 5000, plan: [], ui: {} as never });
    await db.sets.put({ id: 'q1', sessionId: 'quick', exerciseId: 'bench-press', n: 1, weight: 60, reps: 8, rir: null, loggedAt: 2000 });
    expect((await shortSessions()).map((s) => s.id)).toEqual(['quick']);

    const sid = await start(a.id);
    for (const reps of [6, 6, 5]) await logSet(sid, 'bench-press', 60, reps, null);
    expect((await finishSession(sid))[0]).toMatchObject({ kind: 'baseline', summary: 'Baseline' });
    expect(await trainingReport()).toContain('1 finished session,');
  });
});

describe('Baseline', () => {
  it('only the first session of an Exercise is a Baseline', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('bench-press', 60);
    const one = await start(a.id);
    for (const reps of [6, 6, 5]) await logSet(one, 'bench-press', 60, reps, null);
    expect((await finishSession(one))[0].kind).toBe('baseline');
    const two = await start(a.id);
    for (const reps of [7, 6, 6]) await logSet(two, 'bench-press', 60, reps, null);
    expect((await finishSession(two))[0].kind).toBe('prog');
  });
});

describe('program and log mismatches', () => {
  it('a one-off Swap leaves the program alone and is labelled a substitution in the export', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    await swapSlot(sid, 1, 'db-bench-press');
    expect((await db.templates.get(a.id))?.slots[1].exerciseId).toBe('bench-press');
    await setTarget('db-bench-press', 24);
    await logSet(sid, 'db-bench-press', 24, 10, null);
    await finishSession(sid);
    expect(await trainingReport()).toContain('Dumbbell Bench Press (substitution for Bench Press)');
  });

  it('a permanent Swap changes the program too', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    await swapSlot(sid, 1, 'db-bench-press', true);
    expect((await db.templates.get(a.id))?.slots[1]).toEqual({ exerciseId: 'db-bench-press', sets: 3 });
    expect((await db.sessions.get(sid))?.plan[1]).toEqual({ exerciseId: 'db-bench-press', sets: 3 });
  });

  it('finds sets logged outside the plan and settles them one-off or permanently', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    await logSet(sid, 'back-squat', 80, 8, null);
    const moved = await logSet(sid, 'bench-press', 60, 8, null);
    await finishSession(sid);
    await updateSet(moved.id, { exerciseId: 'db-bench-press' });   // corrected in History

    const [u] = await unplannedExercises(sid);
    expect(u.exerciseId).toBe('db-bench-press');
    expect(u.unlogged).toContain('bench-press');

    await resolveUnplanned(sid, 'db-bench-press', 'bench-press', false);
    expect((await db.sessions.get(sid))?.plan[1]).toEqual({ exerciseId: 'db-bench-press', sets: 3, swappedFrom: 'bench-press' });
    expect((await db.templates.get(a.id))?.slots[1].exerciseId).toBe('bench-press');
    expect(await unplannedExercises(sid)).toEqual([]);
  });

  it('a permanent fix replaces the Exercise in the program', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    const x = await logSet(sid, 'bench-press', 60, 8, null);
    await finishSession(sid);
    await updateSet(x.id, { exerciseId: 'db-bench-press' });
    await resolveUnplanned(sid, 'db-bench-press', 'bench-press', true);
    expect((await db.templates.get(a.id))?.slots[1].exerciseId).toBe('db-bench-press');
  });

  it('flags trained Exercises that are in no workout, until archived or added back', async () => {
    await acceptStarterProgram();
    const [a, b] = await cycle();
    await ensureExercises(['hip-thrust', 'leg-extension']);
    await setTarget('hip-thrust', 100);   // has a target: flagged; leg-extension was only looked at: not flagged
    expect((await unusedExercises()).map((e) => e.id)).toEqual(['hip-thrust']);
    await archiveExercise('hip-thrust');
    expect(await unusedExercises()).toEqual([]);
    await addToTemplate(b.id, 'hip-thrust');
    expect((await db.exercises.get('hip-thrust'))?.archived).toBe(false);
    expect((await db.templates.get(b.id))?.slots.at(-1)).toEqual({ exerciseId: 'hip-thrust', sets: 3 });
    expect(a).toBeDefined();
  });

  it('lists programmed Exercises with no target weight', async () => {
    await acceptStarterProgram();
    expect(await exercisesWithoutTarget()).toContain('back-squat');
    await setTarget('back-squat', 80);
    expect(await exercisesWithoutTarget()).not.toContain('back-squat');
  });
});

describe('correcting logged sets', () => {
  it('fixes weight, reps and RIR without touching the Target', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    const s1 = await logSet(sid, 'back-squat', 80, 8, null);
    await finishSession(sid);
    const target = (await db.exercises.get('back-squat'))?.targetWeight;
    await updateSet(s1.id, { weight: 85, reps: 6, rir: 1 });
    expect(await db.sets.get(s1.id)).toMatchObject({ weight: 85, reps: 6, rir: 1 });
    expect((await db.exercises.get('back-squat'))?.targetWeight).toBe(target);
    await expect(updateSet(s1.id, { reps: 2.5 })).rejects.toThrow('whole number');
  });

  it('moves a set to another exercise and renumbers both', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    const s1 = await logSet(sid, 'bench-press', 60, 8, null);
    const s2 = await logSet(sid, 'bench-press', 60, 8, null);
    const s3 = await logSet(sid, 'bench-press', 60, 7, null);
    await finishSession(sid);
    await updateSet(s2.id, { exerciseId: 'dip' });
    expect(await db.exercises.get('dip')).toBeDefined();
    expect((await sessionSets(sid, 'bench-press')).map((x) => [x.id, x.n])).toEqual([[s1.id, 1], [s3.id, 2]]);
    expect((await sessionSets(sid, 'dip')).map((x) => [x.id, x.n])).toEqual([[s2.id, 1]]);
    await deleteSet(s1.id);
    expect((await sessionSets(sid, 'bench-press')).map((x) => [x.id, x.n])).toEqual([[s3.id, 1]]);
  });
});

describe('training report', () => {
  it('lists current targets, the program and every finished session’s sets', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    await logSet(sid, 'back-squat', 80, 8, 2);
    await logSet(sid, 'back-squat', 80, 7, null);
    await finishSession(sid);
    await start(a.id);   // unfinished: left out

    const text = await trainingReport();
    expect(text).toContain('1 finished session,');
    expect(text).toMatch(/\| Back Squat \| Legs \| 80 kg \| \d+–\d+ \| 2\.5 kg \| 0 \|/);
    expect(text).toContain('80 kg × 7 → Baseline');
    expect(text).toContain('- **Full Body A**: Back Squat');
    expect(text).toContain('80 kg × 8 @RIR 2, 80 kg × 7');
    expect(text.match(/### /g)).toHaveLength(1);
  });
});

describe('exercise settings and backup', () => {
  it('changing the rep range keeps the target and resets the stall count', async () => {
    await acceptStarterProgram();
    await setTarget('back-squat', 80);
    await db.exercises.update('back-squat', { best: 7.5, stallCount: 2 });
    await updateExerciseSettings('back-squat', { repMin: 3, repMax: 5, increment: 2.5, restSec: 180 });
    expect(await db.exercises.get('back-squat')).toMatchObject({ targetWeight: 80, best: 5, stallCount: 0, repMin: 3, repMax: 5 });
  });

  it('round-trips everything through a backup', async () => {
    await acceptStarterProgram();
    await setTarget('deadlift', 120);
    const backup = JSON.stringify(await exportAll());
    await db.delete(); await db.open();
    await importAll(backup);
    expect((await db.exercises.get('deadlift'))?.targetWeight).toBe(120);
    expect(await db.templates.count()).toBe(3);
    await expect(importAll('{"hello":1}')).rejects.toThrow("isn't a DailyRep backup");
  });
});

describe('recovery advice', () => {
  it('warns when a workout repeats a muscle trained today, suggests one that doesn’t, and clears after a day off', async () => {
    await acceptStarterProgram();
    const [a, b, c] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    await logSet(sid, 'back-squat', 80, 8, 2);
    await finishSession(sid);

    expect(await recoveryAdvice(b.id)).toBeNull();
    const advice = await recoveryAdvice(c.id);
    expect(advice).toMatchObject({ muscles: ['quads'], lastName: 'Full Body A', instead: { id: b.id, name: 'Full Body B' } });
    expect(await recoveryAdvice(c.id, Date.now() + 2 * 86_400_000)).toBeNull();
  });
});

describe('coach review', () => {
  it('sends the whole log plus the finished session in detail with the app’s next targets, and keeps the reply', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    for (const [reps, rir] of [[8, 2], [8, 1], [7, 0]]) await logSet(sid, 'back-squat', 80, reps, rir);
    await finishSession(sid);

    const prompt = await sessionReviewPrompt(sid);
    expect(prompt).toContain('# My DailyRep training log');
    expect(prompt).toContain('Please review it and set my targets for next time.');
    expect(prompt).not.toContain('Please analyse my progress per exercise');
    const detail = prompt.slice(prompt.indexOf('## The session to review'));
    expect(detail).toContain('### Back Squat');
    expect(detail).toContain('- Set 3: 80 kg × 7 @RIR 0');
    expect(detail).toMatch(/App's decision: .*Next target: 80 kg/);

    await saveSessionFeedback(sid, { text: '## How it went\nSolid.', model: 'claude-opus-5-5', at: 1 });
    expect((await db.sessions.get(sid))?.feedback?.text).toContain('Solid.');
  });

  it('refuses a session that is still running', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    const sid = await start(a.id);
    await expect(sessionReviewPrompt(sid)).rejects.toThrow('finished');
  });
});

describe('coach suggestions', () => {
  async function reviewed() {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    for (const reps of [8, 8, 7]) await logSet(sid, 'back-squat', 80, reps, 1);
    await finishSession(sid);
    const st = (await db.exercises.get('back-squat'))!;
    return { sid, st };
  }
  const suggestions = async (sid: string) => (await db.sessions.get(sid))!.feedback!.suggestions!;

  it('keeps one per performed Exercise, rounds to the Increment and orders the reps', async () => {
    const { sid, st } = await reviewed();
    await saveSessionFeedback(sid, { text: 'ok', model: 'm', at: 1 }, [
      { exerciseId: 'back-squat', weight: 81.3, repMin: 10, repMax: 6, reason: 'Go up.' },
      { exerciseId: 'back-squat', weight: 100, repMin: 1, repMax: 2, reason: 'Duplicate.' },
      { exerciseId: 'bench-press', weight: 60, repMin: 8, repMax: 12, reason: 'Not performed.' },
    ]);
    expect(await suggestions(sid)).toEqual([{
      exerciseId: 'back-squat', weight: 82.5, repMin: 6, repMax: 10, reason: 'Go up.',
      was: { weight: st.targetWeight, repMin: st.repMin, repMax: st.repMax }, status: 'pending',
    }]);
  });

  it('marks a suggestion matching the current Target as agreed', async () => {
    const { sid, st } = await reviewed();
    await saveSessionFeedback(sid, { text: 'ok', model: 'm', at: 1 }, [
      { exerciseId: 'back-squat', weight: st.targetWeight!, repMin: st.repMin, repMax: st.repMax, reason: 'Agree.' },
    ]);
    expect((await suggestions(sid))[0].status).toBe('agreed');
  });

  it('accepting applies the weight and Rep Range; keeping changes nothing', async () => {
    const { sid, st } = await reviewed();
    await saveSessionFeedback(sid, { text: 'ok', model: 'm', at: 1 }, [{ exerciseId: 'back-squat', weight: 75, repMin: 5, repMax: 8, reason: 'Heavier, fewer.' }]);
    expect(await answerSuggestion(sid, 'back-squat', false)).toBe('kept');
    expect(await db.exercises.get('back-squat')).toMatchObject({ targetWeight: st.targetWeight, repMin: st.repMin, repMax: st.repMax });

    await saveSessionFeedback(sid, { text: 'ok', model: 'm', at: 1 }, [{ exerciseId: 'back-squat', weight: 75, repMin: 5, repMax: 8, reason: 'Heavier, fewer.' }]);
    expect(await answerSuggestion(sid, 'back-squat', true)).toBe('accepted');
    expect(await db.exercises.get('back-squat')).toMatchObject({ targetWeight: 75, repMin: 5, repMax: 8 });
    expect((await suggestions(sid))[0].status).toBe('accepted');
    expect(await answerSuggestion(sid, 'back-squat', true)).toBe('accepted');
  });

  it("doesn't apply a suggestion once the Exercise has changed since", async () => {
    const { sid } = await reviewed();
    await saveSessionFeedback(sid, { text: 'ok', model: 'm', at: 1 }, [{ exerciseId: 'back-squat', weight: 85, repMin: 8, repMax: 12, reason: 'Up.' }]);
    await setTarget('back-squat', 70);
    expect(await answerSuggestion(sid, 'back-squat', true)).toBe('stale');
    expect((await db.exercises.get('back-squat'))?.targetWeight).toBe(70);
  });
});

describe('monthly reviews', () => {
  async function trained() {
    await acceptStarterProgram();
    const [a, b] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    for (const reps of [8, 8, 8]) await logSet(sid, 'back-squat', 80, reps, 2);
    await finishSession(sid);
    return { a, b, sid };
  }
  const period = () => ({ key: '2026-11', label: 'November 2026', from: Date.now() - 30 * 86_400_000, to: Date.now() + 60_000 });

  it('keeps only changes the app can make', async () => {
    const { a, b } = await trained();
    const inA = a.slots[0].exerciseId;
    const changes = await checkReviewChanges({
      targets: [{ exerciseId: 'back-squat', weight: 77.6, repMin: 5, repMax: 8, reason: 'Heavier, fewer.' }, { exerciseId: 'not-real', weight: 10, repMin: 5, repMax: 8, reason: '' }],
      additions: [{ templateId: b.id, exerciseId: 'face-pull', sets: 9, reason: 'Shoulders.' }, { templateId: a.id, exerciseId: inA, sets: 3, reason: 'Already there.' }, { templateId: 'nope', exerciseId: 'face-pull', sets: 3, reason: '' }],
      swaps: [{ templateId: a.id, from: inA, to: 'goblet-squat', reason: 'Easier to load.' }, { templateId: a.id, from: 'face-pull', to: 'goblet-squat', reason: 'Not in A.' }],
    });
    expect(changes.map((c) => c.type)).toEqual(['target', 'add', 'swap']);
    expect(changes[0]).toMatchObject({ weight: 77.5, repMin: 5, repMax: 8 });
    expect(changes[1]).toMatchObject({ exerciseId: 'face-pull', sets: 6 });
  });

  it('applies accepted program changes, and marks them stale once overtaken', async () => {
    const { a, b } = await trained();
    const inA = a.slots[0].exerciseId;
    const id = await saveReview(period(), { headline: 'Good month.', text: '## What went well', model: 'm' }, {
      targets: [], additions: [{ templateId: b.id, exerciseId: 'face-pull', sets: 3, reason: '' }], swaps: [{ templateId: a.id, from: inA, to: 'goblet-squat', reason: '' }],
    });
    const r = (await db.reviews.get(id))!;
    expect(r.stats.sessions).toBe(1);
    expect(await answerReviewChange(id, 0, true)).toBe('accepted');
    expect((await db.templates.get(b.id))!.slots.at(-1)).toEqual({ exerciseId: 'face-pull', sets: 3 });
    await saveTemplate({ ...(await db.templates.get(a.id))!, slots: (await db.templates.get(a.id))!.slots.filter((s) => s.exerciseId !== inA) });
    expect(await answerReviewChange(id, 1, true)).toBe('stale');
    expect((await db.reviews.get(id))!.changes.map((c) => c.status)).toEqual(['accepted', 'stale']);
  });

  it('a month with sessions and no review needs one; once written it does not', async () => {
    await trained();
    expect(await monthNeedsReview(period())).toBe(true);
    await saveReview(period(), { headline: 'x', text: 'y', model: 'm' }, { targets: [], additions: [], swaps: [] });
    expect(await monthNeedsReview(period())).toBe(false);
    expect(await monthNeedsReview({ ...period(), key: '2020-01', from: 0, to: 1 })).toBe(false);
  });
});

describe('review prompt', () => {
  it('gives Claude the period, the workouts and the exercises it may name, with ids', async () => {
    await acceptStarterProgram();
    const [a] = await cycle();
    await setTarget('back-squat', 80);
    const sid = await start(a.id);
    for (const reps of [8, 8, 8]) await logSet(sid, 'back-squat', 80, reps, 2);
    await finishSession(sid);
    const text = await reviewPrompt({ key: '2026-11', label: 'November 2026', from: Date.now() - 30 * 86_400_000, to: Date.now() + 60_000 });
    expect(text).toContain('Please review my training in November 2026 and plan');
    expect(text).toContain('- Sessions: 1 (weekly goal 3');
    expect(text).toContain(`Full Body A (templateId: ${a.id}): back-squat (Back Squat) `);
    expect(text).toContain('- back-squat (Back Squat): 82.5 kg, 5–8 reps');
    expect(text).toContain('- face-pull: Face Pull, Shoulders, cable');
  });
});
