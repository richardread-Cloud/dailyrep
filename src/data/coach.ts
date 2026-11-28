import Anthropic from '@anthropic-ai/sdk';
import { getClaudeKey } from './coachKey';
import type { Period } from '../domain/review';
import { reviewPrompt, saveReview, saveSessionFeedback, sessionReviewPrompt, type RawReviewChanges, type RawSuggestion } from './repo';

// The Coach: after a Session is finished, its log is sent to Claude for a review with next-session weight and rep targets.
// DailyRep has no server yet, so the Lifter's own Anthropic API key is kept on this phone (coachKey.ts)
// and the request goes straight from the browser to the API. Loaded on demand, so the SDK isn't in the main bundle.

export const COACH_MODEL = 'claude-opus-5-5';

const SYSTEM = `You are an experienced strength coach reviewing a session your client just finished in their training app, DailyRep.
They read your review on their phone right after training, so be specific, warm and direct, and keep it short enough to read in a minute or two.

The app runs double progression on its own and has already set a next target for each exercise; the log says what it decided.
Judge that decision against the sets, the RIR (reps in reserve) and the history. Agree when it's right; when you'd change it, say exactly what to and why.
Weights must be ones the client can load: use their unit and keep to multiples of each exercise's increment.

First write the review in Markdown using exactly these sections:

## How it went
Two or three sentences on the session as a whole: effort, consistency across sets, anything notable compared with earlier sessions.

## Watch out for
Only if something needs attention (big drop-off between sets, very low RIR, a stall, a skipped exercise, a long or short session). One or two bullets. Leave this section out if nothing does.

## Focus for next time
One sentence.

Don't repeat the log back, don't add a greeting or sign-off, and don't give medical advice beyond suggesting they check with a professional if something sounds like pain rather than effort.

Then call suggest_next_targets once, with one entry for every exercise performed in the session (not skipped ones), using the exerciseId from the log.
The app shows each entry that differs from its current target to the client as a change they can accept, with your reason beside it, so don't list the targets in the review text.
- weight: the working weight for next session in the client's unit (the added load for bodyweight exercises; for bodyweight-only exercises repeat the current target).
- repMin / repMax: the rep range to aim for on every set. Change the range only when there's a real reason, such as reps far outside it or a goal the history shows.
- reason: one short sentence the client sees, e.g. "All three sets hit 12 with 2 in reserve, so add a step." When you agree with the app, say so briefly.`;

/** Claude hands back its per-Exercise Targets through this tool, so the app can offer them as changes to accept. */
const TARGETS_TOOL = {
  name: 'suggest_next_targets',
  description: 'Record the next-session target weight and rep range for each exercise performed in the session being reviewed.',
  strict: true,
  eager_input_streaming: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['targets'],
    properties: {
      targets: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['exerciseId', 'weight', 'repMin', 'repMax', 'reason'],
          properties: {
            exerciseId: { type: 'string', description: 'The exerciseId shown in the log for this exercise.' },
            weight: { type: 'number', description: "Next session's working weight in the client's unit." },
            repMin: { type: 'integer', description: 'Bottom of the rep range to aim for.' },
            repMax: { type: 'integer', description: 'Top of the rep range to aim for.' },
            reason: { type: 'string', description: 'One short sentence explaining this target.' },
          },
        },
      },
    },
  },
};

/** With eager input streaming the API doesn't validate the tool input, so anything malformed is dropped here. */
function parseTargets(input: unknown): RawSuggestion[] {
  const list = (input as { targets?: unknown })?.targets;
  if (!Array.isArray(list)) return [];
  return list.flatMap((t: Record<string, unknown>) =>
    typeof t?.exerciseId === 'string' && typeof t.weight === 'number' && typeof t.repMin === 'number' && typeof t.repMax === 'number'
      ? [{ exerciseId: t.exerciseId, weight: t.weight, repMin: t.repMin, repMax: t.repMax, reason: typeof t.reason === 'string' ? t.reason : '' }]
      : []);
}

/** The API's own explanation, e.g. "invalid x-api-key" or "Your credit balance is too low…". */
function apiMessage(e: InstanceType<typeof Anthropic.APIError>): string {
  const body = e.error as { error?: { message?: unknown } } | undefined;
  const m = body?.error?.message;
  return typeof m === 'string' && m ? m : e.message;
}

