"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import { useBoardApi } from "../board-context";
import { setBoardUrl } from "../url-actions";
import { readTimelineUrl, timelineSearch, type TimelineUrlState } from "../url-state";
import { browserStorage, loadStoredView, saveStoredView, timelineStorageKey } from "../view/storage";

/**
 * The Timeline's column, first shown day and zoom from the URL (?cal=, ?from=, ?zoom=). Changes replace the URL and
 * are remembered for this user and board, so the Timeline opens where it was left.
 */
export function useTimelineUrl(): TimelineUrlState & { set(patch: Partial<TimelineUrlState>): void } {
  const api = useBoardApi();
  const params = useSearchParams();
  const state = useMemo(() => readTimelineUrl(params), [params]);
  const key = timelineStorageKey(api.me, api.board.id);
  const set = useCallback((patch: Partial<TimelineUrlState>) => {
    // Read the URL now, not the last render, so a quick scroll then zoom change keeps both.
    const next = { ...readTimelineUrl(new URLSearchParams(window.location.search)), ...patch };
    setBoardUrl({ cal: next.cal, from: next.from, zoom: next.zoom });
    saveStoredView(browserStorage(), key, timelineSearch(next));
  }, [key]);
  return { ...state, set };
}

/**
 * A link without a first day or zoom opens the last ones this user had on this board (as use-calendar.ts does). Each
 * is restored on its own, since `cal` may come along from the Calendar; the column only when the link has none.
 */
export function useRestoreTimeline(): void {
  const api = useBoardApi();
  const key = timelineStorageKey(api.me, api.board.id);
  useEffect(() => {
    // One task later, so Next's patched replaceState keeps useSearchParams in sync (see use-view.ts).
    const timer = setTimeout(() => {
      const current = readTimelineUrl(new URLSearchParams(window.location.search));
      const stored = readTimelineUrl(new URLSearchParams(loadStoredView(browserStorage(), key) ?? ""));
      const patch: Record<string, string> = {};
      if (!current.cal && stored.cal) patch.cal = stored.cal;
      if (!current.from && stored.from) patch.from = stored.from;
      if (!current.zoom && stored.zoom) patch.zoom = stored.zoom;
      if (Object.keys(patch).length > 0) setBoardUrl(patch);
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
}
