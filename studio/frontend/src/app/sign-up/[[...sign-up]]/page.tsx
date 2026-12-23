import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUp } from "@clerk/nextjs";

export const metadata: Metadata = { title: "Créer un compte · Studio" };

export default function SignUpPage() {
  return (
    <div className="auth-page">
      <div className="auth-side">
        <h1>Ton studio, en une minute.</h1>
        <p>Un compte Google suffit. Tes morceaux restent privés : personne d&apos;autre ne les voit.</p>
      </div>
      <Suspense fallback={<div className="empty-state"><span className="spin" /> Chargement…</div>}>
        <SignUp />
      </Suspense>
    </div>
  );
}
