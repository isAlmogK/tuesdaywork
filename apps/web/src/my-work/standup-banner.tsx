"use client";

import { XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { bannerKey, isStandupDay } from "./standup-days";
import { formatStandup } from "./standup-text";
import { copyText, loadStandup } from "./use-standup";

/** On a standup day, above Focus: Standup today, Copy report and Open. Copying or closing hides it until the next
 *  standup day (remembered in this browser). */
export function StandupBanner({ days, today, manyTeams, teamId, onOpen }: {
  days: number[]; today: string; manyTeams: boolean;
  /** My Work's team filter: only this team's report; undefined is all teams. */
  teamId?: string;
  onOpen(): void;
}) {
  // Read after mount: the server render has no localStorage.
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    try { setHidden(window.localStorage.getItem(bannerKey(today)) !== null); } catch { setHidden(false); }
  }, [today]);
  const shown = !hidden && isStandupDay(days, today);
  // Loaded ahead, so Copy report writes in the click itself (Safari drops the gesture after an await).
  const [text, setText] = useState<string | null>(null);
  const key = days.join(",");
  useEffect(() => {
    if (!shown) return;
    let live = true;
    setText(null);
    void loadStandup(days, undefined, teamId).then((r) => { if (live) setText(r ? formatStandup(r, manyTeams) : null); });
    return () => { live = false; };
    // days by value
  }, [shown, key, teamId, manyTeams]);
  if (!shown) return null;
  const dismiss = () => {
    setHidden(true);
    try { window.localStorage.setItem(bannerKey(today), "1"); } catch { /* private mode: it shows again next load */ }
  };
  const copy = () => {
    if (text === null) return;
    void copyText(text).then((ok) => { if (ok) dismiss(); });
  };
  return (
    <div role="region" aria-label="Standup today" className="mt-4 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
      <span className="font-medium">Standup today</span>
      <span className="text-muted-foreground">Your report is ready.</span>
      <div className="ml-auto flex items-center gap-1">
        <Button type="button" size="sm" variant="outline" className="pointer-coarse:h-11" disabled={text === null} onClick={copy}>Copy report</Button>
        <Button type="button" size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={onOpen}>Open</Button>
        <Button type="button" size="icon-sm" variant="ghost" className="pointer-coarse:size-11" aria-label="Close" onClick={dismiss}><XIcon /></Button>
      </div>
    </div>
  );
}