const friendly = (e: unknown): string => {
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Check your signal and try again.";
  if (e instanceof Anthropic.AuthenticationError) {
    return `Anthropic says this API key isn't valid (${apiMessage(e)}). In Settings, remove the key and paste the full key again. If you no longer have it, create a new one at console.anthropic.com.`;
  }
  if (e instanceof Anthropic.PermissionDeniedError) return `Anthropic accepted the key but refused the request: ${apiMessage(e)}`;
  if (e instanceof Anthropic.RateLimitError) return `Claude is busy or your API account has hit a limit: ${apiMessage(e)}`;
  if (e instanceof Anthropic.APIError) {
    const m = apiMessage(e);
    if (/credit balance/i.test(m)) return 'Your Anthropic account has no API credit. Add some under Billing at console.anthropic.com, then try again.';
    return `Claude returned an error (${e.status ?? 'unknown'}): ${m}`;
  }
  return e instanceof Error ? e.message : String(e);
};

const client = (apiKey: string) => new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });

/**
 * Check a key with a free request (listing models), so a bad key shows up in Settings rather than after a workout.
 * Resolves to null when the key works, or the reason it doesn't.
 */
export async function testClaudeKey(apiKey: string): Promise<string | null> {
  try {
    await client(apiKey).models.retrieve(COACH_MODEL);
    return null;
  } catch (e) {
    return friendly(e);
  }
}

/** The refusal-fallback beta may not be enabled for every account; then the request is retried without it. */
const fallbackUnavailable = (e: unknown) =>
  (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.PermissionDeniedError) && /fallback|beta/i.test(apiMessage(e));

// One request per Session at a time, even if the Summary screen is left and reopened while it's running.
const inflight = new Map<string, Promise<string>>();
const listeners = new Map<string, Set<(text: string) => void>>();

/**
 * Ask Claude to review a finished Session. `onText` receives the reply so far as it streams in.
 * The finished reply is saved on the Session, so it's only ever requested once per Session unless it fails.
 */
