"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { firstStatusColumn } from "@/columns/progress/rollup";
import { LabelPill } from "@/columns/shared/label-pill";
import { readLabels } from "@/columns/shared/labels";
import type { Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { openItem } from "../url-actions";

export function PanelSubitems({ item }: { item: Item }) {
  const api = useBoardApi();
  const [draft, setDraft] = useState("");
  const subitems = api.cellContext.subitemsOf(item.id);
  const status = firstStatusColumn(api.subitemColumns);
  const labels = status ? readLabels(status.settings) : [];

  return (
    <section aria-label="Subitems" className="border-t px-4 py-3">
      <h3 className="mb-2 text-sm font-medium">
        Subitems <span className="text-muted-foreground">{subitems.length}</span>
      </h3>
      <ul className="space-y-0.5">
        {subitems.map((sub) => (
          <li key={sub.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1 hover:bg-accent">
            <button type="button" className="min-w-0 truncate text-left text-sm" onClick={() => openItem(sub.id)}>{sub.name}</button>
            {status ? <LabelPill label={labels.find((l) => l.id === sub.values[status.id])} /> : null}
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = draft.trim();
          if (!name) return;
          void api.createItem({ groupId: item.groupId, name, parentId: item.id });
          setDraft("");
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Add a subitem" aria-label="Add a subitem" className="mt-2 h-8" />
      </form>
    </section>
  );
}
