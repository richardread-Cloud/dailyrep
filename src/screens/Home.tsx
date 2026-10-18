import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import type { Go } from '../App';
import { Brand } from '../components/Brand';
import { activeSession, cycle, discardSession, exercisesWithoutTarget, getSettings, recoveryAdvice, startSession, type RecoveryAdvice } from '../data/repo';
import { readyDay, recoveryMessage } from '../domain/recovery';
import { quoteForDate } from '../lib/library';

/** The opening screen: today's quote, the next workout in the Cycle and a way in. */
export function Home({ go }: { go: Go }) {
  const data = useLiveQuery(async () => ({
    templates: await cycle(), settings: await getSettings(), active: await activeSession(), noTarget: (await exercisesWithoutTarget()).length,
  }), []);
  const [choosing, setChoosing] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [rest, setRest] = useState<{ templateId: string; name: string; advice: RecoveryAdvice } | null>(null);
  const quote = quoteForDate(new Date());

  if (!data) return null;
  const { templates, settings, active, noTarget } = data;
  const next = templates[settings.nextTemplate] ?? templates[0];
  const begin = async (templateId: string) => go({ name: 'session', id: await startSession(templateId) });
  // Warn first when the workout trains muscles that haven't had a day's rest.
  const start = async (templateId: string) => {
    const advice = await recoveryAdvice(templateId);
    if (advice) setRest({ templateId, name: templates.find((t) => t.id === templateId)?.name ?? '', advice });
    else await begin(templateId);
  };
  const now = Date.now();

  return (
    <main className="screen">
      <Brand big />
      <figure className="open-quote">
        <span className="open-mark" aria-hidden="true">&ldquo;</span>
        <blockquote className={`open-q${quote.q.length > 70 ? ' long' : ''}`}>{quote.q}</blockquote>
        <figcaption className="open-by">{quote.by}</figcaption>
      </figure>

      {active ? (
        <div className="stack">
          <div className="open-today"><span className="eyebrow">In progress</span><h2>{active.templateName}</h2></div>
          <button className="btn-primary" onClick={() => go({ name: 'session', id: active.id })}>Resume session</button>
          {confirmDiscard ? (
            <div className="notice warn">
              <span><b>Discard this session?</b> Sets you've logged in it will be deleted and nothing will progress.</span>
              <div className="row">
                <button className="btn danger" onClick={() => { discardSession(active.id); setConfirmDiscard(false); }}>Discard session</button>
                <button className="btn" onClick={() => setConfirmDiscard(false)}>Keep it</button>
              </div>
            </div>
          ) : <button className="link muted" onClick={() => setConfirmDiscard(true)}>Discard this session</button>}
        </div>
      ) : rest ? (
        <div className="stack">
          <div className="notice warn">
            <span>
              <b>Too soon for {rest.name}?</b> {recoveryMessage(rest.advice, now)} Muscles need a day's rest to recover and grow,
              so {readyDay(rest.advice.readyOn, now)} is a better day for it.
            </span>
            {rest.advice.instead && <span>{rest.advice.instead.name} is fine to do today.</span>}
            <div className="row">
              {rest.advice.instead && <button className="btn" onClick={() => begin(rest.advice.instead!.id)}>Do {rest.advice.instead.name}</button>}
              <button className="btn" onClick={() => begin(rest.templateId)}>Start anyway</button>
            </div>
          </div>
          <button className="link muted" onClick={() => setRest(null)}>Back</button>
        </div>
      ) : next ? (
        <div className="stack">
          <div className="spread" style={{ alignItems: 'end' }}>
            <div className="open-today"><span className="eyebrow">Today</span><h2>{next.name}</h2></div>
            <span className="num muted" style={{ fontSize: 20, fontWeight: 600 }}>
              {next.slots.length} exercises · {next.slots.reduce((a, s) => a + s.sets, 0)} sets
            </span>
          </div>
          <button className="btn-primary" disabled={!next.slots.length} onClick={() => start(next.id)}>Start session</button>
          {noTarget > 0 && (
            <button className="link" onClick={() => go({ name: 'program' })}>
              {noTarget} exercise{noTarget === 1 ? '' : 's'} in your program {noTarget === 1 ? 'has' : 'have'} no target weight. Set {noTarget === 1 ? 'it' : 'them'} ›
            </button>
          )}
          {templates.length > 1 && (choosing ? (
            <div className="list">
              {templates.map((t) => (
                <button key={t.id} className="list-row" disabled={!t.slots.length} onClick={() => start(t.id)}>
                  <span className="grow"><span className="name">{t.name}</span>
                    <span className="small muted" style={{ display: 'block' }}>{t.slots.length} exercises</span></span>
                  <span className="chev" aria-hidden="true">›</span>
                </button>
              ))}
            </div>
          ) : <button className="link muted" onClick={() => setChoosing(true)}>Do a different workout</button>)}
        </div>
      ) : (
        <div className="stack">
          <p className="muted">You don't have any workouts yet.</p>
          <button className="btn-primary" onClick={() => go({ name: 'program' })}>Build your program</button>
        </div>
      )}

      <nav className="open-nav" aria-label="Main">
        <button onClick={() => go({ name: 'program' })}>Program</button>
        <button onClick={() => go({ name: 'progress' })}>Progress</button>
        <button onClick={() => go({ name: 'history' })}>History</button>
        <button onClick={() => go({ name: 'settings' })}>Settings</button>
      </nav>
    </main>
  );
}
