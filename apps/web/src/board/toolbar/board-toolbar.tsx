"use client";

import { PlusIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { ShortcutsButton, type Shortcut } from "@/components/shell/shortcuts-button";
import { Button } from "@/components/ui/button";
import { isDefaultView } from "../view/codec";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { FilterMenu } from "./filter-menu";
import { GroupByMenu } from "./group-by-menu";
import { HideColumnsMenu } from "./hide-columns-menu";
import { PersonFilter } from "./person-filter";
import { SearchBox } from "./search-box";
import { SortMenu } from "./sort-menu";

/**
 * New item (the board's one primary button), then the view controls as text buttons; shortcuts (the table's) at the
 * end. `viewControls` take the place of Hide and Group by in views they don't apply to (the Calendar's Date column,
 * the Timeline's column and Group by).
 */
export function BoardToolbar({ onNewItem, canAddItem, shortcuts, viewControls }: { onNewItem(): void; canAddItem: boolean; shortcuts?: Shortcut[]; viewControls?: ReactNode }) {
  const { view, setView } = useView();
  return (
    <div role="toolbar" aria-label="View controls" className="flex h-11 shrink-0 items-center gap-1 overflow-x-auto border-b px-4 md:px-8">
      <Button size="sm" className="mr-2" disabled={!canAddItem} onClick={onNewItem}>
        <PlusIcon /> New item
      </Button>
      <SearchBox />
      <PersonFilter />
      <FilterMenu />
      <SortMenu />
      {viewControls ?? (
        <>
          <HideColumnsMenu />
          <GroupByMenu />
        </>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {isDefaultView(view) ? null : (
          <Button size="sm" variant="ghost" onClick={() => setView(EMPTY_VIEW)}>
            <XIcon /> Clear view
          </Button>
        )}
        {shortcuts ? <ShortcutsButton shortcuts={shortcuts} /> : null}
      </div>
    </div>
  );
}
