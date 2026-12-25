"use client";

import { type RollupFunction, rollupFunctionsFor } from "@tuesday/core/computed";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../../board-context";
import { computedSummaryKind } from "../summary";
import { SelectField, SettingsSection } from "./fields";
import { GroupSummaryField } from "./group-summary-field";
import { NumberFormatFields } from "./number-format-fields";

const FUNCTION_LABELS: Record<RollupFunction, string> = {
  sum: "Sum", avg: "Average", min: "Minimum", max: "Maximum", count: "Count",
  span: "Earliest to latest", days: "Total days", earliest: "Earliest", latest: "Latest",
};
const NONE = "none";

export function RollupSettings({ column, onChange }: { column: Column; onChange(settings: Record<string, unknown>): void }) {
  const api = useBoardApi();
  const s = column.settings;
  const source = api.subitemColumns.find((c) => c.id === s.sourceColumnId);
  const fns = source ? rollupFunctionsFor(source.type) : [];
  const fn = fns.includes(s.function as RollupFunction) ? (s.function as RollupFunction) : fns[0];
  const pickSource = (id: string) => {
    const next = api.subitemColumns.find((c) => c.id === id);
    if (!next) return;
    const allowed = rollupFunctionsFor(next.type);
    onChange({ ...s, sourceColumnId: next.id, function: allowed.includes(s.function as RollupFunction) ? s.function : allowed[0] });
  };
  return (
    <>
      <SettingsSection title="Rollup">
        {api.subitemColumns.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a subitem column first. A rollup sums up each item&apos;s subitems.</p>
        ) : (
          <>
            <SelectField
              label="Subitem column"
              value={source ? source.id : NONE}
              options={[...(source ? [] : [{ value: NONE, label: "Pick a column" }]), ...api.subitemColumns.map((c) => ({ value: c.id, label: c.title }))]}
              onChange={pickSource}
            />
            {source && fn ? (
              <SelectField label="Show" value={fn} options={fns.map((f) => ({ value: f, label: FUNCTION_LABELS[f] }))} onChange={(f) => onChange({ ...s, function: f })} />
            ) : null}
          </>
        )}
      </SettingsSection>
      {source && fn && fn !== "span" && fn !== "earliest" && fn !== "latest" ? (
        <>
          <NumberFormatFields column={column} onChange={onChange} />
          <GroupSummaryField value={computedSummaryKind(column)} onChange={(summary) => onChange({ ...s, summary })} />
        </>
      ) : null}
    </>
  );
}
