"use client";

import type { GoalValue } from "@tuesday/core";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { firstStatusColumn } from "@/columns/progress/rollup";
import { LabelPill } from "@/columns/shared/label-pill";
import { readLabels } from "@/columns/shared/labels";
import type { Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { GoalTargets } from "../goals/goal-targets";
import { openItem } from "../url-actions";
import { isGoalsBoard } from "../url-state";

const SUBITEMS = { title: "Subitems", add: "Add a subitem" };
const STEPS = { title: "Steps", add: "Add a step" };
const TARGETS = { title: "Targets", add: "Add a target" };

/**
 * The item's subitems, with a field to add one. On a goals board a goal's subitems are what it is measured by: "Steps"
 * for a goal measured by its own steps, "Targets" (each with its progress, GoalTargets) for one measured by its own
 * targets, and no section for any other
 * goal (unless it already has subitems, which stay in reach).
 */
export function PanelSubitems({ item }: { item: Item }) {
  const api = useBoardApi();
  const [draft, setDraft] = useState("");
  const subitems = api.cellContext.subitemsOf(item.id);
  const status = firstStatusColumn(api.subitemColumns);
  const labels = status ? readLabels(status.settings) : [];
  const goalColumn = isGoalsBoard(api.board.views) ? api.itemColumns.find((c) => c.type === "goal") : undefined;
  const kind = goalColumn ? (item.values[goalColumn.id] as GoalValue | null | undefined)?.measure.kind : undefined;
  const words = kind === "subitems" ? STEPS : kind === "targets" ? TARGETS : SUBITEMS;
  if (isGoalsBoard(api.board.views) && words === SUBITEMS && subitems.length === 0) return null;

  return (
    <section aria-label={words.title} className="border-t px-4 py-3">
      <h3 className="mb-2 text-sm font-medium">
        {words.title} <span className="text-muted-foreground">{subitems.length}</span>
      </h3>
      {words === TARGETS ? <GoalTargets goal={item} targets={subitems} /> : (
        <>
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
            <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={words.add} aria-label={words.add} className="mt-2 h-8" />
          </form>
        </>
      )}
    </section>
  );
}
