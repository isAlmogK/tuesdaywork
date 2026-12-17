"use client";

import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { EMPTY_SELECTION, type Selection } from "./table/selection";

interface SelectionApi { selection: Selection; set(next: Selection): void; clear(): void }

const SelectionContext = createContext<SelectionApi | null>(null);

/**
 * The table's checked rows, shared by the table (checkboxes, keys, the row menu) and the bulk bar. BoardView mounts it
 * around the Table view only, keyed by board, so leaving the view or the board forgets the selection.
 */
export function SelectionProvider({ children }: { children: ReactNode }) {
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const clear = useCallback(() => setSelection((s) => (s.ids.size === 0 && s.anchor === null ? s : EMPTY_SELECTION)), []);
  const value = useMemo<SelectionApi>(() => ({ selection, set: setSelection, clear }), [selection, clear]);
  return <SelectionContext value={value}>{children}</SelectionContext>;
}

export function useSelection(): SelectionApi {
  const api = use(SelectionContext);
  if (!api) throw new Error("useSelection must be used inside SelectionProvider");
  return api;
}
