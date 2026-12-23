// Streaming multitrack player on Web Audio.
//
// Every channel is fetched from the API in chunks of `chunkS` seconds
// (standalone 24-bit FLAC), decoded, and scheduled sample-accurately with
// AudioBufferSourceNodes: memory stays small whatever the length and the
// number of channels, and loops are gapless.
//
//   channel source -> fader -> pan -> meter -> group bus -> stems bus ┐
//   original source --------------------------------------> orig bus ┴-> master -> out
//
// One Engine per opened track: open() builds its AudioContext, close() releases it.

import type { Track } from "./types";
import { authFetch } from "./api";

const LOOKAHEAD = 4; // seconds scheduled in advance
const PREFETCH = 30; // seconds of song fetched in advance
const MAX_FETCH = 8; // parallel chunk downloads

interface Segment { i: number; songStart: number; songEnd: number; ctxStart: number }
interface ChannelNodes { input: GainNode; fader?: GainNode; pan?: StereoPannerNode; meter?: AnalyserNode }
export interface Loop { on: boolean; a: number; b: number }
export type Levels = Record<string, number>;

export interface Snapshot { open: boolean; playing: boolean; buffering: boolean; loop: Loop; ab: "mix" | "original" }

export class Engine extends EventTarget {
  readonly sr: number;
  readonly chunkS: number;
  readonly track: Track;
  readonly duration: number;
  readonly keys: string[];
  playing = false;
  buffering = false;
  loop: Loop = { on: false, a: 0, b: 0 };
  ab: "mix" | "original" = "mix";
  /** Immutable view of the transport state, replaced on every change (for useSyncExternalStore). */
  snapshot: Snapshot;

  private ctx: AudioContext | null = null;
  private pausedAt = 0;
  private nChunks: number;
  private master!: GainNode;
  private stemsBus!: GainNode;
  private origBus!: GainNode;
  private masterMeters: AnalyserNode[] = [];
  private nodes: Record<string, ChannelNodes> = {};
  private groupNodes: Record<string, { gain: GainNode; meter: AnalyserNode }> = {};
  private scratch = new Float32Array(2048);
  private cache = new Map<string, AudioBuffer | Promise<AudioBuffer>>();
  private sources: AudioBufferSourceNode[] = [];
  private segments: Segment[] = [];
  private scheduled = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private inflight = 0;
  private waiting: (() => void)[] = [];
  private gen = 0; // bumps on every stop, so that stale callbacks do nothing

  constructor(track: Track, { sr, chunkS }: { sr: number; chunkS: number }) {
    super();
    this.track = track;
    this.sr = sr;
    this.chunkS = chunkS;
    this.duration = track.summary.frames / sr;
    this.nChunks = Math.ceil(track.summary.frames / (sr * chunkS));
    this.keys = [...track.channels.map((c) => c.key), "original"];
    this.snapshot = this.snap();
  }

  /** Build the audio graph. Call from an effect; close() undoes it. */
  open() {
    if (this.ctx) return;
    const ctx = new AudioContext({ sampleRate: this.sr, latencyHint: "playback" });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.stemsBus = ctx.createGain();
    this.origBus = ctx.createGain();
    this.stemsBus.gain.value = this.ab === "mix" ? 1 : 0;
    this.origBus.gain.value = this.ab === "original" ? 1 : 0;
    this.stemsBus.connect(this.master);
    this.origBus.connect(this.master);
    this.master.connect(ctx.destination);
    const split = ctx.createChannelSplitter(2);
    this.master.connect(split);
    this.masterMeters = [0, 1].map((i) => {
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      split.connect(a, i);
      return a;
    });
    this.groupNodes = {};
    this.nodes = {};
    for (const ch of this.track.channels) {
      if (!this.groupNodes[ch.group]) {
        const gain = ctx.createGain();
        const meter = ctx.createAnalyser();
        meter.fftSize = 2048;
        gain.connect(meter);
        gain.connect(this.stemsBus);
        this.groupNodes[ch.group] = { gain, meter };
      }
      const input = ctx.createGain();
      const fader = ctx.createGain();
      const pan = ctx.createStereoPanner();
      const meter = ctx.createAnalyser();
      meter.fftSize = 2048;
      input.connect(fader).connect(pan).connect(meter);
      pan.connect(this.groupNodes[ch.group].gain);
      this.nodes[ch.key] = { input, fader, pan, meter };
    }
    const origIn = ctx.createGain();
    origIn.connect(this.origBus);
    this.nodes.original = { input: origIn };
    this.prefetch(this.pausedAt);
    this.emit();
  }

