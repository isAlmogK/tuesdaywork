"use client";

import { createContext, useContext, type ReactNode } from "react";
import { uiCall } from "@/server/ui-call";

export type UiCaller = typeof uiCall;
const CallContext = createContext<{ call: UiCaller; otherTeam: string | null }>({ call: uiCall, otherTeam: null });

/** The board UI calls the active team by default; My Work's side sheet wraps another team's item in this. */
export function CallProvider({ call, otherTeam, children }: { call: UiCaller; otherTeam: string | null; children: ReactNode }) {
  return <CallContext.Provider value={{ call, otherTeam }}>{children}</CallContext.Provider>;
}

export const useUiCall = () => useContext(CallContext);
