"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";

/** The home page's main action (open the library, or create an account),
 *  with an optional link to the tour of the studio further down the page. */
export function HomeActions({ tour = false }: { tour?: boolean }) {
  const { isSignedIn } = useAuth();
  return (
    <div className="actions">
      {isSignedIn
        ? <Link className="btn primary big" href="/library">Ouvrir mes morceaux</Link>
        : <Link className="btn primary big" href="/sign-up">Essayer avec un morceau</Link>}
      {tour && <a className="btn ghost big" href="#studio">Voir le studio</a>}
    </div>
  );
}
