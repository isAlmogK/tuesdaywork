"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo } from "react";
import { setBoardUrl } from "../url-actions";
import { hasViewParams, readView, storedViewSearch, viewParams } from "./codec";
import { browserStorage, loadStoredView, saveStoredView, viewStorageKey } from "./storage";
import type { ViewState } from "./types";

/** The board view from the URL. Changes go to the URL (replace) and to this user's last view for the board. */
export function useBoardView(boardId: string, me: string): { view: ViewState; setView(patch: Partial<ViewState>): void } {
  const params = useSearchParams();
  const view = useMemo(() => readView(params), [params]);
  const key = viewStorageKey(me, boardId);

  // A link without view parameters opens the last view this user had on this board.
  useEffect(() => {
    // On a full page load this effect runs before the app router's own mount effect, which is where Next patches
    // history.replaceState to keep useSearchParams in sync. Called now, the URL would change but the view would not.
    // Wait one task so the patched replaceState handles it.
    const timer = setTimeout(() => {
      if (hasViewParams(new URLSearchParams(window.location.search))) return;
      const stored = loadStoredView(browserStorage(), key);
      if (stored) setBoardUrl(viewParams(readView(new URLSearchParams(stored))));
    }, 0);
    return () => clearTimeout(timer);
  }, [key]);

  const setView = useCallback((patch: Partial<ViewState>) => {
    // Read the URL now, not the last render, so quick successive changes don't undo each other.
    const next = { ...readView(new URLSearchParams(window.location.search)), ...patch };
    setBoardUrl(viewParams(next));
    saveStoredView(browserStorage(), key, storedViewSearch(next));
  }, [key]);

  return { view, setView };
}
