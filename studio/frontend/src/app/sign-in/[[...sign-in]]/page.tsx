import type { Metadata } from "next";
import { Suspense } from "react";
import { SignIn } from "@clerk/nextjs";

export const metadata: Metadata = { title: "Connexion · Studio" };

export default function SignInPage() {
  return (
    <div className="auth-page">
      <div className="auth-side">
        <h1>Content de te revoir.</h1>
        <p>Connecte-toi pour retrouver tes morceaux séparés et tes mixes enregistrés.</p>
      </div>
      <Suspense fallback={<div className="empty-state"><span className="spin" /> Chargement…</div>}>
        <SignIn />
      </Suspense>
    </div>
  );
}
