"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { fmtDb, fmtTime } from "@/lib/format";
import type { Loop } from "@/lib/engine";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";

type Format = "flac24" | "wav24" | "wav32f";
type Result = { kind: "ok" | "warn"; name?: string; lines: string[] };

const FORMATS: [Format, string, string][] = [
  ["flac24", "FLAC 24 bits", "Sans perte, compact. Recommandé."],
  ["wav24", "WAV 24 bits", "Sans perte, compatible partout."],
  ["wav32f", "WAV 32 bits flottant", "Ne sature jamais, même si tu as monté des pistes."],
];

function filenameOf(r: Response) {
  const cd = r.headers.get("Content-Disposition") || "";
  const star = cd.match(/filename\*=utf-8''([^;]+)/i)?.[1];
  return star ? decodeURIComponent(star) : cd.match(/filename="?([^";]+)/)?.[1] || "mix";
}

export function ExportDialog({ trackId, duration, loop, neutral, payload, onClose }: {
  trackId: string; duration: number; loop: Loop; neutral: boolean;
  payload: () => object; onClose: () => void;
}) {
  const hasLoop = loop.b - loop.a > 0.25;
  const [format, setFormat] = useState<Format>("flac24");
  const [range, setRange] = useState<"all" | "loop">("all");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const go = async () => {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.render(trackId, { mix: payload(), format, ...(range === "loop" ? { start_s: loop.a, end_s: loop.b } : {}) });
      const blob = await r.blob();
      const name = filenameOf(r);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      const peak = Number(r.headers.get("X-Peak-dBFS")), clipped = Number(r.headers.get("X-Clipped"));
      const isNeutral = r.headers.get("X-Neutral") === "1";
      const lines = [isNeutral ? "Identique à l'original, bit pour bit." : `Crête : ${fmtDb(peak)} dBFS`];
      if (clipped) lines.push(`${clipped.toLocaleString("fr")} échantillons dépassent 0 dBFS et ont été écrêtés. Baisse le master d'environ ${Math.ceil(peak + 0.3)} dB, ou choisis WAV 32 bits flottant.`);
      setResult({ kind: clipped ? "warn" : "ok", name, lines });
    } catch (e) {
      setResult({ kind: "warn", lines: [`Échec : ${(e as Error).message}`] });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={onClose}>
      <h2>Exporter le mix</h2>
      <p>{neutral ? "Ton mix est neutre : le fichier sera l'original, bit pour bit."
        : "Le mix est calculé sur le serveur, sans perte, avec exactement les réglages de la console."}</p>
      {FORMATS.map(([v, title, sub]) => (
        <label key={v} className="opt">
          <input type="radio" name="fmt" checked={format === v} onChange={() => setFormat(v)} />
          <div><b>{title}</b><small>{sub}</small></div>
        </label>
      ))}
      <div style={{ height: 8 }} />
      <label className="opt">
        <input type="radio" name="rng" checked={range === "all"} onChange={() => setRange("all")} />
        <div><b>Morceau entier</b><small>{fmtTime(duration)}</small></div>
      </label>
      <label className="opt" style={hasLoop ? undefined : { opacity: 0.4, pointerEvents: "none" }}>
        <input type="radio" name="rng" disabled={!hasLoop} checked={range === "loop"} onChange={() => setRange("loop")} />
        <div><b>Boucle seulement</b><small>{hasLoop ? `${fmtTime(loop.a, true)} → ${fmtTime(loop.b, true)}` : "aucune boucle définie"}</small></div>
      </label>
      {result && (
        <div className={`result ${result.kind}`}>
          {result.name && <div><b>{result.name}</b></div>}
          {result.lines.map((l) => <div key={l}>{l}</div>)}
        </div>
      )}
      <div className="row">
        <button className="btn ghost" onClick={onClose}>Fermer</button>
        <button className="btn primary" disabled={busy} onClick={go}>
          {busy ? <><span className="spin" /> Calcul…</> : <><Icon name="download" />Exporter</>}
        </button>
      </div>
    </Modal>
  );
}
