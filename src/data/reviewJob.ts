import { useSyncExternalStore } from 'react';
import { lastMonth, type Period } from '../domain/review';
import { getClaudeKey } from './coachKey';
import { monthNeedsReview } from './repo';

// Tracks the one Review Claude may be writing, so the Progress screen can show it in progress or failed.
// The request itself lives in coach.ts, loaded only when a Review is written.

export interface ReviewJob {
  /** Label of the period being reviewed, while Claude is writing. */
  running: string | null;
  error: string | null;
  /** Period that failed this time the app was open, so it isn't retried automatically on every visit. */
  failed: string | null;
}

let state: ReviewJob = { running: null, error: null, failed: null };
const subs = new Set<() => void>();
const set = (patch: Partial<ReviewJob>) => { state = { ...state, ...patch }; subs.forEach((f) => f()); };

export const useReviewJob = () =>
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state);

/** Write a Review of a period, unless one is already being written. */
export async function startReview(p: Period): Promise<void> {
  if (state.running) return;
  set({ running: p.label, error: null });
  try {
    const { generateReview } = await import('./coach');
    await generateReview(p);
    set({ running: null, failed: null });
  } catch (e) {
    const msg = e instanceof Error && !/dynamically imported module|Importing a module script/i.test(e.message) ? e.message : "Couldn't load the coach. Check your signal and try again.";
    set({ running: null, error: msg, failed: p.key });
  }
}

/** Once a month has ended, its Review is written the first time Progress is opened (with a key, and if that month had training). */
export async function maybeWriteLastMonth(now = Date.now()): Promise<void> {
  const p = lastMonth(now);
  if (!getClaudeKey() || state.running || state.failed === p.key) return;
  if (await monthNeedsReview(p)) await startReview(p);
}
