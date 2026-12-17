"use client";

import { useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { nextSearch, readBoardUrl, type BoardUrlState, type ItemTab } from "./url-state";

/** Next keeps useSearchParams in sync with pushState/replaceState, with no server round trip. */
export function setBoardUrl(patch: Record<string, string | null>, mode: "push" | "replace" = "replace") {
  const url = `${window.location.pathname}${nextSearch(window.location.search, patch)}`;
  if (mode === "push") window.history.pushState(null, "", url);
  else window.history.replaceState(null, "", url);
}

export const openItem = (itemId: string, tab: ItemTab | null = null, thread: string | null = null) => setBoardUrl({ item: itemId, tab, thread }, "push");
export const closeItem = () => setBoardUrl({ item: null, tab: null, thread: null }, "push");

export function useBoardUrl(): BoardUrlState {
  const params = useSearchParams();
  return useMemo(() => readBoardUrl(params), [params]);
}
