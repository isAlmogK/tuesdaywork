"use client";

import { useCallback, useLayoutEffect, useState } from "react";
import { useBoardApi } from "./board-context";
import { browserStorage, collapsedGroupsKey, loadCollapsedGroups, saveCollapsedGroups } from "./view/storage";

/**
 * The groups this user collapsed on this board, remembered per browser and shared by the table and the timeline.
 * Read after mount (the server render has every group open), before paint so collapsed groups don't flash open.
 */
export function useCollapsedGroups(): { collapsed: ReadonlySet<string>; toggle(groupId: string): void } {
  const api = useBoardApi();
  const key = collapsedGroupsKey(api.me, api.board.id);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  useLayoutEffect(() => setCollapsed(loadCollapsedGroups(browserStorage(), key)), [key]);

  const toggle = useCallback((groupId: string) => {
    setCollapsed((s) => {
      const next = new Set(s);
      if (!next.delete(groupId)) next.add(groupId);
      saveCollapsedGroups(browserStorage(), key, next);
      return next;
    });
  }, [key]);
  return { collapsed, toggle };
}
