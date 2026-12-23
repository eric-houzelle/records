"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import type { Engine, Levels } from "@/lib/engine";

/** One animation frame: meter levels, playhead position, time. */
export interface Frame { levels: Levels; pos: number; ts: number; dt: number }
type FrameCb = (f: Frame) => void;

/**
 * Meters, playheads and the time display redraw on every animation frame.
 * They subscribe here and draw imperatively: no React render per frame.
 */
export class FrameBus {
  private subs = new Set<FrameCb>();
  subscribe(cb: FrameCb) {
    this.subs.add(cb);
    return () => { this.subs.delete(cb); };
  }
  emit(f: Frame) { for (const cb of this.subs) cb(f); }
}

export const StudioContext = createContext<{ engine: Engine; frames: FrameBus } | null>(null);

export function useStudio() {
  const c = useContext(StudioContext);
  if (!c) throw new Error("useStudio outside the studio");
  return c;
}

export function useFrame(cb: FrameCb) {
  const { frames } = useStudio();
  const ref = useRef(cb);
  useEffect(() => { ref.current = cb; });
  useEffect(() => frames.subscribe((f) => ref.current(f)), [frames]);
}