export function reviewSession(sessionId: string, onText: (text: string) => void): Promise<string> {
  const subs = listeners.get(sessionId) ?? new Set();
  subs.add(onText);
  listeners.set(sessionId, subs);
  const running = inflight.get(sessionId);
  if (running) return running;

  const job = (async () => {
    const apiKey = getClaudeKey();
    if (!apiKey) throw new Error('Add your Claude API key in Settings to get coaching feedback.');
    const api = client(apiKey);
    try {
      const prompt = await sessionReviewPrompt(sessionId);
      const send = (withFallback: boolean) => {
        const stream = api.beta.messages.stream({
          model: COACH_MODEL,
          max_tokens: 16000,
          ...(withFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
          output_config: { effort: 'medium' },
          system: SYSTEM,
          tools: [TARGETS_TOOL],
          tool_choice: { type: 'auto' },
          messages: [{ role: 'user', content: prompt }],
        });
        stream.on('text', (_delta, snapshot) => listeners.get(sessionId)?.forEach((f) => f(snapshot)));
        return stream.finalMessage();
      };
      const msg = await send(true).catch((e: unknown) => { if (fallbackUnavailable(e)) return send(false); throw e; });
      if (msg.stop_reason === 'refusal') throw new Error("Claude couldn't review this session. Try again later.");
      const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
      if (!text) throw new Error('Claude sent back an empty review. Try again.');
      // A reply cut off at max_tokens may carry a half-written tool call, so its targets aren't trusted.
      const call = msg.stop_reason === 'max_tokens' ? undefined : msg.content.find((b) => b.type === 'tool_use' && b.name === TARGETS_TOOL.name);
      const targets = call && call.type === 'tool_use' ? parseTargets(call.input) : [];
      await saveSessionFeedback(sessionId, { text, model: msg.model, at: Date.now() }, targets);
      return text;
    } catch (e) {
      throw new Error(friendly(e));
    }
  })().finally(() => { inflight.delete(sessionId); listeners.delete(sessionId); });
  inflight.set(sessionId, job);
  return job;
}

/** Stop sending stream updates to a screen that has closed; the request itself carries on and saves its result. */
export function stopListening(sessionId: string, onText: (text: string) => void): void {
  listeners.get(sessionId)?.delete(onText);
}

// ---------- monthly review ----------

const REVIEW_SYSTEM = `You are an experienced strength coach writing your client's monthly progress review in their training app, DailyRep.
They read it on their phone, so be specific, warm and direct, and keep it to a two-minute read. Use their numbers; never invent any.

The log covers all their training; the review is about the period named at the end, judged against what came before it.
The app already runs double progression on every exercise and adjusts weights after each session, so don't restate routine weight steps.
Look for the patterns a session-by-session view misses: trends in estimated 1RM, stalls and deloads, muscle groups under or over their weekly target, consistency against their weekly goal, and whether the program still fits.

First write the review in Markdown using exactly these sections:

## What went well
Two or three bullets, each naming an exercise or habit with the numbers behind it.

## Watch out for
One to three bullets on what needs attention. Leave the section out if nothing does.

## Plan for <the period named in the request>
Two or three sentences on the focus ahead. The specific changes go in the tool call, not here.

Don't add a greeting, sign-off or title, and don't give medical advice beyond suggesting they check with a professional if something sounds like pain rather than effort.

Then call record_review once:
- headline: one sentence summing up the period with its most telling numbers, e.g. "A strong month: 11 sessions, 7 records, and your squat is up 8%."
- targets: weight and rep-range changes for exercises that need more than the app's routine progression (a stalled lift reset to a new range, a lift that is ready for a bigger jump). Use exerciseIds from the log, the client's unit, and multiples of each exercise's increment.
- additions: exercises to add to a workout, by templateId and exerciseId from the lists given, with a number of sets. Only to fix a real gap, such as a muscle group well under target.
- swaps: an exercise to replace in a workout, by templateId, from (an exerciseId in that workout) and to (an exerciseId from the list), when it has stalled for a long time or doesn't suit them.
- Each change has a reason: one short sentence the client sees beside it.
Suggest at most four changes in all, only ones you're confident in. Empty lists are fine when the program is working.`;

const REVIEW_TOOL = {
  name: 'record_review',
  description: 'Record the review headline and the specific changes to offer the client, each of which they accept or decline.',
  strict: true,
  eager_input_streaming: true,
  input_schema: {
    type: 'object' as const,
    additionalProperties: false,
    required: ['headline', 'targets', 'additions', 'swaps'],
    properties: {
      headline: { type: 'string', description: 'One sentence summing up the period.' },
      targets: TARGETS_TOOL.input_schema.properties.targets,
      additions: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['templateId', 'exerciseId', 'sets', 'reason'],
          properties: {
            templateId: { type: 'string' }, exerciseId: { type: 'string' },
            sets: { type: 'integer', description: 'Working sets, usually 2 to 4.' }, reason: { type: 'string' },
          },
        },
      },
      swaps: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['templateId', 'from', 'to', 'reason'],
          properties: { templateId: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, reason: { type: 'string' } },
        },
      },
    },
  },
};

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** Eager input streaming skips the API's validation, so anything malformed is dropped here. */
function parseReview(input: unknown): { headline: string } & RawReviewChanges {
  const o = (input ?? {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
  return {
    headline: str(o.headline),
    targets: parseTargets({ targets: o.targets }),
    additions: list(o.additions).flatMap((a) => (str(a?.templateId) && str(a.exerciseId)
      ? [{ templateId: str(a.templateId), exerciseId: str(a.exerciseId), sets: typeof a.sets === 'number' ? a.sets : 3, reason: str(a.reason) }] : [])),
    swaps: list(o.swaps).flatMap((x) => (str(x?.templateId) && str(x.from) && str(x.to)
      ? [{ templateId: str(x.templateId), from: str(x.from), to: str(x.to), reason: str(x.reason) }] : [])),
  };
}

/** Ask Claude to review a period of training; the Review is saved with its suggested changes. Resolves to its id. */
export async function generateReview(p: Period): Promise<string> {
  const apiKey = getClaudeKey();
  if (!apiKey) throw new Error('Add your Claude API key in Settings to get a monthly review.');
  const api = client(apiKey);
  try {
    const prompt = await reviewPrompt(p);
    const send = (withFallback: boolean) => api.beta.messages.stream({
      model: COACH_MODEL,
      max_tokens: 16000,
      ...(withFallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      output_config: { effort: 'medium' },
      system: REVIEW_SYSTEM,
      tools: [REVIEW_TOOL],
      tool_choice: { type: 'auto' },
      messages: [{ role: 'user', content: prompt }],
    }).finalMessage();
    const msg = await send(true).catch((e: unknown) => { if (fallbackUnavailable(e)) return send(false); throw e; });
    if (msg.stop_reason === 'refusal') throw new Error("Claude couldn't write this review. Try again later.");
    const text = msg.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
    if (!text) throw new Error('Claude sent back an empty review. Try again.');
    // A reply cut off at max_tokens may carry a half-written tool call, so its changes aren't trusted.
    const call = msg.stop_reason === 'max_tokens' ? undefined : msg.content.find((b) => b.type === 'tool_use' && b.name === REVIEW_TOOL.name);
    const parsed = parseReview(call && call.type === 'tool_use' ? call.input : {});
    const headline = parsed.headline || text.split('\n').find((l) => l.trim() && !l.startsWith('#'))?.replace(/^[-*]\s*/, '') || `Your review of ${p.label}`;
    return await saveReview(p, { headline, text, model: msg.model }, parsed);
  } catch (e) {
    throw new Error(friendly(e));
  }
}
