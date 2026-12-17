"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Column } from "@/lib/types";
import { uiCallAs } from "@/server/ui-call";

type BoardRef = { id: string; teamId: string };

export interface BoardColumns {
  /** The board's columns: null while they load, or when they failed (the row still adds by name). Reads only, so
   *  it is safe while rendering. */
  get(board: BoardRef): Column[] | null;
  /** Asks boards.get (as the board's team), once per board per visit. Only from an effect or a handler: a Server
   *  Function called while rendering throws when the page renders on the server. */
  request(board: BoardRef): void;
}

/** Board columns for the add rows: from My Work's boards when known, else loaded on request. */
export function useBoardColumns(known: { id: string; columns: Column[] }[]): BoardColumns {
  const [loaded, setLoaded] = useState<Record<string, Column[]>>({});
  const asked = useRef(new Set<string>());
  const byId = useMemo(() => new Map(known.map((b) => [b.id, b.columns])), [known]);
  const request = useCallback((board: BoardRef) => {
    if (asked.current.has(board.id)) return;
    asked.current.add(board.id);
    void uiCallAs(board.teamId, "boards.get", { boardId: board.id }).then((res) => {
      if (res.ok) setLoaded((m) => ({ ...m, [board.id]: res.data.columns as Column[] }));
    });
  }, []);
  const get = useCallback((board: BoardRef) => byId.get(board.id) ?? loaded[board.id] ?? null, [byId, loaded]);
  return useMemo(() => ({ get, request }), [get, request]);
}

/** One add row's board columns. A board My Work doesn't have is asked for after the render, in an effect. */
export function useColumnsOf(columns: BoardColumns, board: BoardRef | undefined): Column[] | null {
  const cols = board ? columns.get(board) : null;
  const { request } = columns;
  const id = board?.id;
  const teamId = board?.teamId;
  useEffect(() => {
    if (id && teamId && !cols) request({ id, teamId });
  }, [request, id, teamId, cols]);
  return cols;
}
