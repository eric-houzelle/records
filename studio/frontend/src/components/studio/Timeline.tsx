"use client";

import { memo, useEffect, useRef, type CSSProperties, type Dispatch, type PointerEvent, type RefObject } from "react";
import { clamp, fmtDb, fmtPan, fmtTime } from "@/lib/format";
import { drawWave } from "@/lib/draw";
import type { Engine, Loop } from "@/lib/engine";
import type { MixAction } from "@/lib/mix";
import { GROUPS, type Channel, type ChannelMix, type Peaks } from "@/lib/types";
import { useFrame } from "./context";

export const LANE_HEAD = 230; // px, the lane headers' width

/** Click to seek; drag to set a loop (shown live through `onPreview`). */
export function timelineDrag(e: PointerEvent<HTMLElement>, engine: Engine, onPreview: (l: Loop | null) => void) {
  if (e.button !== 0) return;
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  const toT = (x: number) => clamp((x - r.left) / r.width, 0, 1) * engine.duration;
  el.setPointerCapture(e.pointerId);
  const x0 = e.clientX, t0 = toT(x0);
  let dragged = false;
  const move = (ev: globalThis.PointerEvent) => {
    if (!dragged && Math.abs(ev.clientX - x0) < 5) return;
    dragged = true;
    const t1 = toT(ev.clientX);
    onPreview({ on: true, a: Math.min(t0, t1), b: Math.max(t0, t1) });
  };
  const up = (ev: globalThis.PointerEvent) => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    onPreview(null);
    if (dragged) {
      const t1 = toT(ev.clientX);
      engine.setLoop(true, t0, t1);
      if (!engine.playing) engine.seek(Math.min(t0, t1));
    } else engine.seek(t0);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
}

/** Redraw a canvas whenever its box changes size, or `deps` change. */
function useCanvas(ref: RefObject<HTMLCanvasElement | null>, draw: (cv: HTMLCanvasElement) => void, deps: unknown[]) {
  const drawRef = useRef(draw);
  useEffect(() => { drawRef.current = draw; });
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    drawRef.current(cv);
    const ro = new ResizeObserver(() => drawRef.current(cv));
    ro.observe(cv);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function Overview({ engine, peaks, loop, onPreview }: {
  engine: Engine; peaks: number[]; loop: Loop; onPreview: (l: Loop | null) => void;
}) {
  const base = useRef<HTMLCanvasElement>(null);
  const lit = useRef<HTMLCanvasElement>(null);
  useCanvas(base, (cv) => drawWave(cv, peaks, "#5a5f66", { curve: 1 }), [peaks]);
  useCanvas(lit, (cv) => drawWave(cv, peaks, "#ffb347", { curve: 1 }), [peaks]);
  const ph = useRef<HTMLDivElement>(null);
  const hover = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  useFrame(({ pos }) => {
    const f = engine.duration ? pos / engine.duration : 0;
    if (ph.current) ph.current.style.left = `${f * 100}%`;
    if (lit.current) lit.current.style.clipPath = `inset(0 ${(1 - f) * 100}% 0 0)`;
  });
  const has = loop.b - loop.a > 0.25;
  const a = loop.a / engine.duration, b = loop.b / engine.duration;
  return (
    <div
      className="overview"
      onPointerDown={(e) => timelineDrag(e, engine, onPreview)}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - r.left;
        for (const el of [hover.current, tip.current]) { el?.classList.remove("hidden"); if (el) el.style.left = `${x}px`; }
        if (tip.current) tip.current.textContent = fmtTime(clamp(x / r.width, 0, 1) * engine.duration, true);
      }}
      onPointerLeave={() => { hover.current?.classList.add("hidden"); tip.current?.classList.add("hidden"); }}
    >
      <canvas ref={base} />
      <canvas ref={lit} />
      {has && <div className={loop.on ? "loopreg" : "loopreg off"} style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />}
      <div ref={ph} className="ph" />
      <div ref={hover} className="hover hidden" />
      <div ref={tip} className="tip hidden" />
    </div>
  );
}

const Lane = memo(function Lane({ channel: c, peaks, state, live, engine, allKeys, dispatch, onPreview }: {
  channel: Channel; peaks: number[]; state: ChannelMix; live: boolean; engine: Engine; allKeys: string[];
  dispatch: Dispatch<MixAction>; onPreview: (l: Loop | null) => void;
}) {
  const color = GROUPS[c.group]?.color ?? "#999";
  const cv = useRef<HTMLCanvasElement>(null);
  useCanvas(cv, (el) => drawWave(el, peaks, color, { alpha: live ? 0.9 : 0.22, curve: 0.55 }), [peaks, live, color]);
  return (
    <div className="lane" style={{ "--gc": color } as CSSProperties}>
      <div className="lhead">
        <div className="bar" />
        <div className="nm" title={c.hint}>{c.name}<small>{fmtDb(state.db)} dB · {fmtPan(state.pan)}</small></div>
        <div className="ms">
          <button className={state.mute ? "m on" : "m"} onClick={() => dispatch({ type: "toggleMute", key: c.key })}>M</button>
          <button className={state.solo ? "s on" : "s"}
            onClick={(e) => dispatch({ type: "solo", key: c.key, exclusive: e.altKey, keys: allKeys })}>S</button>
        </div>
      </div>
      <div className="lwave" onPointerDown={(e) => timelineDrag(e, engine, onPreview)}><canvas ref={cv} /></div>
    </div>
  );
});

export function Lanes({ engine, channels, peaks, states, live, loop, allKeys, dispatch, onPreview }: {
  engine: Engine; channels: Channel[]; peaks: Peaks; states: Record<string, ChannelMix>; live: Record<string, boolean>;
  loop: Loop; allKeys: string[]; dispatch: Dispatch<MixAction>; onPreview: (l: Loop | null) => void;
}) {
  const ph = useRef<HTMLDivElement>(null);
  useFrame(({ pos }) => {
    const f = engine.duration ? pos / engine.duration : 0;
    if (ph.current) ph.current.style.left = `calc(${LANE_HEAD}px + (100% - ${LANE_HEAD}px) * ${f})`;
  });
  const has = loop.b - loop.a > 0.25;
  const a = loop.a / engine.duration, b = loop.b / engine.duration;
  return (
    <div className="lanes">
      {channels.map((c) => (
        <Lane key={c.key} channel={c} peaks={peaks[c.key]} state={states[c.key]} live={live[c.key]}
          engine={engine} allKeys={allKeys} dispatch={dispatch} onPreview={onPreview} />
      ))}
      {has && (
        <div className={loop.on ? "loopreg" : "loopreg off"} style={{
          left: `calc(${LANE_HEAD}px + (100% - ${LANE_HEAD}px) * ${a})`,
          width: `calc((100% - ${LANE_HEAD}px) * ${b - a})`,
        }} />
      )}
      <div ref={ph} className="ph" />
    </div>
  );
}
