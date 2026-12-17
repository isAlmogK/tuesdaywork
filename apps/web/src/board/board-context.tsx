"use client";

import { createContext, use, type ReactNode } from "react";
import type { BoardApi } from "./use-board";

const BoardContext = createContext<BoardApi | null>(null);

export function BoardProvider({ value, children }: { value: BoardApi; children: ReactNode }) {
  return <BoardContext value={value}>{children}</BoardContext>;
}

export function useBoardApi(): BoardApi {
  const api = use(BoardContext);
  if (!api) throw new Error("useBoardApi must be used inside BoardProvider");
  return api;
}
