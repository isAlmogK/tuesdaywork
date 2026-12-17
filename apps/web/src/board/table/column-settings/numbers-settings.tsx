"use client";

import { numberSettings, type NumberSummary } from "@/columns/numbers/value";
import type { Column } from "@/lib/types";
import { SelectField, SettingsSection } from "./fields";
import { NumberFormatFields } from "./number-format-fields";

const SUMMARY_OPTIONS: { value: NumberSummary; label: string }[] = [
  { value: "sum", label: "Sum" }, { value: "avg", label: "Average" }, { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" }, { value: "count", label: "Count" }, { value: "none", label: "Nothing" },
];

export function NumbersSettings({ column, onChange }: { column: Column; onChange(settings: Record<string, unknown>): void }) {
  const s = numberSettings(column.settings);
  const set = (patch: Record<string, unknown>) => onChange({ ...column.settings, ...patch });
  return (
    <>
      <NumberFormatFields column={column} onChange={onChange} title="Format" />
      <SettingsSection title="Group summary">
        <SelectField label="Show" value={s.summary} options={SUMMARY_OPTIONS} onChange={(summary) => set({ summary })} />
      </SettingsSection>
    </>
  );
}
