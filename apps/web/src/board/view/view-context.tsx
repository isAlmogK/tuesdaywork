"use client";

import { createContext, use, type ReactNode } from "react";
import type { GroupBy, ViewState } from "./types";

export interface ViewApi {
  view: ViewState;
  /** The group-by in effect: the view's, or this view kind's default. */
  groupBy: GroupBy;
  setView(patch: Partial<ViewState>): void;
}

const ViewContext = createContext<ViewApi | null>(null);

export function ViewProvider({ value, children }: { value: ViewApi; children: ReactNode }) {
  return <ViewContext value={value}>{children}</ViewContext>;
}

export function useView(): ViewApi {
  const api = use(ViewContext);
  if (!api) throw new Error("useView must be used inside ViewProvider");
  return api;
}
