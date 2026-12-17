import type { Metadata } from "next";
import type { ReactNode } from "react";
import { resolveAppUrl } from "@/lib/app-url";
import { SiteAnalytics } from "@/components/site/analytics";

export const metadata: Metadata = { metadataBase: new URL(resolveAppUrl()), robots: { index: true, follow: true } };

/** The marketing site: its own tokens (.site in globals.css), light only (ThemeProvider forces it on these paths). */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <div className="site min-h-dvh bg-background text-base text-foreground">{children}<SiteAnalytics /></div>;
}
