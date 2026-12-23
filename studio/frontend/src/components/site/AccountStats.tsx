"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/** What the studio holds for this account. */
export function AccountStats() {
  const [n, setN] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.me().then((m) => setN(m.tracks), (e: Error) => setErr(e.message));
  }, []);
  return (
    <div className="account-stats">
      <div>
        <div className="k">Ta bibliothèque</div>
        <div className="v">{err ? "indisponible" : n === null ? "…" : `${n} morceau${n > 1 ? "x" : ""}`}</div>
      </div>
      <Link className="btn" href="/library">Ouvrir mes morceaux</Link>
    </div>
  );
}
