"use client";

import { track as vercelTrack } from "@vercel/analytics";

export type SiteEvent = "trial_start";

/** A custom event with its source; harmless when analytics isn't loaded. Never pass personal data. */
export function track(event: SiteEvent, props: { source: string }): void {
  try {
    vercelTrack(event, props);
  } catch {
    /* analytics off */
  }
}
