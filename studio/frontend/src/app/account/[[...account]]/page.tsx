import type { Metadata } from "next";
import { Suspense } from "react";
import { UserProfile } from "@clerk/nextjs";
import { AccountStats } from "@/components/site/AccountStats";
import { RequireAuth } from "@/components/site/RequireAuth";

export const metadata: Metadata = { title: "Mon compte · Studio" };

export default function AccountPage() {
  return (
    <div className="account-page">
      <h1>Mon compte</h1>
      <RequireAuth>
        <AccountStats />
        <Suspense fallback={<div className="empty-state"><span className="spin" /> Chargement…</div>}>
          <UserProfile path="/account" />
        </Suspense>
      </RequireAuth>
    </div>
  );
}
