"use client";

import { useEffect, useRef } from "react";
import { uiCallAs } from "@/server/ui-call";

/** The first My Work visit saves the browser's time zone in each team that has none, so days and snoozes match the
 *  user's clock everywhere. */
export function TimeZoneSync({ teamIds, onSaved }: { teamIds: string[]; onSaved(): void }) {
  const key = teamIds.join(",");
  // Runs once per set of teams: the callback is read from a ref, so a new function on each render can't re-run the save
  // (that looped: save, reload, re-render, save again).
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => {
    if (!key) return;
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    // On failure (for example, core rejects a browser alias), that team keeps UTC and we don't retry.
    void Promise.all(key.split(",").map((id) => uiCallAs(id, "prefs.update", { timeZone: zone }))).then((results) => {
      for (const res of results) if (!res.ok) console.warn(`Could not save time zone ${zone}: ${res.message}`);
      if (results.some((res) => res.ok)) saved.current();
    });
  }, [key]);
  return null;
}
