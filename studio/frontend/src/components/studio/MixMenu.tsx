"use client";

import { useEffect, useRef, useState, type Dispatch } from "react";
import { api } from "@/lib/api";
import { neutral, type MixAction } from "@/lib/mix";
import type { MixState, SavedMix } from "@/lib/types";
import { Icon } from "@/components/ui/Icon";
import { PromptDialog } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";

export function MixMenu({ trackId, mix, modified, dispatch }: {
  trackId: string; mix: MixState; modified: boolean; dispatch: Dispatch<MixAction>;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Record<string, SavedMix>>({});
  const [naming, setNaming] = useState(false);
  const toast = useToast();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  const show = async () => {
    if (open) { setOpen(false); return; }
    try { setSaved(await api.mixes(trackId)); } catch { setSaved({}); }
    setOpen(true);
  };
  const names = Object.keys(saved).sort((a, b) => saved[b].saved - saved[a].saved);

  return (
    <div className="menu" ref={root}>
      <button className="btn" onClick={show}><Icon name="sliders" />{modified ? "Mixes · modifié" : "Mixes"}</button>
      {open && (
        <div className="pop">
          <div className="item" onClick={() => {
            dispatch({ type: "load", state: neutral() });
            setOpen(false);
            toast("Mix neutre : toutes les pistes à zéro, c'est l'original.");
          }}>
            <span>Mix neutre</span><small>= original</small>
          </div>
          <hr />
          {names.length ? names.map((nm) => (
            <div key={nm} className="item" onClick={() => {
              dispatch({ type: "load", state: structuredClone(saved[nm].state) });
              setOpen(false);
              toast(`Mix « ${nm} » chargé`);
            }}>
              <span>{nm}</span>
              <span>
                <small>{new Date(saved[nm].saved * 1000).toLocaleDateString("fr", { day: "numeric", month: "short" })}</small>
                <button className="x" title="Supprimer" onClick={async (e) => {
                  e.stopPropagation();
                  setSaved(await api.deleteMix(trackId, nm));
                }}>×</button>
              </span>
            </div>
          )) : <div className="empty">Aucun mix enregistré</div>}
          <hr />
          <div className="item" onClick={() => { setOpen(false); setNaming(true); }}><span>Enregistrer le mix…</span></div>
        </div>
      )}
      {naming && (
        <PromptDialog title="Enregistrer le mix" text="Donne-lui un nom pour le retrouver plus tard." initial="Mon mix"
          onDone={async (nm) => {
            setNaming(false);
            if (!nm) return;
            try {
              await api.saveMix(trackId, nm, mix);
              toast(`Mix « ${nm} » enregistré`);
            } catch (e) { toast(`Échec : ${(e as Error).message}`); }
          }} />
      )}
    </div>
  );
}
