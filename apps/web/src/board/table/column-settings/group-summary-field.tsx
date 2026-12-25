"use client";

import type { NumberSummary } from "@/columns/numbers/value";
import { SelectField, SettingsSection } from "./fields";

const SUMMARY_OPTIONS: { value: NumberSummary; label: string }[] = [
  { value: "sum", label: "Sum" }, { value: "avg", label: "Average" }, { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" }, { value: "count", label: "Count" }, { value: "none", label: "Nothing" },
];

/** What the line under each group shows for a column of numbers (Numbers, and Formula and Rollup number results). */
export function GroupSummaryField({ value, onChange }: { value: NumberSummary; onChange(summary: NumberSummary): void }) {
  return (
    <SettingsSection title="Group summary">
      <SelectField label="Show" value={value} options={SUMMARY_OPTIONS} onChange={onChange} />
    </SettingsSection>
  );
}
