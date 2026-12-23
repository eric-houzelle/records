"use client";

import { useEffect, useRef } from "react";
import { clamp, fmtPan, todb } from "@/lib/format";
import { dbToPos, drawMeter, FADER_PAD, FADER_SCALE, posToDb, type MeterState } from "@/lib/draw";
import { useFrame } from "./context";

const capTop = (db: number) => `calc(${FADER_PAD}px + (100% - ${2 * FADER_PAD}px) * ${1 - dbToPos(db)})`;

/** A console fader: drag (Shift for fine), click on the track to jump, double-click for 0 dB, wheel ±0.5 dB. */
export function Fader({ db, onChange, title }: { db: number; onChange: (db: number) => void; title?: string }) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef<{ pos: number; lastY: number; span: number } | null>(null);
  const latest = useRef({ db, onChange });
  useEffect(() => { latest.current = { db, onChange }; });

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { db: v, onChange: set } = latest.current;
      const step = e.shiftKey ? 0.1 : 0.5;
      const base = v === -Infinity ? -60 : v;
      set(clamp(Math.round((base - Math.sign(e.deltaY) * step) * 10) / 10, -60, 12));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  return (
    <>
      <div className="scale">
        {FADER_SCALE.map((d) => (
          <span key={d} className={d === 0 ? "zero" : ""} style={{ top: capTop(d) }}>
            {d === -Infinity ? "∞" : d > 0 ? `+${d}` : `${d}`}
          </span>
        ))}
      </div>
      <div
        ref={track}
        className="ftrack"
        title={title ?? "Glisser · Maj pour affiner · double-clic : 0 dB"}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const rect = e.currentTarget.getBoundingClientRect();
          const span = rect.height - 2 * FADER_PAD;
          let pos = dbToPos(db);
          const capY = rect.top + FADER_PAD + span * (1 - pos);
          if (Math.abs(e.clientY - capY) > 24) {
            pos = clamp(1 - (e.clientY - rect.top - FADER_PAD) / span, 0, 1);
            onChange(posToDb(pos));
          }
          drag.current = { pos, lastY: e.clientY, span };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.pos = clamp(d.pos - ((e.clientY - d.lastY) / d.span) * (e.shiftKey ? 0.2 : 1), 0, 1);
          d.lastY = e.clientY;
          onChange(posToDb(d.pos));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={() => onChange(0)}
      >
        {FADER_SCALE.map((d) => (
          <div key={d} className={d === 0 ? "tick zero" : "tick"} style={{ top: capTop(d) }} />
        ))}
        <div className="fcap" style={{ top: capTop(db) }} />
      </div>
    </>
  );
}

function arc(r: number, a0: number, a1: number) {
  const p = (a: number) => [r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0, sweep = a1 > a0 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${large} ${sweep} ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/** Pan knob, −1 (left) to +1 (right): drag vertically, double-click to centre, wheel. */
export function Knob({ value, onChange, color }: { value: number; onChange: (v: number) => void; color: string }) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<{ acc: number; y: number } | null>(null);
  const latest = useRef({ value, onChange });
  useEffect(() => { latest.current = { value, onChange }; });
  const set = (x: number) => onChange(clamp(Math.round(x * 100) / 100, -1, 1));

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { value: v, onChange: cb } = latest.current;
      cb(clamp(Math.round((v - Math.sign(e.deltaY) * 0.05) * 100) / 100, -1, 1));
    };
    node.addEventListener("wheel", wheel, { passive: false });
    return () => node.removeEventListener("wheel", wheel);
  }, []);

  const a = value * 135;
  return (
    <>
      <div
        ref={el}
        className="knob"
        title="Panoramique · glisser verticalement · double-clic : centre"
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { acc: value, y: e.clientY };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          d.acc = clamp(d.acc - ((e.clientY - d.y) / 140) * (e.shiftKey ? 0.2 : 1), -1, 1);
          d.y = e.clientY;
          set(d.acc);
        }}
        onPointerUp={() => { drag.current = null; }}
        onDoubleClick={() => set(0)}
      >
        <svg viewBox="-20 -20 40 40">
          <path d={arc(18, -135, 135)} fill="none" stroke="#08090a" strokeWidth={3} strokeLinecap="round" />
          {Math.abs(a) >= 0.5 && (
            <path d={arc(18, Math.min(0, a), Math.max(0, a))} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" />
          )}
          <circle r={13.5} fill="url(#knobface)" stroke="#000" strokeWidth={1} />
          <circle r={13.5} fill="none" stroke="#ffffff22" strokeWidth={0.6} strokeDasharray="1 2.2" />
          <line x1={0} y1={-4} x2={0} y2={-12} stroke="#f2f2f2" strokeWidth={2} strokeLinecap="round" transform={`rotate(${a})`} />
        </svg>
      </div>
      <div className="knobval">{fmtPan(value)}</div>
    </>
  );
}

/** LED meter of one level key (channel, "group:x" or "master:L/R"), with peak hold. */
export function Meter({ k }: { k: string }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const st = useRef<MeterState>({ db: -Infinity, hold: -Infinity, holdT: 0 });
  useFrame(({ levels, ts, dt }) => {
    const m = st.current;
    const target = todb(levels[k] || 0);
    m.db = target >= m.db ? target : Math.max(target, m.db - dt * 26);
    if (m.db >= m.hold || ts - m.holdT > 1400) { m.hold = m.db; m.holdT = ts; }
    if (cv.current) drawMeter(cv.current, m);
  });
  return <canvas ref={cv} className="meter" />;
}
