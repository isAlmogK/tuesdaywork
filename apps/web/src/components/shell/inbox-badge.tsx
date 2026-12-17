"use client";

import { useEffect, useState } from "react";
import { INBOX_CHANGED, INBOX_COUNTS } from "@/inbox/describe";
import { uiCallAll } from "@/server/ui-call";

const EVERY_MS = 60_000;

/** Unread Inbox count across all your teams, refreshed on window focus, every minute and when the Inbox changes.
 *  It also sends each team's count (INBOX_COUNTS) for the team menu. */
/** The unread count, or (dot) a small dot on an icon, as on the hidden sidebar's Inbox icon. */
export function InboxBadge({ dot = false }: { dot?: boolean } = {}) {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const results = await uiCallAll("inbox.count", {});
      if (!alive) return;
      // A team that fails to answer counts as nothing this time; the next refresh tries again.
      const counts = Object.fromEntries(results.flatMap((r) => (r.result.ok ? [[r.team.id, r.result.data.unread]] : [])));
      setUnread(Object.values(counts).reduce((sum, n) => sum + n, 0));
      window.dispatchEvent(new CustomEvent<Record<string, number>>(INBOX_COUNTS, { detail: counts }));
    };
    void load();
    const timer = window.setInterval(load, EVERY_MS);
    window.addEventListener("focus", load);
    window.addEventListener(INBOX_CHANGED, load);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener(INBOX_CHANGED, load);
    };
  }, []);
  if (unread === 0) return null;
  if (dot) return <span aria-label={`${unread} unread`} className="absolute right-1 top-1 size-2 rounded-full bg-primary" />;
  return <span aria-label={`${unread} unread`} className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-medium leading-5 text-primary-foreground">{unread > 99 ? "99+" : unread}</span>;
}
