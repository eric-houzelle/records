"use client";

import Link from "next/link";
import { useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { api } from "@/lib/api";
import { Engine, type Loop } from "@/lib/engine";
import { lin } from "@/lib/format";
import { audible, ch, chanGain, groupGain, isNeutral, mixReducer, neutral, renderPayload } from "@/lib/mix";
import type { GroupKey, MixState, Peaks, Status, Track } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";
import { useToast } from "@/components/ui/Toast";
import { Console } from "./Console";
import { FrameBus, StudioContext } from "./context";
import { ExportDialog } from "./ExportDialog";
import { MixMenu } from "./MixMenu";
import { Lanes, Overview } from "./Timeline";
import { Transport } from "./Transport";

type View = "console" | "lanes";
type Loaded = { track: Track; peaks: Peaks; status: Status };

/** Loads the track, then opens the studio on it. */
export function StudioView({ id }: { id: string }) {
  const [data, setData] = useState<Loaded | { error: string } | null>(null);
  useEffect(() => {
    let alive = true;
    Promise.all([api.track(id), api.peaks(id), api.status()])
      .then(([track, peaks, status]) => { if (alive) setData({ track, peaks, status }); })
      .catch((e: Error) => { if (alive) setData({ error: e.message }); });
    return () => { alive = false; };
  }, [id]);

  if (!data) return <StudioLoading />;
  if ("error" in data) {
    return <div className="empty-state">Morceau introuvable ({data.error}). <Link href="/library">Retour à la bibliothèque</Link></div>;
  }
  if (data.track.status !== "ready") {
    return <div className="empty-state">Ce morceau n&apos;est pas encore séparé. <Link href="/library">Retour</Link></div>;
  }
  return <StudioShell key={data.track.id} {...data} />;
}

export function StudioLoading() {
  return <div className="empty-state"><span className="spin" /> Chargement…</div>;
}

function initialMix(id: string): MixState {
  try { return { ...neutral(), ...JSON.parse(localStorage.getItem(`studio:mix:${id}`) || "null") }; } catch { return neutral(); }
}
function initialView(): View {
  const q = new URLSearchParams(window.location.search).get("view");
  if (q === "console" || q === "lanes") return q;
  return localStorage.getItem("studio:view") === "lanes" ? "lanes" : "console";
}

function StudioShell({ track, peaks, status }: Loaded) {
  const toast = useToast();
  const [engine] = useState(() => new Engine(track, { sr: status.sample_rate, chunkS: status.chunk_s }));
  const [frames] = useState(() => new FrameBus());
  const snap = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const [mix, dispatch] = useReducer(mixReducer, track.id, initialMix);
  const [view, setView] = useState<View>(initialView);
  const [preview, setPreview] = useState<Loop | null>(null);
  const [exporting, setExporting] = useState(false);

  const chans = track.channels;
  const allKeys = useMemo(() => chans.map((c) => c.key), [chans]);
  const groups = useMemo(() => [...new Set(chans.map((c) => c.group))] as GroupKey[], [chans]);
  const loop = preview ?? snap.loop;

  // Audio graph lives while the page is shown (Next keeps hidden pages mounted: effects stop it).
  useEffect(() => {
    engine.open();
    const onError = (e: Event) => toast(`Lecture impossible : ${((e as CustomEvent).detail as Error)?.message ?? ""}`);
    engine.addEventListener("error", onError);
    return () => { engine.removeEventListener("error", onError); engine.close(); };
  }, [engine, toast]);

  // Mix -> audio parameters, and remember it for next time.
  useEffect(() => {
    for (const c of chans) engine.setChannel(c.key, chanGain(mix, chans, c.key), ch(mix, c.key).pan);
    for (const g of groups) engine.setGroup(g, groupGain(mix, g));
    engine.setMaster(lin(mix.master.db));
  }, [engine, mix, chans, groups, snap.open]);
  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(`studio:mix:${track.id}`, JSON.stringify(mix)), 300);
    return () => clearTimeout(t);
  }, [mix, track.id]);
  useEffect(() => { localStorage.setItem("studio:view", view); }, [view]);
  useEffect(() => {
    const prev = document.title;
    document.title = `${track.title} · Studio`;
    return () => { document.title = prev; };
  }, [track.title]);

  // One animation loop drives every meter, playhead and the time display.
  useEffect(() => {
    let raf = 0, last = performance.now();
    const loopFn = (ts: number) => {
      const dt = Math.min(0.1, (ts - last) / 1000);
      last = ts;
      frames.emit({ levels: engine.levels(), pos: engine.position(), ts, dt });
      raf = requestAnimationFrame(loopFn);
    };
    raf = requestAnimationFrame(loopFn);
    return () => cancelAnimationFrame(raf);
  }, [engine, frames]);

  const toggleLoop = () => {
    const L = engine.loop;
    if (L.b - L.a <= 0.25) {
      const p = engine.position();
      engine.setLoop(true, p, Math.min(engine.duration, p + 15));
    } else engine.setLoop(!L.on);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("input, textarea, .modal") || e.metaKey || e.ctrlKey) return;
      if (e.key === " ") { e.preventDefault(); engine.toggle(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); engine.seek(engine.position() - (e.shiftKey ? 1 : 5)); }
      else if (e.key === "ArrowRight") { e.preventDefault(); engine.seek(engine.position() + (e.shiftKey ? 1 : 5)); }
      else if (e.key === "Home" || e.key === "0") engine.seek(engine.loop.on ? engine.loop.a : 0);
      else if (e.key === "o" || e.key === "O") engine.setAB(engine.ab === "mix" ? "original" : "mix");
      else if (e.key === "l" || e.key === "L") {
        const L = engine.loop;
        if (L.b - L.a <= 0.25) { const p = engine.position(); engine.setLoop(true, p, Math.min(engine.duration, p + 15)); }
        else engine.setLoop(!L.on);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [engine]);

  const neutralMix = isNeutral(mix, chans);
  const err = track.summary.sum_error_dbfs;
  const states = useMemo(() => Object.fromEntries(chans.map((c) => [c.key, ch(mix, c.key)])), [mix, chans]);
  const live = useMemo(() => Object.fromEntries(chans.map((c) => [c.key, audible(mix, chans, c.key) && groupGain(mix, c.group) > 0])), [mix, chans]);

  return (
    <StudioContext.Provider value={{ engine, frames }}>
      <div className="studio">
        <Transport track={track} engine={engine} snap={snap} onToggleLoop={toggleLoop} right={<>
          <MixMenu trackId={track.id} mix={mix} modified={!neutralMix} dispatch={dispatch} />
          <button className="btn primary" onClick={() => setExporting(true)}><Icon name="download" />Exporter</button>
        </>} />
        <Overview engine={engine} peaks={peaks.original} loop={loop} onPreview={setPreview} />
        <div className="viewbar">
          <div className="tabs">
            <button className={view === "console" ? "on" : ""} onClick={() => setView("console")}>Console</button>
            <button className={view === "lanes" ? "on" : ""} onClick={() => setView("lanes")}>Pistes</button>
          </div>
          <span className="hint">
            <kbd>espace</kbd> lecture · <kbd>O</kbd> original · <kbd>L</kbd> boucle · <kbd>←</kbd><kbd>→</kbd> ±5 s · <kbd>Alt</kbd>+clic sur S : solo exclusif
          </span>
          <div className="spacer" />
          <div className="integrity" title={`Écart maximal entre la somme des ${chans.length} pistes et l'original : ${err <= -200 ? "nul" : `${err} dBFS`}.`}>
            <i />{err <= -200 ? "Pistes à zéro = original, bit pour bit" : "Pistes à zéro = original, au dernier bit du 24 bits près"}
          </div>
        </div>
        <div className="workspace">
          {view === "console"
            ? <Console channels={chans} groups={groups} mix={mix} allKeys={allKeys} dispatch={dispatch} />
            : <Lanes engine={engine} channels={chans} peaks={peaks} states={states} live={live} loop={loop}
                allKeys={allKeys} dispatch={dispatch} onPreview={setPreview} />}
        </div>
      </div>
      {exporting && (
        <ExportDialog trackId={track.id} duration={engine.duration} loop={snap.loop} neutral={neutralMix}
          payload={() => renderPayload(mix, chans)} onClose={() => setExporting(false)} />
      )}
    </StudioContext.Provider>
  );
}
