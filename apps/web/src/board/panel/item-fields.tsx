"use client";

import { Fragment, useEffect, useState } from "react";
import { isReadOnlyColumn } from "@/columns/meta";
import { uiFor } from "@/columns/registry";
import { Button } from "@/components/ui/button";
import type { Column, Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { isTempId, sameValue } from "../items-store";
import { foldFields, isEmptyValue } from "./fold-fields";

const allKey = (boardId: string) => `tuesday:panel-fields:${boardId}`;

/** Each board's "show all" choice as last read or set in this tab. */
const allSeen = new Map<string, boolean>();

export function ItemFields({ item, columns }: { item: Item; columns: Column[] }) {
  const api = useBoardApi();
  const boardId = api.board.id;
  const [editing, setEditing] = useState<string | null>(null);
  // "Show all" is remembered per board. Read after mount: the server render has no localStorage.
  // Kept in memory as well, so the next item's panel opens as the last one was instead of folding and then unfolding.
  const [all, setAll] = useState(() => allSeen.get(boardId) ?? false);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(allKey(boardId)) === "all";
      allSeen.set(boardId, saved);
      setAll(saved);
    } catch { /* private mode: folded */ }
  }, [boardId]);
  // A field edited here stays in view, so clearing it doesn't make it vanish from under the pointer.
  const [touched, setTouched] = useState<string[]>([]);
  const { shown, folded } = foldFields(columns, item.values);
  const visible = all ? columns : columns.filter((c) => shown.includes(c) || touched.includes(c.id));
  const hidden = folded.filter((c) => !visible.includes(c));
  const toggleAll = () => {
    const next = !all;
    setAll(next);
    allSeen.set(boardId, next);
    try {
      if (next) window.localStorage.setItem(allKey(boardId), "all");
      else window.localStorage.removeItem(allKey(boardId));
    } catch { /* private mode: not remembered */ }
  };
  return (
    <>
      {/* Below sm the fields stack: the title in text-xs above its value (4px), each value row 44px. */}
      <dl className="grid grid-cols-1 gap-x-3 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[9rem_1fr]">
        {visible.map((column) => {
          const ui = uiFor(column.type);
          const value = item.values[column.id];
          const empty = isEmptyValue(value);
          const readOnly = !ui || isTempId(item.id) || isReadOnlyColumn(column);
          const commit = (next: unknown) => {
            setEditing(null);
            if (!sameValue(next, value)) api.updateItem(item.id, { values: { [column.id]: next } });
          };
          const activate = () => {
            if (readOnly || !ui) return;
            setTouched((t) => (t.includes(column.id) ? t : [...t, column.id]));
            if (ui.toggle) commit(ui.toggle(value));
            else setEditing(column.id);
          };
          const cell = ui ? <ui.Cell value={value} column={column} item={item} ctx={api.cellContext} /> : null;
          // A set status or priority is a pill, not a full-width band; an empty one keeps the full-width hover target.
          const pill = !empty && (column.type === "status" || column.type === "priority");
          return (
            <Fragment key={column.id}>
              <dt className="flex h-10 items-center truncate text-muted-foreground max-sm:h-auto max-sm:pt-2 max-sm:text-xs max-sm:first:pt-0">{column.title}</dt>
              <dd
                data-column={column.title}
                // A set field is named by its value; only an empty one needs a name of its own.
                aria-label={empty ? `${column.title}, empty` : undefined}
                role={readOnly ? undefined : "button"}
                tabIndex={readOnly ? undefined : 0}
                className="relative flex h-10 min-w-0 items-center rounded-md border border-transparent hover:border-border focus-visible:border-ring max-sm:h-11"
                onClick={() => {
                  if (editing !== column.id) activate();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && e.target === e.currentTarget && editing !== column.id) {
                    e.preventDefault();
                    activate();
                  }
                }}
              >
                {pill ? <div className="flex h-7 w-fit min-w-24 max-w-full overflow-hidden rounded-sm">{cell}</div> : cell}
                {editing === column.id && ui?.Editor ? (
                  <ui.Editor value={value} column={column} item={item} ctx={api.cellContext} onCommit={commit} onCancel={() => setEditing(null)} />
                ) : null}
              </dd>
            </Fragment>
          );
        })}
      </dl>
      {folded.length > 0 && (all || hidden.length > 0) ? (
        <Button variant="ghost" size="sm" className="mb-2 ml-4" onClick={toggleAll}>
          {all ? "Show fewer fields" : `Show ${hidden.length} more ${hidden.length === 1 ? "field" : "fields"}`}
        </Button>
      ) : null}
    </>
  );
}
