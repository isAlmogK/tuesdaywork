"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import { useBoardApi } from "../board-context";
import { setBoardUrl } from "../url-actions";
import { calendarSearch, readCalendarUrl, type CalendarUrlState } from "../url-state";
import { browserStorage, calendarStorageKey, loadStoredView, saveStoredView } from "../view/storage";

/**
 * The Calendar's column and month from the URL (?cal=, ?month=). Changes replace the URL and are remembered for this
 * user and board, so the Calendar opens where it was left.
 */
export function useCalendarUrl(): CalendarUrlState & { set(patch: Partial<CalendarUrlState>): void } {
  const api = useBoardApi();
  const params = useSearchParams();
  const state = useMemo(() => readCalendarUrl(params), [params]);
  const key = calendarStorageKey(api.me, api.board.id);
  const set = useCallback((patch: Partial<CalendarUrlState>) => {
    // Read the URL now, not the last render, so a quick month then column change keeps both.
    const next = { ...readCalendarUrl(new URLSearchParams(window.location.search)), ...patch };
    setBoardUrl({ cal: next.cal, month: next.month });
    saveStoredView(browserStorage(), key, calendarSearch(next));
  }, [key]);
  return { ...state, set };
}

/** A link without a column or month opens the last ones this user had on this board (as use-view.ts does). */
export function useRestoreCalendar(): void {
  const api = useBoardApi();
  const key = calendarStorageKey(api.me, api.board.id);
  useEffect(() => {
    // One task later, so Next's patched replaceState keeps useSearchParams in sync (see use-view.ts).
    const timer = setTimeout(() => {
      const current = readCalendarUrl(new URLSearchParams(window.location.search));
      if (current.cal || current.month) return;
      const stored = readCalendarUrl(new URLSearchParams(loadStoredView(browserStorage(), key) ?? ""));
      if (stored.cal || stored.month) setBoardUrl({ cal: stored.cal, month: stored.month });
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);
}
