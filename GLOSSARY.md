# DailyRep

A strength-training log that plans each session, times rests between sets, and adjusts future targets so each Lifter's strength keeps increasing safely.

## Language

### People

**Lifter**:
A person with an account who owns their own Templates, Sessions and Custom Exercises, and chooses kg or lb; Lifters never see each other's data.
_Avoid_: User, athlete, member

### Planning

**Template**:
A planned workout (e.g. "Full Body A") made up of ordered Slots.
_Avoid_: Routine, plan, workout plan

**Cycle**:
A Lifter's ordered sequence of Templates (A → B → C → A…) from which the next Session's Template is suggested.
_Avoid_: Split, rotation, program

**Starter Program**:
A ready-made Cycle of Templates offered to a new Lifter, copied into their own Templates on acceptance. There are two: a 3-day full-body program and a 2-day bone strength program.
_Avoid_: Default program, preset

**Exercise**:
A specific movement (e.g. "Barbell Bench Press"); either a Built-in Exercise shared by all Lifters or a Custom Exercise private to one. Progression happens per Lifter per Exercise, wherever it is performed; a heavy and a light version of a movement are separate Exercises.
_Avoid_: Lift, movement

**Bodyweight Exercise**:
An Exercise performed with the Lifter's own body as the main load (e.g. Pull-up, Dip); its recorded weight is only the load added on top, so 0 means bodyweight alone.
_Avoid_: Calisthenics, free exercise

**Reps-only Exercise**:
A Bodyweight Exercise that never takes added weight (e.g. Push-up); topping its Rep Range prompts a harder variation instead of a weight increase.
_Avoid_: Unweighted, bodyweight-only

**Per-side Exercise**:
An Exercise done one side at a time (e.g. Bulgarian Split Squat); its reps count one side, and each side gets the same reps.
_Avoid_: Unilateral, single-arm, single-leg

**Demo**:
A short looping animated illustration of how to perform a Built-in Exercise, with a few coaching cues; Custom Exercises have none.
_Avoid_: Video, tutorial, how-to

**Slot**:
An Exercise's place within a Template, specifying only how many Working Sets of it to perform there.
_Avoid_: Template exercise, entry

**Target**:
The weight and rep goal a Lifter is prescribed for an Exercise the next time they perform it.
_Avoid_: Goal, prescription

**Rep Range**:
The lower and upper rep bounds (e.g. 8–12) a Lifter sets for an Exercise, within which its Working Sets are performed.
_Avoid_: Rep scheme

**Increment**:
The smallest weight step a Lifter sets for an Exercise, by which its weight is raised or lowered.
_Avoid_: Jump, step

**Rest Period**:
The default time a Lifter rests after a Working Set of an Exercise before starting the next Set.
_Avoid_: Break, rest time

### Progression

**Double Progression**:
The rule by which reps are added at a fixed weight until every Working Set reaches the top of the Rep Range, after which the weight rises by one Increment and reps return to the bottom of the range.
_Avoid_: Auto-progression, overload

**Baseline**:
The result of the first Session in which an Exercise is logged; it sets the reps to beat and never counts toward a Stall.
_Avoid_: First session, benchmark

**Stall**:
An Exercise that has failed to improve its weight or its average reps per Working Set across three consecutive Sessions in which it was performed.
_Avoid_: Plateau

**Deload**:
A reduction of an Exercise's Target weight by roughly 10% triggered by a Stall, restarting at the bottom of the Rep Range.
_Avoid_: Reset, back-off

**Drop**:
An in-Session reduction of one Increment for the remaining Working Sets after a Set falls below the Rep Range; it does not change the Target.
_Avoid_: Back-off set, strip set

**Estimated 1RM**:
The heaviest single rep an Exercise is predicted to allow, derived from a Working Set's weight and reps (Epley); used to chart progress. The current figure is the best from the last three Sessions, so one off day doesn't read as lost strength. Bodyweight Exercises are measured by most reps in a Set instead.
_Avoid_: Max, PR, e1RM

