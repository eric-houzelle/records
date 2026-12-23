"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export function Modal({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); close.current(); } };
    document.addEventListener("keydown", esc, true);
    return () => document.removeEventListener("keydown", esc, true);
  }, []);
  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

export function ConfirmDialog({ title, text, okLabel = "Confirmer", onDone }: {
  title: string; text: string; okLabel?: string; onDone: (ok: boolean) => void;
}) {
  return (
    <Modal onClose={() => onDone(false)}>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="row">
        <button className="btn ghost" onClick={() => onDone(false)}>Annuler</button>
        <button className="btn primary" autoFocus onClick={() => onDone(true)}>{okLabel}</button>
      </div>
    </Modal>
  );
}

export function PromptDialog({ title, text, initial = "", okLabel = "Enregistrer", onDone }: {
  title: string; text: string; initial?: string; okLabel?: string; onDone: (value: string | null) => void;
}) {
  const [value, setValue] = useState(initial);
  const ok = () => onDone(value.trim() || null);
  return (
    <Modal onClose={() => onDone(null)}>
      <h2>{title}</h2>
      <p>{text}</p>
      <input type="text" value={value} maxLength={80} autoFocus onFocus={(e) => e.target.select()}
        onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") ok(); }} />
      <div className="row">
        <button className="btn ghost" onClick={() => onDone(null)}>Annuler</button>
        <button className="btn primary" onClick={ok}>{okLabel}</button>
      </div>
    </Modal>
  );
}
