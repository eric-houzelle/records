// Scales of the faders and meters, and the canvas drawing of meters and waveforms.

import { clamp } from "./format";

// Fader position (0 bottom, 1 top) -> dB, like a console: more travel around 0 dB.
const FADER: [number, number][] = [[0, -120], [0.04, -70], [0.12, -50], [0.24, -30], [0.36, -20], [0.5, -10], [0.6, -5], [0.72, 0], [0.86, 6], [1, 12]];

export function posToDb(p: number) {
  if (p <= 0.001) return -Infinity;
  for (let i = 0; i < FADER.length - 1; i++) {
    const [p0, d0] = FADER[i], [p1, d1] = FADER[i + 1];
    if (p <= p1) {
      const d = d0 + ((p - p0) / (p1 - p0)) * (d1 - d0);
      return d < -99 ? -Infinity : d;
    }
  }
  return 12;
}
export function dbToPos(db: number) {
  if (db === -Infinity || db <= -100) return 0;
  db = clamp(db, -120, 12);
  for (let i = 0; i < FADER.length - 1; i++) {
    const [p0, d0] = FADER[i], [p1, d1] = FADER[i + 1];
    if (db <= d1) return p0 + ((db - d0) / (d1 - d0)) * (p1 - p0);
  }
  return 1;
}
export const FADER_SCALE = [12, 6, 0, -5, -10, -20, -30, -50, -Infinity];
export const FADER_PAD = 22; // the cap's centre stops half a cap away from the ends

const METER_MIN = -60, METER_MAX = 6;
const meterNorm = (db: number) => clamp((db - METER_MIN) / (METER_MAX - METER_MIN), 0, 1);

export interface MeterState { db: number; hold: number; holdT: number }

export function drawMeter(cv: HTMLCanvasElement, m: MeterState) {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (!W || !H) return;
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, W, H);
  const seg = 2 * dpr, gap = 1 * dpr, n = Math.floor(H / (seg + gap));
  const lit = Math.round(meterNorm(m.db) * n);
  const hold = Math.round(meterNorm(m.hold) * n) - 1;
  for (let i = 0; i < n; i++) {
    const d = METER_MIN + ((i + 0.5) / n) * (METER_MAX - METER_MIN);
    const on = i < lit || i === hold;
    g.fillStyle = d > -0.5 ? (on ? "#ff4040" : "#3a1010") : d > -9 ? (on ? "#ffc23d" : "#3a2e10") : (on ? "#4ee05e" : "#0f2a13");
    g.globalAlpha = on ? 1 : 0.55;
    g.fillRect(0, H - (i + 1) * (seg + gap) + gap, W, seg);
  }
  g.globalAlpha = 1;
}

/** Symmetric waveform from peaks (0..1000). `curve` < 1 lifts quiet parts. */
export function drawWave(cv: HTMLCanvasElement, peaks: number[] | undefined, color: string, { alpha = 1, curve = 0.6 } = {}) {
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
  if (!W || !H || !peaks) return;
  cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  if (!g) return;
  g.clearRect(0, 0, W, H);
  g.globalAlpha = alpha;
  g.fillStyle = color;
  const mid = H / 2, n = peaks.length;
  for (let x = 0; x < W; x++) {
    const a = Math.floor((x / W) * n), b = Math.max(a + 1, Math.floor(((x + 1) / W) * n));
    let m = 0;
    for (let i = a; i < b && i < n; i++) if (peaks[i] > m) m = peaks[i];
    const v = Math.pow(m / 1000, curve) * (mid - 1);
    if (v > 0.3) g.fillRect(x, mid - v, 1, v * 2);
  }
  g.globalAlpha = 1;
}
