"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

type Toast = { id: number; text: string; fading: boolean };
const Ctx = createContext<(text: string, ms?: number) => void>(() => {});

export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const show = useCallback((text: string, ms = 2600) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, fading: false }]);
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, fading: true } : x))), ms);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms + 300);
  }, []);
  // Uncaught errors surface as a toast rather than failing silently.
  useEffect(() => {
    const onError = (e: ErrorEvent) => show(`Erreur : ${e.message}`, 6000);
    const onReject = (e: PromiseRejectionEvent) => show(`Erreur : ${e.reason?.message ?? e.reason}`, 6000);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onReject);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onReject); };
  }, [show]);
  return (
    <Ctx.Provider value={show}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className="toast" style={{ opacity: t.fading ? 0 : 1 }}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}
