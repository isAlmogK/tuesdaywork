"use client";

import { useId } from "react";
import { numberSettings } from "@/columns/numbers/value";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Column } from "@/lib/types";
import { SelectField, SettingsSection } from "./fields";

const DECIMAL_OPTIONS = [{ value: "auto", label: "Automatic" }, ...[0, 1, 2, 3, 4].map((n) => ({ value: String(n), label: String(n) }))];

/** Unit, unit position and decimals for Rollup and Formula number results. */
export function NumberFormatFields({ column, onChange, title = "Number format" }: { column: Column; onChange(settings: Record<string, unknown>): void; title?: string }) {
  const unitId = useId();
  const s = numberSettings(column.settings);
  const set = (patch: Record<string, unknown>) => onChange({ ...column.settings, ...patch });
  const setDecimals = (value: string) => {
    const { decimals: _previous, ...rest } = column.settings;
    onChange(value === "auto" ? rest : { ...rest, decimals: Number(value) });
  };
  return (
    <SettingsSection title={title}>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={unitId} className="font-normal">Unit</Label>
        <Input
          id={unitId}
          defaultValue={s.unit}
          maxLength={20}
          placeholder="$, h, kg"
          className="h-8 w-24"
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
          onBlur={(e) => {
            const unit = e.currentTarget.value.trim();
            if (unit !== s.unit) set({ unit });
          }}
        />
      </div>
      <SelectField
        label="Unit position"
        value={s.unitPosition}
        options={[{ value: "left", label: "Left ($5)" }, { value: "right", label: "Right (5 h)" }]}
        onChange={(unitPosition) => set({ unitPosition })}
      />
      <SelectField label="Decimals" value={s.decimals === null ? "auto" : String(s.decimals)} options={DECIMAL_OPTIONS} onChange={setDecimals} />
    </SettingsSection>
  );
}
