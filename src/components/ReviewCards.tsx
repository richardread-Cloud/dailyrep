import { useState } from 'react';
import type { Go } from '../App';
import { getClaudeKey } from '../data/coachKey';
import type { Review } from '../data/db';
import { lastFourWeeks } from '../domain/review';
import { startReview, useReviewJob } from '../data/reviewJob';

const pending = (r: Review) => r.changes.filter((c) => c.status === 'pending').length;

/** The newest Review while it's unread or has changes waiting, or a note while Claude writes one. Top of the Strength tab. */
export function ReviewBanner({ reviews, go }: { reviews: Review[]; go: Go }) {
  const job = useReviewJob();
  const latest = reviews[0];
  if (job.running) {
    return (
      <section className="review-banner" aria-live="polite">
        <ReviewIcon />
        <span className="stack" style={{ gap: 2 }}>
          <b>Claude is writing your review of {job.running}…</b>
          <span className="small">This takes a minute or two. You can keep using the app.</span>
        </span>
      </section>
    );
  }
  if (!latest || (latest.seen && !pending(latest))) return null;
  const waiting = pending(latest);
  return (
    <section className="review-banner stacked">
      <div className="row" style={{ flexWrap: 'nowrap', gap: 10 }}>
        <ReviewIcon />
        <span className="stack" style={{ gap: 0 }}>
          <b style={{ fontSize: 18 }}>{latest.period.startsWith('recent-') ? 'Your review' : `Your ${latest.label} review`} is {latest.seen ? 'waiting for you' : 'ready'}</b>
          <span className="small">{latest.period.startsWith('recent-') ? `${latest.label} · ` : ''}Written by Claude on {new Date(latest.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
        </span>
      </div>
      <span>{latest.headline}</span>
      <div className="row">
        <button className="btn-dark" onClick={() => go({ name: 'review', id: latest.id })}>Read the review</button>
        {waiting > 0 && <span className="small">{waiting} suggested change{waiting === 1 ? '' : 's'}</span>}
      </div>
    </section>
  );
}

/** Every Review, newest first, and a way to ask for one now. Bottom of the Strength tab. */
export function ReviewList({ reviews, go }: { reviews: Review[]; go: Go }) {
  const job = useReviewJob();
  const [all, setAll] = useState(false);
  const hasKey = !!getClaudeKey();
  const shown = all ? reviews : reviews.slice(0, 3);
  return (
    <section className="stack">
      <h2 className="subtitle">Monthly reviews</h2>
      {reviews.length > 0 && (
        <div className="list">
          {shown.map((r) => {
            const answered = r.changes.filter((c) => c.status !== 'pending');
            const accepted = r.changes.filter((c) => c.status === 'accepted').length;
            return (
              <button key={r.id} className="list-row" onClick={() => go({ name: 'review', id: r.id })}>
                <span className="grow">
                  <span className="name">{r.label}</span>
                  <span className="small muted" style={{ display: 'block' }}>
                    {r.stats.sessions} sessions · {r.stats.records} records
                    {r.changes.length ? ` · ${answered.length < r.changes.length ? `${answered.length} of ${r.changes.length} changes answered` : `${accepted} of ${r.changes.length} changes accepted`}` : ''}
                  </span>
                </span>
                {!r.seen && <span className="tag-new">NEW</span>}
                <span className="chev" aria-hidden="true">›</span>
              </button>
            );
          })}
        </div>
      )}
      {reviews.length > 3 && <button className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${reviews.length}`}</button>}
      {job.error && (
        <div className="notice warn">
          <span>{job.error}</span>
        </div>
      )}
      {hasKey ? (
        <button className="btn" disabled={!!job.running} onClick={() => void startReview(lastFourWeeks(Date.now()))}>
          {job.running ? 'Claude is writing…' : job.error ? 'Try again: review the last 4 weeks' : 'Review the last 4 weeks now'}
        </button>
      ) : <button className="btn" onClick={() => go({ name: 'settings' })}>Add your Claude API key in Settings</button>}
      <p className="small muted">
        A review is written the first time you open Progress after a month ends, if you trained that month. You can also ask for one any time.
        Each uses your Claude API key, about 10–20 cents.
      </p>
    </section>
  );
}

function ReviewIcon() {
  return (
    <span className="review-icon" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24"><path d="M4 19V5M4 19h16M8 15l3-4 3 2 5-6" /></svg>
    </span>
  );
}
