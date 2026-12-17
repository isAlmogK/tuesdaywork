import { Analytics } from "@vercel/analytics/next";
import { analyticsEnabled } from "./analytics-config";

/** Vercel Web Analytics, cookie-free, on the marketing site only, and only when the cloud turns it on. */
export function SiteAnalytics() {
  return analyticsEnabled(process.env) ? <Analytics /> : null;
}