  close() {
    if (!this.ctx) return;
    this.stop(false);
    this.cache.clear();
    this.waiting = [];
    const ctx = this.ctx;
    this.ctx = null;
    void ctx.close().catch(() => {});
    this.emit();
  }

  // ------------------------------------------------------------ parameters

  private ramp(param: AudioParam, v: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(v, t, 0.008);
  }
  setChannel(key: string, gain: number, pan: number) {
    const n = this.nodes[key];
    if (!n?.fader || !n.pan) return;
    this.ramp(n.fader.gain, gain);
    this.ramp(n.pan.pan, pan);
  }
  setGroup(key: string, gain: number) {
    if (!this.ctx) return;
    const g = this.groupNodes[key];
    if (g) this.ramp(g.gain.gain, gain);
  }
  setMaster(gain: number) { if (this.ctx) this.ramp(this.master.gain, gain); }
  setAB(mode: "mix" | "original") {
    this.ab = mode;
    if (this.ctx) {
      this.ramp(this.stemsBus.gain, mode === "mix" ? 1 : 0);
      this.ramp(this.origBus.gain, mode === "original" ? 1 : 0);
    }
    this.emit();
  }

  // ------------------------------------------------------------ meters

  private peak(analyser: AnalyserNode) {
    const buf = this.scratch;
    analyser.getFloatTimeDomainData(buf);
    let m = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = Math.abs(buf[i]);
      if (v > m) m = v;
    }
    return m;
  }
  /** Peak level (linear) of every channel, bus and master side, since the last frame. */
  levels(): Levels {
    const out: Levels = {};
    if (!this.playing || !this.ctx) return out;
    for (const k of this.keys) {
      const m = this.nodes[k].meter;
      if (m) out[k] = this.peak(m);
    }
    for (const [k, g] of Object.entries(this.groupNodes)) out["group:" + k] = this.peak(g.meter);
    out["master:L"] = this.peak(this.masterMeters[0]);
    out["master:R"] = this.peak(this.masterMeters[1]);
    return out;
  }

  // ------------------------------------------------------------ chunks

  private url(key: string, n: number) {
    return `/api/tracks/${encodeURIComponent(this.track.id)}/audio/${encodeURIComponent(key)}/${n}`;
  }

  private fetchChunk(key: string, n: number): Promise<AudioBuffer> {
    const id = `${key}:${n}`;
    const hit = this.cache.get(id);
    if (hit) return Promise.resolve(hit);
    const p: Promise<AudioBuffer> = new Promise((resolve, reject) => {
      const go = () => {
        this.inflight++;
        authFetch(this.url(key, n))
          .then((r) => { if (!r.ok) throw new Error(`${r.status} ${key}:${n}`); return r.arrayBuffer(); })
          .then((b) => { if (!this.ctx) throw new Error("fermé"); return this.ctx.decodeAudioData(b); })
          .then((buf) => {
            if (this.cache.get(id) === p) this.cache.set(id, buf);
            resolve(buf);
          })
          .catch((e) => { if (this.cache.get(id) === p) this.cache.delete(id); reject(e); })
          .finally(() => { this.inflight--; this.waiting.shift()?.(); });
      };
      if (this.inflight < MAX_FETCH) go(); else this.waiting.push(go);
    });
    p.catch(() => {});
    this.cache.set(id, p);
    return p;
  }

  private ready(n: number) { return this.keys.every((k) => this.cache.get(`${k}:${n}`) instanceof AudioBuffer); }

  private chunksFor(a: number, b: number) {
    const out: number[] = [];
    for (let n = Math.max(0, Math.floor(a / this.chunkS)); n < this.nChunks && n * this.chunkS < b; n++) out.push(n);
    return out;
  }

  /** Song ranges that will play in the next `span` seconds from `pos`. */
  private upcoming(pos: number, span: number): [number, number][] {
    const L = this.loop;
    if (!L.on || pos >= L.b) return [[pos, Math.min(this.duration, pos + span)]];
    const out: [number, number][] = [];
    let left = span, from = pos;
    while (left > 0 && out.length < 50) {
      const to = Math.min(L.b, from + left);
      out.push([from, to]);
      left -= to - from;
      from = L.a;
      if (L.b - L.a < 0.05) break;
    }
    return out;
  }

  private prefetch(pos: number) {
    if (!this.ctx) return;
    const want = new Set<number>();
    for (const [a, b] of this.upcoming(pos, PREFETCH)) for (const n of this.chunksFor(a, b)) want.add(n);
    const keep = Math.floor(Math.max(0, pos - 1) / this.chunkS);
    for (const n of [...want].sort((x, y) => x - y)) for (const k of this.keys) void this.fetchChunk(k, n);
    for (const id of [...this.cache.keys()]) {
      const n = Number(id.split(":").pop());
      if (!want.has(n) && n !== keep && this.cache.get(id) instanceof AudioBuffer) this.cache.delete(id);
    }
  }

  // ------------------------------------------------------------ transport

  private q(t: number) { return Math.round(t * this.sr) / this.sr; }

  position() {
    if (!this.playing || !this.ctx) return this.pausedAt;
    const now = this.ctx.currentTime - (this.ctx.outputLatency || 0);
    let seg = this.segments[0];
    for (const s of this.segments) if (s.ctxStart <= now) seg = s;
    if (!seg) return this.pausedAt;
    return Math.min(seg.songEnd, Math.max(seg.songStart, seg.songStart + (now - seg.ctxStart)));
  }

  async play(from = this.pausedAt) {
    const ctx = this.ctx;
    if (!ctx) return;
    await ctx.resume();
    this.stop(false);
    const gen = ++this.gen;
    const t = this.q(Math.max(0, Math.min(from, this.duration - 0.01)));
    this.pausedAt = t;
    this.prefetch(t);
    const first = this.chunksFor(t, t + 1.5);
    if (!first.every((n) => this.ready(n))) {
      this.setBuffering(true);
      try {
        await Promise.all(first.flatMap((n) => this.keys.map((k) => this.fetchChunk(k, n))));
      } catch (e) {
        this.setBuffering(false);
        this.dispatchEvent(new CustomEvent("error", { detail: e }));
        return;
      }
      if (gen !== this.gen) return;
      this.setBuffering(false);
    }
    if (ctx !== this.ctx) return;
    const ctxStart = this.q(ctx.currentTime + 0.06);
    const end = this.loop.on && t < this.loop.b ? this.loop.b : this.duration;
    this.segments = [{ i: 0, songStart: t, songEnd: end, ctxStart }];
    this.playing = true;
    this.emit();
    this.tick();
    this.timer = setInterval(() => this.tick(), 100);
  }

  pause() {
    if (!this.playing) { if (this.buffering) { this.gen++; this.setBuffering(false); } return; }
    this.pausedAt = this.position();
    this.stop(false);
    this.emit();
  }

  toggle() { if (this.playing || this.buffering) this.pause(); else void this.play(); }

  stop(emit = true) {
    this.gen++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const s of this.sources) { try { s.stop(); } catch {} s.disconnect(); }
    this.sources = [];
    this.segments = [];
    this.scheduled.clear();
    const was = this.playing;
    this.playing = false;
    if (emit && was) this.emit();
  }

  seek(t: number) {
    t = Math.max(0, Math.min(t, this.duration));
    if (this.playing) void this.play(t);
    else { this.pausedAt = t; this.prefetch(t); this.emit(); }
  }

  setLoop(on: boolean, a?: number, b?: number) {
    let { a: la, b: lb } = this.loop;
    if (a !== undefined && b !== undefined) { la = this.q(Math.min(a, b)); lb = this.q(Math.max(a, b)); }
    this.loop = { on: on && lb - la > 0.25, a: la, b: lb };
    if (this.playing) void this.play(this.position());
    else this.prefetch(this.pausedAt);
    this.emit();
  }

  private setBuffering(v: boolean) { this.buffering = v; this.emit(); }
  private snap(): Snapshot {
    return { open: !!this.ctx, playing: this.playing, buffering: this.buffering, loop: this.loop, ab: this.ab };
  }
  private emit() {
    this.snapshot = this.snap();
    this.dispatchEvent(new Event("state"));
  }
  subscribe = (cb: () => void) => {
    this.addEventListener("state", cb);
    return () => this.removeEventListener("state", cb);
  };
  getSnapshot = () => this.snapshot;

  private tick() {
    if (!this.playing || !this.ctx) return;
    const now = this.ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    const segs = this.segments;
    let last = segs[segs.length - 1];
    // Extend the timeline with loop repeats.
    while (this.loop.on && last.songEnd === this.loop.b && last.ctxStart + (last.songEnd - last.songStart) < horizon) {
      const s = { i: last.i + 1, songStart: this.loop.a, songEnd: this.loop.b, ctxStart: last.ctxStart + (last.songEnd - last.songStart) };
      segs.push(s);
      last = s;
    }
    while (segs.length > 1 && segs[0].ctxStart + (segs[0].songEnd - segs[0].songStart) < now - 1) segs.shift();

    if (now >= last.ctxStart + (last.songEnd - last.songStart)) { // end of the song
      this.stop(false);
      this.pausedAt = 0;
      this.emit();
      this.dispatchEvent(new Event("ended"));
      return;
    }
    this.prefetch(this.position());

    for (const seg of segs) {
      const segEnd = seg.ctxStart + (seg.songEnd - seg.songStart);
      if (segEnd < now || seg.ctxStart > horizon) continue;
      for (const n of this.chunksFor(seg.songStart, seg.songEnd)) {
        const id = `${seg.i}:${n}`;
        if (this.scheduled.has(id)) continue;
        const a = Math.max(seg.songStart, n * this.chunkS);
        const when = seg.ctxStart + (a - seg.songStart);
        if (when > horizon) break;
        if (!this.ready(n)) {
          if (when < now + 0.25) { // underrun: wait for the network, then resume here
            this.stop(false);
            this.pausedAt = a;
            void this.play(a);
            return;
          }
          continue;
        }
        this.schedule(seg, n, now);
        this.scheduled.add(id);
      }
    }
  }

  private schedule(seg: Segment, n: number, now: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const T0 = n * this.chunkS;
    for (const k of this.keys) {
      const buf = this.cache.get(`${k}:${n}`) as AudioBuffer;
      const a = Math.max(seg.songStart, T0);
      const b = Math.min(seg.songEnd, T0 + buf.duration);
      if (b <= a) continue;
      let when = seg.ctxStart + (a - seg.songStart);
      let offset = a - T0;
      let dur = b - a;
      if (when < now) { // late: join in step
        const late = now - when;
        if (late >= dur) continue;
        when += late; offset += late; dur -= late;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.nodes[k].input);
      src.start(when, offset, dur);
      src.onended = () => {
        const i = this.sources.indexOf(src);
        if (i >= 0) this.sources.splice(i, 1);
        src.disconnect();
      };
      this.sources.push(src);
    }
  }
}
