import { useState } from 'react';
import type { HistoryPoint } from '../data/repo';
import { fmtNum } from '../domain/units';

const W = 340, H = 180, PAD = { l: 36, r: 56, t: 16, b: 26 };
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function niceTicks(lo: number, hi: number, n = 4): number[] {
  if (hi === lo) { hi = lo + 1; lo = Math.max(0, lo - 1); }
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  // Run to the first tick at or above the highest value, so the line never rises past the top gridline.
  for (let v = Math.floor(lo / step) * step; ; v += step) {
    out.push(Math.round(v * 100) / 100);
    if (v >= hi - 1e-9) break;
  }
  return out;
}

/**
 * One measure per Session for one Exercise (Estimated 1RM, or reps for Bodyweight Exercises). One series, so the
 * section title names it and there is no legend. Sessions that set a new best are drawn as filled dots.
 */
export function ProgressChart({ points, values, best, suffix, what, setLabel }: {
  points: HistoryPoint[];
  values: number[];
  /** Per point: did this Session set a new best? */
  best: boolean[];
  /** After a value: "kg", "lb" or "reps". */
  suffix: string;
  /** What the series is, for screen readers: "Estimated 1-rep max". */
  what: string;
  setLabel: (s: { weight: number; reps: number }) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  if (points.length < 2) return null;
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const x = (i: number) => PAD.l + (i * (W - PAD.l - PAD.r)) / (points.length - 1);
  const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.t - PAD.b);
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = points.length - 1;
  const xLabels = points.length <= 6 ? points.map((_, i) => i) : [0, Math.round(last / 2), last];
  const records = best.filter(Boolean).length;

  const pick = (clientX: number, el: SVGSVGElement) => {
    const r = el.getBoundingClientRect(), sx = ((clientX - r.left) / r.width) * W;
    let near = 0;
    points.forEach((_, i) => { if (Math.abs(x(i) - sx) < Math.abs(x(near) - sx)) near = i; });
    setHover(near);
  };
  const h = hover === null ? null : points[hover];

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`${what} over ${points.length} sessions, from ${fmtNum(values[0])} to ${fmtNum(values[last])} ${suffix}${records ? `, with ${records} new best${records === 1 ? '' : 's'}` : ''}`}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget)} onPointerDown={(e) => pick(e.clientX, e.currentTarget)} onPointerLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="axis-label" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">{fmtNum(t)}</text>
          </g>
        ))}
        {xLabels.map((i) => (
          <text key={i} className="axis-label" x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'}>{day(points[i].date)}</text>
        ))}
        {h && <line className="cross" x1={x(hover!)} x2={x(hover!)} y1={PAD.t} y2={H - PAD.b} />}
        <path className="series" d={path} />
        {points.map((p, i) => (
          <circle key={p.sessionId} className={`pt${best[i] ? ' best' : ''}${i === hover ? ' on' : ''}`} cx={x(i)} cy={y(values[i])} r={best[i] || i === hover ? 5 : 4} />
        ))}
        <text className="end-label" x={x(last) + 9} y={y(values[last]) + 4}>{fmtNum(values[last])} {suffix}</text>
      </svg>
      {h && (
        <div className="tip" style={{ left: `${(x(hover!) / W) * 100}%` }}>
          <b>{day(h.date)}</b> · {fmtNum(values[hover!])} {suffix}{best[hover!] ? ' · new best' : ''}<br />
          {h.sets.map(setLabel).join(', ')}
        </div>
      )}
    </div>
  );
}
