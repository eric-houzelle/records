"use client";

import Link from "next/link";
import { UserButton, useAuth } from "@clerk/nextjs";

/** Right side of the top bar: sign-in links, or the user's menu. */
export function UserNav() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return null;
  if (!isSignedIn) {
    return (
      <nav className="nav">
        <Link className="btn ghost" href="/sign-in">Se connecter</Link>
        <Link className="btn primary" href="/sign-up">Créer un compte</Link>
      </nav>
    );
  }
  return (
    <nav className="nav">
      <Link className="btn ghost" href="/library">Mes morceaux</Link>
      <UserButton userProfileMode="navigation" userProfileUrl="/account" />
    </nav>
  );
}
