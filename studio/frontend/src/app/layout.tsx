import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { frFR } from "@clerk/localizations";
import { ClerkSetup } from "@/components/site/ClerkSetup";
import { UserNav } from "@/components/site/UserNav";
import { ToastProvider } from "@/components/ui/Toast";
import { clerkConfigured } from "@/lib/clerk";
import "./globals.css";

export const metadata: Metadata = {
  title: "Studio · ré-arrangement",
  description: "Sépare un morceau en 15 pistes et remixe-le comme sur une console de studio.",
};

// Type: the screen-printed labels of studio consoles (SSL, Neve, Studer), DIN-like.
// Barlow for text, Barlow Condensed for titles, labels and readouts.
const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-barlow" });
const barlowCond = Barlow_Condensed({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-barlow-cond" });
const fonts = `${barlow.variable} ${barlowCond.variable}`;

// Clerk's sign-in, sign-up and account screens, in the studio's colors.
const appearance = {
  variables: {
    colorPrimary: "#f59a2c",
    colorPrimaryForeground: "#1d1000",
    colorBackground: "#1a1d21",
    colorForeground: "#dfe3e8",
    colorMuted: "#22262b",
    colorMutedForeground: "#8b929b",
    colorNeutral: "#dfe3e8",
    colorInput: "#121418",
    colorInputForeground: "#dfe3e8",
    colorBorder: "#2c3137",
    colorDanger: "#ff4d4d",
    colorRing: "#ffb347",
    colorShadow: "#000000",
    colorModalBackdrop: "#000000b3",
    fontFamily: "var(--font-barlow), system-ui, sans-serif",
    borderRadius: "8px",
  },
};

const Brand = () => (
  <Link href="/" className="brand" title="Accueil">
    <div className="logo"><i style={{ height: 9 }} /><i style={{ height: 15 }} /><i style={{ height: 6 }} /></div>
    STUDIO <small>RÉ-ARRANGEMENT</small>
  </Link>
);

export default function RootLayout({ children }: LayoutProps<"/">) {
  if (!clerkConfigured) {
    return (
      <html lang="fr" className={fonts}>
        <body>
          <header className="topbar"><Brand /></header>
          <main><ClerkSetup /></main>
        </body>
      </html>
    );
  }
  return (
    <html lang="fr" className={fonts}>
      <body>
        <ClerkProvider
          localization={frFR}
          appearance={appearance}
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/library"
          signUpFallbackRedirectUrl="/library"
          afterSignOutUrl="/"
        >
          <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
            <defs>
              <radialGradient id="knobface" cx="40%" cy="30%" r="75%">
                <stop offset="0" stopColor="#5a6068" />
                <stop offset=".55" stopColor="#2b2f35" />
                <stop offset="1" stopColor="#16181b" />
              </radialGradient>
            </defs>
          </svg>
          <ToastProvider>
            <header className="topbar">
              <Brand />
              <div className="spacer" />
              <Suspense fallback={null}><UserNav /></Suspense>
            </header>
            <main>{children}</main>
          </ToastProvider>
        </ClerkProvider>
      </body>
    </html>
  );
}
