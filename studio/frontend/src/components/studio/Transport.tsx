"use client";

import Link from "next/link";
import { useRef } from "react";
import { fmtTime } from "@/lib/format";
import type { Engine, Snapshot } from "@/lib/engine";
import type { Track } from "@/lib/types";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { useFrame } from "./context";

function Lcd({ engine, snap }: { engine: Engine; snap: Snapshot }) {
  const time = useRef<HTMLSpanElement>(null);
  useFrame(({ pos }) => { if (time.current) time.current.textContent = fmtTime(pos, true); });
  return (
    <div className="lcd">
      <div className="big"><span ref={time}>0:00.00</span></div>
      <div className="sub">
        <span>
          {snap.buffering ? <span className="buf">chargement…</span>
            : snap.loop.on ? `boucle ${fmtTime(snap.loop.a)}–${fmtTime(snap.loop.b)}` : "position"}
        </span>
        <span>durée {fmtTime(engine.duration)}</span>
      </div>
    </div>
  );
}

export function Transport({ track, engine, snap, onToggleLoop, right }: {
  track: Track; engine: Engine; snap: Snapshot; onToggleLoop: () => void; right: React.ReactNode;
}) {
  return (
    <div className="transport">
      <Link className="btn ghost" href="/library" title="Bibliothèque" aria-label="Bibliothèque"><Icon name="back" /></Link>
      <Cover artist={track.artist} title={track.title} id={track.id} version={track.cover} mini />
      <div className="songtitle">
        <div className="t">{track.title}</div>
        <div className="a">{track.artist || "—"}</div>
      </div>
      <div className="tgroup">
        <button className="tbtn" title="Début (0)" aria-label="Début"
          onClick={() => engine.seek(engine.loop.on ? engine.loop.a : 0)}><Icon name="start" /></button>
        <button className="tbtn" title="−5 s (←)" aria-label="Reculer de 5 secondes"
          onClick={() => engine.seek(engine.position() - 5)}><Icon name="rew" /></button>
        <button className={snap.playing ? "tbtn play on" : "tbtn play"} title="Lecture / pause (espace)" aria-label="Lecture ou pause"
          onClick={() => engine.toggle()}><Icon name={snap.playing ? "pause" : "play"} /></button>
        <button className="tbtn" title="+5 s (→)" aria-label="Avancer de 5 secondes"
          onClick={() => engine.seek(engine.position() + 5)}><Icon name="fwd" /></button>
        <button className={snap.loop.on ? "tbtn loopon" : "tbtn"} aria-label="Boucle"
          title="Boucle (L) · fais glisser sur la forme d'onde pour la définir" onClick={onToggleLoop}><Icon name="loop" /></button>
      </div>
      <Lcd engine={engine} snap={snap} />
      <div className="ab" title="Comparer avec l'original (O)">
        <button className={snap.ab === "mix" ? "mix on" : "mix"} onClick={() => engine.setAB("mix")}><i />MIX</button>
        <button className={snap.ab === "original" ? "orig on" : "orig"} onClick={() => engine.setAB("original")}><i />ORIGINAL</button>
      </div>
      <div className="spacer" />
      {right}
    </div>
  );
}
