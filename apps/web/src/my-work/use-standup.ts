"use client";

import { useCallback, useState } from "react";
import { toast } from "sonner";
import { uiCallAll } from "@/server/ui-call";
import { mergeStandups, type Standup } from "./standup-text";

/** Your standup days: read from every team by the page (the first with any wins) and saved to every team, like the
 *  time zone. */
export function useStandupDays(initial: number[]) {
  const [days, setDays] = useState<number[]>(initial);
  const save = useCallback((next: number[]) => {
    setDays(next);
    void uiCallAll("prefs.update", { standupDays: next }).then((parts) => {
      const failed = parts.filter((p) => !p.result.ok).map((p) => p.team.name);
      if (failed.length) toast.error(`Couldn't save your standup days for ${failed.join(", ")}.`);
    });
  }, []);
  return { days, save };
}

/** The report across your teams (or only teamId's) for a day (default today). */
export async function loadStandup(days: number[], date?: string, teamId?: string): Promise<Standup | null> {
  const parts = await uiCallAll("myWork.standup", { days, ...(date ? { date } : {}) });
  return mergeStandups(teamId ? parts.filter((p) => p.team.id === teamId) : parts);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
    return true;
  } catch {
    toast.error("Couldn't copy. Select the text and copy it yourself.");
    return false;
  }
}
