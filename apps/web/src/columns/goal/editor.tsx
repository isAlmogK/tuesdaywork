"use client";

import type { GoalValue } from "@tuesday/core";
import { PopoverEditor } from "../shared/popover-editor";
import type { EditorProps } from "../types";
import { goalErrors } from "./draft";
import { GoalForm } from "./goal-form";
import { goalKey } from "./value";

/** A Goal cell's editor: how the goal is measured (GoalForm) in a popover anchored to the cell. */
export function GoalEditor({ value, column, item, ctx, onCommit, onCancel }: EditorProps<GoalValue>) {
  return (
    <PopoverEditor onClose={() => onCancel()} className="max-h-(--radix-popover-content-available-height) w-96 max-w-[calc(100vw-2rem)] overflow-y-auto p-3">
      <GoalForm
        value={value}
        target={column.scope === "subitem"}
        progress={ctx.goals.get(goalKey(item.id, column.id))}
        submitLabel={value ? "Save" : "Connect"}
        onSave={async (next, changed) => {
          if (changed) {
            const failure = await ctx.saveValue(item, column.id, next);
            if (failure) return goalErrors(failure, column.id);
          }
          onCancel();
          return null;
        }}
        onClear={() => onCommit(null)}
      />
    </PopoverEditor>
  );
}
