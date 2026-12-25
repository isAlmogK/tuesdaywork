"use client";

import { useCallback, useRef } from "react";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../board-context";

/** What a Goal column made for you is called. */
export const GOAL_COLUMN = { type: "goal", title: "Progress" } as const;

/** The board's first subitem Goal column (its targets' values), and `ensure`, which makes "Progress" when there is none. */
export function useTargetColumn(): { column: Column | undefined; ensure(): Promise<Column | null> } {
  const { subitemColumns, createColumn } = useBoardApi();
  const column = subitemColumns.find((c) => c.type === "goal");
  // One "Progress" for targets, even when two targets ask for it at once.
  const making = useRef<Promise<Column | null> | null>(null);
  const latest = useRef(column);
  latest.current = column;
  const ensure = useCallback(async () => {
    if (latest.current) return latest.current;
    making.current ??= createColumn({ scope: "subitem", ...GOAL_COLUMN }).finally(() => {
      making.current = null;
    });
    return making.current;
  }, [createColumn]);
  return { column, ensure };
}
