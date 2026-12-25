"use client";

import { numberSettings } from "@/columns/numbers/value";
import type { Column } from "@/lib/types";
import { GroupSummaryField } from "./group-summary-field";
import { NumberFormatFields } from "./number-format-fields";

export function NumbersSettings({ column, onChange }: { column: Column; onChange(settings: Record<string, unknown>): void }) {
  const s = numberSettings(column.settings);
  const set = (patch: Record<string, unknown>) => onChange({ ...column.settings, ...patch });
  return (
    <>
      <NumberFormatFields column={column} onChange={onChange} title="Format" />
      <GroupSummaryField value={s.summary} onChange={(summary) => set({ summary })} />
    </>
  );
}
