"use client";

import { usePathname } from "next/navigation";
import { useEffect, useMemo } from "react";
import type { SidebarWorkspace } from "@/lib/types";
import { browserStorage, flattenTree, rememberRecent } from "./palette-data";

const PAGE = /^\/(boards|docs)\/([^/]+)$/;

/** Adds each board or doc page you open to the ⌘K palette's Recent list (per team). Renders nothing. */
export function RecentTracker({ workspaces, teamId }: { workspaces: SidebarWorkspace[]; teamId: string }) {
  const pathname = usePathname();
  const tree = useMemo(() => flattenTree(workspaces), [workspaces]);
  useEffect(() => {
    const match = PAGE.exec(pathname);
    if (!match) return;
    const kind = match[1] === "boards" ? "board" : "doc";
    // A page that isn't in the tree yet (a board just made) is saved once the refreshed tree has it.
    const entry = tree.find((x) => x.kind === kind && x.id === match[2]);
    if (entry) rememberRecent(browserStorage(), teamId, entry);
  }, [pathname, tree, teamId]);
  return null;
}
