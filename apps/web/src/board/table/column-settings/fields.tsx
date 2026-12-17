"use client";

import { useId, type ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH, clampWidth } from "../layout";

export const SELECT_CLASS = "w-auto min-w-28";

export function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

export function ToggleField({ label, checked, onChange }: { label: string; checked: boolean; onChange(checked: boolean): void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      <Label htmlFor={id} className="font-normal">{label}</Label>
    </div>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange(value: T): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="font-normal">{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger id={id} className={SELECT_CLASS}><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

/** Saved on blur or Enter; out-of-range numbers are pulled into 80–600. */
export function WidthField({ width, onChange }: { width: number; onChange(width: number): void }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <Label htmlFor={id} className="font-normal">Width (px)</Label>
      <Input
        id={id}
        key={width}
        type="number"
        min={MIN_COLUMN_WIDTH}
        max={MAX_COLUMN_WIDTH}
        defaultValue={width}
        className="h-8 w-24 text-right tabular-nums"
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={(e) => {
          const n = Number(e.currentTarget.value);
          const next = Number.isFinite(n) && n > 0 ? clampWidth(n) : width;
          if (next !== width) onChange(next);
          else e.currentTarget.value = String(width);
        }}
      />
    </div>
  );
}
