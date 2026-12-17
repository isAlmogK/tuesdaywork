"use client";

import { createContext, useContext, useEffect, useState } from "react";

const KEY = "tuesday:panel-expanded";

/** The choice as last read or set in this tab, so the next item's panel opens as the last one was. */
let seen = false;

/**
 * Expand panel: one choice in this browser for every item, wherever the panel opens (board, My Work, Inbox). Read after
 * mount: the server render has no localStorage.
 */
export function usePanelExpanded(): [expanded: boolean, toggle: () => void] {
  const [expanded, setExpanded] = useState(seen);
  useEffect(() => {
    try {
      seen = window.localStorage.getItem(KEY) === "1";
      setExpanded(seen);
    } catch { /* private mode: not expanded */ }
  }, []);
  const toggle = () => {
    const next = !expanded;
    seen = next;
    setExpanded(next);
    try {
      if (next) window.localStorage.setItem(KEY, "1");
      else window.localStorage.removeItem(KEY);
    } catch { /* private mode: not remembered */ }
  };
  return [expanded, toggle];
}

/** Whether the item panel is expanded: its reply and new-email boxes start taller. False outside the panel (the Inbox's Replies panel). */
const PanelExpandedContext = createContext(false);
export const PanelExpandedProvider = PanelExpandedContext.Provider;
export const usePanelIsExpanded = () => useContext(PanelExpandedContext);
