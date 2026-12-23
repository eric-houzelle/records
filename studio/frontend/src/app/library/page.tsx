import type { Metadata } from "next";
import { Library } from "@/components/library/Library";
import { RequireAuth } from "@/components/site/RequireAuth";

export const metadata: Metadata = { title: "Mes morceaux · Studio" };

export default function LibraryPage() {
  return (
    <RequireAuth>
      <Library />
    </RequireAuth>
  );
}
