import { useState } from 'react';
import type { Go } from '../App';
import { Brand } from '../components/Brand';
import { acceptStarterProgram, updateSettings } from '../data/repo';
import { STARTER_PROGRAMS } from '../domain/starterProgram';
import type { Unit } from '../domain/units';
import { libraryExercise } from '../lib/library';

/** First run: pick units, then take the Starter Program or build your own. */
export function Onboarding({ go, unit }: { go: Go; unit: Unit }) {
  const [busy, setBusy] = useState(false);
  const [bodyweight, setBodyweight] = useState('');
  const bw = Number(bodyweight);

  const starter = async (programId: string) => {
    setBusy(true);
    await acceptStarterProgram(programId, bw > 0 ? bw : undefined);
    go({ name: 'home' });
  };
  const own = async () => {
    setBusy(true);
    await updateSettings({ onboarded: true });
    go({ name: 'program' });
  };

  return (
    <main className="screen">
      <Brand big />
      <div className="stack">
        <h1 className="title">Let's set up your training</h1>
        <p className="muted">DailyRep plans each session, times your rests and adjusts your weights so you keep getting stronger, safely.</p>
      </div>

      <div className="stack">
        <span className="eyebrow">Weights in</span>
        <div className="seg" role="radiogroup" aria-label="Weight unit">
          {(['kg', 'lb'] as const).map((u) => (
            <button key={u} role="radio" aria-checked={unit === u} className={unit === u ? 'on' : ''} onClick={() => updateSettings({ unit: u })}>
              {u === 'kg' ? 'Kilograms (kg)' : 'Pounds (lb)'}
            </button>
          ))}
        </div>
      </div>

      {STARTER_PROGRAMS.map((p, i) => (
        <section key={p.id} className="card stack">
          <div>
            <span className="tag">{p.tag}</span>
            <h2 className="subtitle" style={{ marginTop: 6 }}>{p.name}</h2>
            <p className="small muted">{p.blurb}</p>
          </div>
          {p.templates.map((t) => (
            <div key={t.name}>
              <b>{t.name}</b>
              <p className="small muted">{t.slots.map((s) => `${libraryExercise(s.exerciseId)?.name} ×${s.sets}`).join(' · ')}</p>
            </div>
          ))}
          {p.startingWeights ? (
            <>
              <label className="field">
                <span>Your bodyweight ({unit}), optional</span>
                <input type="number" inputMode="decimal" min={0} step="any" value={bodyweight} placeholder={unit}
                  onChange={(e) => setBodyweight(e.target.value)} />
              </label>
              <p className="small muted">
                {bw > 0
                  ? "We'll set light starting weights from your bodyweight so you can learn each lift. You can change any of them later."
                  : "Enter it and we'll suggest light starting weights. Otherwise you'll enter one for each exercise the first time you do it."}
              </p>
            </>
          ) : (
            <p className="small muted">You'll enter a starting weight for each exercise the first time you do it.</p>
          )}
          <button className={i === 0 ? 'btn-primary' : 'btn'} disabled={busy} onClick={() => starter(p.id)}>Use this program</button>
        </section>
      ))}

      <button className="btn" disabled={busy} onClick={own}>Build my own program instead</button>
    </main>
  );
}
