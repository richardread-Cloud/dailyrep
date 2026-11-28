import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import type { Go } from '../App';
import { Markdown } from '../components/Markdown';
import { db, type ReviewChange } from '../data/db';
import { answerReviewChange, getSettings, markReviewSeen } from '../data/repo';
import { fmtWeight, type Unit } from '../domain/units';
import { libraryExercise } from '../lib/library';

const name = (id: string) => libraryExercise(id)?.name ?? 'Exercise';

/** Claude's review of a month (or the last 4 weeks): headline, notes, and the suggested changes offered one at a time. */
export function ReviewScreen({ id, go }: { id: string; go: Go }) {
  const data = useLiveQuery(async () => ({
    review: await db.reviews.get(id),
    templates: new Map((await db.templates.toArray()).map((t) => [t.id, t.name])),
    unit: (await getSettings()).unit,
  }), [id]);
  useEffect(() => { void markReviewSeen(id); }, [id]);
  if (!data) return null;
  const { review: r, templates, unit } = data;
  const back = () => go({ name: 'progress', tab: 'strength' });
  if (!r) return <main className="screen"><button className="back" style={{ alignSelf: 'start' }} onClick={back}>‹ Progress</button><p className="muted">This review no longer exists.</p></main>;
  const vol = r.stats.volumeChangePct;

  return (
    <main className="screen">
      <button className="back" style={{ alignSelf: 'start' }} onClick={back}>‹ Progress</button>
      <div className="stack" style={{ gap: 2 }}>
        <span className="eyebrow">{r.period.startsWith('recent-') ? 'Review' : 'Monthly review'} · from Claude</span>
        <h1 className="title">{r.label}</h1>
      </div>

      <section className="report">
        <b style={{ fontSize: 19, lineHeight: 1.3 }}>{r.headline}</b>
        <div className="report-tiles">
          <div className="tile"><span className="small report-muted">Sessions</span><span className="num tile-val">{r.stats.sessions}{r.stats.goal ? ` of ${r.stats.goal}` : ''}</span></div>
          <div className="tile"><span className="small report-muted">Records</span><span className="num tile-val">{r.stats.records}</span></div>
          <div className="tile"><span className="small report-muted">Volume</span><span className="num tile-val">{vol === null ? '—' : `${vol >= 0 ? '▲' : '▼'} ${Math.abs(vol)}%`}</span></div>
        </div>
        {vol !== null && <span className="small report-muted">Volume compared with the same length of time before.</span>}
      </section>

      <Markdown text={r.text} />

      {r.changes.length > 0 && <Changes reviewId={r.id} changes={r.changes} templates={templates} unit={unit} />}

      <p className="small muted">Written by Claude on {new Date(r.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })} from your training log. Changes only happen when you accept them.</p>
    </main>
  );
}

function Changes({ reviewId, changes, templates, unit }: { reviewId: string; changes: ReviewChange[]; templates: Map<string, string>; unit: Unit }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = changes.findIndex((c) => c.status === 'pending');
  const answered = changes.filter((c) => c.status !== 'pending').length;
  const tpl = (id: string) => templates.get(id) ?? 'a workout';
  const target = (t: { weight: number | null; repMin: number; repMax: number }, id: string) => {
    const lib = libraryExercise(id), reps = `${t.repMin}–${t.repMax} reps`;
    return lib?.repsOnly || t.weight === null ? reps : `${fmtWeight(t.weight, unit, lib?.equipment)} × ${reps}`;
  };
  const answer = async (accept: boolean) => {
    setSaving(true); setError(null);
    try { await answerReviewChange(reviewId, current, accept); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  };
  const title = (c: ReviewChange) => (c.type === 'target' ? name(c.exerciseId) : c.type === 'add' ? `Add to ${tpl(c.templateId)}` : `Swap in ${tpl(c.templateId)}`);
  const what = (c: ReviewChange) =>
    c.type === 'target' ? <>{target(c.was, c.exerciseId)} → <b>{target(c, c.exerciseId)}</b></>
      : c.type === 'add' ? <><b>{name(c.exerciseId)}</b>, {c.sets} set{c.sets === 1 ? '' : 's'}</>
        : <>{name(c.from)} → <b>{name(c.to)}</b></>;
  const done = (c: ReviewChange) =>
    c.type === 'target' ? `${name(c.exerciseId)}: ${target(c, c.exerciseId)}`
      : c.type === 'add' ? `${name(c.exerciseId)} added to ${tpl(c.templateId)}` : `${name(c.to)} replaces ${name(c.from)} in ${tpl(c.templateId)}`;

  const kept = (c: ReviewChange) =>
    c.type === 'target' ? `Kept ${name(c.exerciseId)} as it was.` : c.type === 'add' ? `Didn't add ${name(c.exerciseId)} to ${tpl(c.templateId)}.` : `Kept ${name(c.from)} in ${tpl(c.templateId)}.`;

  return (
    <section className="stack">
      <div className="spread">
        <h3 className="md-h" style={{ margin: 0 }}>Suggested changes</h3>
        {current >= 0 && <span className="small muted">Change {answered + 1} of {changes.length}</span>}
      </div>
      {current >= 0 && (
        <div className="notice info offer">
          <b>{title(changes[current])}</b>
          <span className="num" style={{ fontSize: 19 }}>{what(changes[current])}</span>
          {changes[current].reason && <span className="small">{changes[current].reason}</span>}
          <div className="row">
            <button className="btn-primary" disabled={saving} onClick={() => answer(true)}>Accept</button>
            <button className="btn" disabled={saving} onClick={() => answer(false)}>Keep current</button>
          </div>
          {error && <span className="small" role="alert">{error}</span>}
        </div>
      )}
      {changes.map((c, i) => c.status !== 'pending' && (
        <p key={i} className="small">
          {c.status === 'accepted' && <>✓ {done(c)}.</>}
          {c.status === 'kept' && <>{kept(c)}</>}
          {c.status === 'stale' && <>{title(c)}: things changed since this review, so it wasn't applied.</>}
        </p>
      ))}
      {current < 0 && <p className="small muted">All suggested changes answered.</p>}
    </section>
  );
}
