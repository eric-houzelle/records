"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, upload } from "@/lib/api";
import { fmtTime } from "@/lib/format";
import type { TrackSummary } from "@/lib/types";
import { Cover } from "@/components/ui/Cover";
import { Icon } from "@/components/ui/Icon";
import { ConfirmDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";

type Upload = { id: string; name: string; pct: number; error?: string };
const ACCEPT = "audio/*,.flac,.wav,.aif,.aiff,.mp3,.m4a,.ogg,.wv";

function JobCard({ t, onRetry, onRemove }: { t: TrackSummary; onRetry: () => void; onRemove: () => void }) {
  const p = t.progress;
  let line: string, pct = 0;
  if (t.status === "failed") line = "Échec de la séparation";
  else if (t.status === "queued") line = t.queue_position && t.queue_position > 1 ? `En attente · position ${t.queue_position}` : "En attente";
  else if (p?.stage) {
    pct = p.pct;
    line = `Étape ${p.step}/${p.steps} · ${p.stage_label} · ${Math.round(p.pct * 100)} %` + (p.eta_s != null ? ` · reste ≈ ${fmtTime(p.eta_s)}` : "");
  } else line = "Démarrage…";
  const failed = t.status === "failed";
  return (
    <div className={failed ? "job failed" : "job"}>
      <Cover artist={t.artist} title={t.title} id={t.id} version={t.cover} mini />
      <div>
        <div className="t">{t.title || t.source_file}<span className="s">{t.artist ? ` · ${t.artist}` : ""}</span></div>
        <div className="s">{line}</div>
        <div className="bar"><i style={{ width: `${((failed ? 1 : pct) * 100).toFixed(1)}%` }} /></div>
        {t.error && <div className="err" title={t.error}>{t.error.split("\n").filter(Boolean).pop()}</div>}
      </div>
      <div>
        {failed && <button className="btn" onClick={onRetry}>Relancer</button>}
        {t.status !== "processing" && <button className="btn ghost" onClick={onRemove}>Retirer</button>}
      </div>
    </div>
  );
}

function UploadCard({ u }: { u: Upload }) {
  return (
    <div className={u.error ? "job failed" : "job"}>
      <div className="art mini" style={{ background: "#2a2e33" }} />
      <div>
        <div className="t">{u.name}</div>
        <div className="s">{u.error ? `Envoi refusé : ${u.error}` : `Envoi du fichier · ${Math.round(u.pct * 100)} %`}</div>
        <div className="bar"><i style={{ width: `${((u.error ? 1 : u.pct) * 100).toFixed(1)}%` }} /></div>
      </div>
      <div />
    </div>
  );
}

export function Library() {
  const toast = useToast();
  const [tracks, setTracks] = useState<TrackSummary[] | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<TrackSummary | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const coverFor = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uploading = useRef(0);

  const refresh = useCallback(async () => {
    let list: TrackSummary[] | null = null;
    try { list = await api.tracks(); setTracks(list); } catch (e) { toast(`API injoignable : ${(e as Error).message}`); }
    if (timer.current) clearTimeout(timer.current);
    const busy = uploading.current > 0 || !!list?.some((t) => t.status === "queued" || t.status === "processing");
    timer.current = setTimeout(refresh, busy ? 1500 : 8000);
  }, [toast]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    return () => { clearTimeout(first); if (timer.current) clearTimeout(timer.current); };
  }, [refresh]);

  const send = async (files: File[]) => {
    for (const f of files) {
      const id = Math.random().toString(36).slice(2);
      uploading.current++;
      setUploads((u) => [...u, { id, name: f.name, pct: 0 }]);
      try {
        await upload(f, (pct) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, pct } : x))));
        setUploads((u) => u.filter((x) => x.id !== id));
      } catch (e) {
        setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: (e as Error).message } : x)));
      } finally {
        uploading.current--;
      }
      await refresh();
    }
  };

  const pending = (tracks ?? []).filter((t) => t.status !== "ready");
  const ready = (tracks ?? []).filter((t) => t.status === "ready");

  return (
    <div className="library">
      <div className="lib-head">
        <div>
          <h1>Mes morceaux{tracks && ready.length > 0 && <span className="count">{ready.length}</span>}</h1>
        </div>
        <button className="btn primary" onClick={() => fileInput.current?.click()}>
          <Icon name="upload" /> Déposer un morceau
        </button>
      </div>

      <div
        className={over ? "drop over" : "drop"}
        onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={(e) => { e.preventDefault(); setOver(false); }}
        onDrop={(e) => { e.preventDefault(); setOver(false); void send([...e.dataTransfer.files]); }}
      >
        <div className="icon"><Icon name="upload" /></div>
        <p><b>Glisse tes fichiers ici</b> · FLAC, WAV, AIFF, MP3, jusqu&apos;à 1 Go</p>
        <p className="note">Séparation complète en 15 pistes · environ 2,5 fois la durée du morceau</p>
        <input ref={fileInput} type="file" multiple accept={ACCEPT} className="hidden"
          onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; void send(f); }} />
      </div>

      {(pending.length > 0 || uploads.length > 0) && (
        <>
          <div className="section-title">En cours de séparation</div>
          <div className="jobs">
            {uploads.map((u) => <UploadCard key={u.id} u={u} />)}
            {pending.map((t) => (
              <JobCard key={t.id} t={t} onRemove={() => setRemoving(t)}
                onRetry={async () => { await api.retry(t.id); await refresh(); }} />
            ))}
          </div>
        </>
      )}

      {tracks === null ? (
        <div className="empty-state"><span className="spin" /> Chargement…</div>
      ) : ready.length === 0 ? (
        <div className="empty-state">Aucun morceau pour l&apos;instant. Dépose ton premier fichier pour ouvrir sa console.</div>
      ) : (
        <div className="grid">
          {ready.map((t) => (
            <Link key={t.id} href={`/studio/${t.id}`} className="card">
              <Cover artist={t.artist} title={t.title} id={t.id} version={t.cover} />
              <div className="card-tools">
                <button title={t.cover ? "Changer la pochette" : "Ajouter une pochette"} aria-label="Pochette"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); coverFor.current = t.id; coverInput.current?.click(); }}>
                  <Icon name="image" />
                </button>
                {t.cover && (
                  <button title="Retirer la pochette" aria-label="Retirer la pochette"
                    onClick={async (e) => {
                      e.preventDefault(); e.stopPropagation();
                      try { await api.removeCover(t.id); } catch (err) { toast((err as Error).message); }
                      await refresh();
                    }}>
                    <Icon name="noimage" />
                  </button>
                )}
                <button className="danger" title="Retirer de la bibliothèque" aria-label="Retirer"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setRemoving(t); }}>×</button>
              </div>
              {t.cover && <div className="names"><b>{t.title}</b><span>{t.artist || "—"}</span></div>}
              <div className="meta">
                <span>{fmtTime(t.summary?.duration_s ?? 0)}</span>
                <span>{t.channel_count} pistes</span>
                <span className="open">Ouvrir la console →</span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <input ref={coverInput} type="file" accept="image/*" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]; const id = coverFor.current;
          e.target.value = "";
          if (!f || !id) return;
          try { await api.setCover(id, f); } catch (err) { toast(`Pochette refusée : ${(err as Error).message}`); }
          await refresh();
        }} />

      {removing && (
        <ConfirmDialog
          title={`Retirer « ${removing.title} » ?`}
          text={removing.origin === "spike"
            ? "Le morceau sort de ta bibliothèque. Ses fichiers d'origine ne sont pas touchés : tu pourras le réimporter."
            : "Le morceau, ses 15 pistes et tes mixes enregistrés seront supprimés définitivement."}
          okLabel="Retirer"
          onDone={async (ok) => {
            const t = removing;
            setRemoving(null);
            if (!ok) return;
            try { await api.remove(t.id); } catch (e) { toast((e as Error).message); }
            await refresh();
          }}
        />
      )}
    </div>
  );
}