**Personal Record**:
An Exercise's all-time best: Estimated 1RM, heaviest Set, most reps in a Set, or most volume in a Session. A Session sets one only by beating every earlier Session of that Exercise, so a Baseline never does, and more reps at the same weight counts as a reps record, not a heavier Set.
_Avoid_: PB, best, max

**Review**:
Claude's written look back over a month (written automatically the first time Progress is opened after a month with training ends) or the last four weeks (on request), with up to five suggested changes: a new Target and Rep Range, an Exercise added to a Template, or a Swap within a Template. Each change is offered on its own and made only if the Lifter accepts it, and never if things have changed since the Review.
_Avoid_: Report, analysis, summary

**Bodyweight**:
A weigh-in the Lifter logs now and then (the one entered at onboarding is the first). The latest is used to show barbell lifts' Estimated 1RM as a multiple of bodyweight; older ones give the starting multiple.
_Avoid_: Weight (ambiguous with load), body mass

**Strength Level**:
Where a squat, bench press, deadlift or overhead press Estimated 1RM sits among five stages of training (Physically active, Beginner, Intermediate, Advanced, Elite) for the Lifter's sex, age group and Bodyweight. DailyRep's own bands: round multiples of bodyweight for a reference lifter, scaled by bodyweight^(2/3) and an age factor; not copied from any published table. Hidden unless the Lifter gives sex and age group.
_Avoid_: Rank, percentile, grade

**Needs Attention**:
An Exercise one Session away from a Deload (two Sessions without progress), Deloaded in the last four weeks, or a Reps-only Exercise that has stopped gaining reps; listed on the Strength tab with what happens next.
_Avoid_: Warning, alert

**Weekly Goal**:
How many Sessions a week the Lifter aims for, one per Template in the Cycle unless changed; a week that meets it extends the Streak.
_Avoid_: Frequency target, plan

**Streak**:
Weeks in a row, up to now, that met the Weekly Goal. The current week counts once it's met and never breaks the Streak while it's still under way.
_Avoid_: Chain, run

**Group Target**:
The range of Working Sets per muscle group per week the Lifter aims for (10–20 by default, 6–12 for a 2-day Cycle); each Exercise counts toward its main group only. Weeks run Monday to Sunday.
_Avoid_: Volume landmark, MEV/MRV

**Rep Max**:
The weight a Lifter is predicted to manage for a given number of reps (1, 3, 5, 8, 10 or 12), worked back from the current Estimated 1RM and rounded down to the Increment.
_Avoid_: Percentage chart, RM table

**Recovery Check**:
A warning shown when starting a Session whose Exercises' main muscles were trained the same day or the day before, naming a better day and, if one exists, another Template in the Cycle that's fine to do today; the Lifter can start anyway.
_Avoid_: Rest warning, overtraining check

**Coach Feedback**:
Claude's written review of a finished Session, requested automatically when the Session is finished if the Lifter has added an Anthropic API key, with a suggested Target weight and Rep Range for each Exercise next time. Each suggestion that differs from the app's Target is offered on its own and changes the Exercise only if the Lifter accepts it; one whose Exercise has changed since (trained again or edited) is not applied.
_Avoid_: AI review, analysis

### Logging

**Session**:
One visit to the gym in which a Template is performed, possibly with Slots swapped or skipped on the day.
_Avoid_: Workout, training

**Swap**:
Performing a different Exercise in place of a Slot's Exercise, either for one Session only (shown as a substitution) or permanently, which also changes the Template; the substitute progresses as normal and the original Exercise is untouched.
_Avoid_: Replacement

**Set**:
One continuous bout of an Exercise, recorded as weight × reps achieved, plus an optional RIR.
_Avoid_: Round

**Working Set**:
A Set performed at the Target weight; the only kind of Set that counts toward progression.
_Avoid_: Main set, top set

**Warm-up Set**:
A lighter Set before the Working Sets, suggested by the app as a ramp toward the Target weight; it never affects progression.
_Avoid_: Ramp set, feeder set

**RIR (Reps in Reserve)**:
How many more reps the Lifter believes they could have done at the end of a Set; 0 means failure.
_Avoid_: RPE, effort, difficulty
