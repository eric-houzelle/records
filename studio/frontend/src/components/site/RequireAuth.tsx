"use client";

import { RedirectToSignIn, useAuth } from "@clerk/nextjs";

/** Renders its children only for a signed-in user, once Clerk is loaded:
 *  everything below may call the API (lib/api.ts takes the session token). */
// Design preview (NEXT_PUBLIC_STUDIO_PREVIEW=1): show the pages without a session.
// This opens nothing: the API still refuses every call that has no valid session.
const PREVIEW = process.env.NEXT_PUBLIC_STUDIO_PREVIEW === "1";

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (PREVIEW) return <>{children}</>;
  if (!isLoaded) return <div className="empty-state"><span className="spin" /> Connexion…</div>;
  if (!isSignedIn) return <RedirectToSignIn />;
  return <>{children}</>;
}
