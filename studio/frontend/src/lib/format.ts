export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lin = (db: number) => (db === -Infinity || db <= -100 ? 0 : Math.pow(10, db / 20));
export const todb = (v: number) => (v <= 1e-6 ? -Infinity : 20 * Math.log10(v));

export function fmtDb(db: number, digits = 1) {
  if (db === -Infinity || db <= -100 || db == null) return "−∞";
  const sign = db > 0 ? "+" : db < 0 ? "−" : "";
  return sign + Math.abs(db).toFixed(digits);
}

export function fmtTime(t: number, cs = false) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  const base = `${m}:${String(s).padStart(2, "0")}`;
  return cs ? `${base}.${String(Math.floor((t % 1) * 100)).padStart(2, "0")}` : base;
}

/** G = gauche, D = droite. */
export const fmtPan = (p: number) => (Math.abs(p) < 0.005 ? "C" : (p < 0 ? "G" : "D") + Math.round(Math.abs(p) * 100));

function hash(str: string) {
  let x = 2166136261;
  for (const c of str) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0;
  return x;
}

// Sleeve colors: a chosen set, so that no cover lands on a muddy hue.
const SLEEVE_HUES = [6, 24, 40, 152, 176, 200, 222, 258, 318, 344];

/** A record sleeve drawn from the names alone: a hue, and 15 bar heights (0..1),
 *  one per separated track, that make each song's own figure. */
export function sleeve(artist: string, title: string) {
  let x = hash(`${artist}\u0000${title}`) || 1;
  const next = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const hue = SLEEVE_HUES[(hash(artist || title) >>> 7) % SLEEVE_HUES.length];
  const bars = Array.from({ length: 15 }, (_, i) => {
    const arch = Math.sin(((i + 0.5) / 15) * Math.PI); // taller in the middle
    return Math.round((0.16 + 0.84 * (0.35 * arch + 0.65 * next())) * 100) / 100;
  });
  return { hue, bars };
}
