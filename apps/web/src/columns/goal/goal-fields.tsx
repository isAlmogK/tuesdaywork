"use client";

import { CheckIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUiCall } from "@/lib/call-context";
import type { Column, Item } from "@/lib/types";
import { LabelPill } from "../shared/label-pill";
import { readLabels, toggleId, type Label as LabelValue } from "../shared/labels";
import type { GoalDraft } from "./draft";

export const STATUSES = [
  { value: "auto", label: "Automatic" }, { value: "on_track", label: "On track" }, { value: "behind", label: "Behind" },
  { value: "achieved", label: "Achieved" }, { value: "dropped", label: "Dropped" },
] as const;
// Radix Select items can't have an empty value.
export const ANY = "__any";

const choicesOf = (col: Column): LabelValue[] => readLabels(col.settings, col.type === "dropdown" ? "options" : "labels");

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1.5" data-goal-field>
      <Label id={`${id}-label`} htmlFor={id}>{label}</Label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

/** Narrow by (or, for one item, Done when): a Status, Priority, Dropdown or Checkbox column, then its values as pills. */
export function WhereField({ id, label, anyLabel, error, columns, draft, set }: {
  id: string; label: string; anyLabel: string; error?: string; columns: Column[];
  draft: Pick<GoalDraft, "whereColumnId" | "whereValues">; set(patch: Partial<GoalDraft>): void;
}) {
  const chosen = columns.find((c) => c.id === draft.whereColumnId);
  return (
    <Field id={id} label={label} error={error}>
      <Select value={draft.whereColumnId || ANY} onValueChange={(v) => {
        const col = columns.find((c) => c.id === v);
        set({ whereColumnId: col?.id ?? "", whereType: col ? (col.type === "checkbox" ? "checkbox" : "labels") : "", whereValues: [] });
      }}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{anyLabel}</SelectItem>
          {columns.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
          {draft.whereColumnId && !chosen ? <SelectItem value={draft.whereColumnId}>A deleted column</SelectItem> : null}
        </SelectContent>
      </Select>
      {chosen?.type === "checkbox" ? <p className="text-xs text-muted-foreground">Counts items where {chosen.title} is checked.</p> : null}
      {chosen && chosen.type !== "checkbox" ? (
        <ul aria-label={`${chosen.title} values`} className="flex flex-wrap gap-1">
          {choicesOf(chosen).map((l) => {
            const on = draft.whereValues.includes(l.id);
            return (
              <li key={l.id}>
                <button type="button" aria-pressed={on} className="flex items-center gap-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => set({ whereValues: toggleId(draft.whereValues, l.id) })}>
                  <LabelPill label={l} className={on ? undefined : "opacity-60"} />
                  {on ? <CheckIcon aria-hidden className="size-3.5" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </Field>
  );
}

/** One item's goal: search items by name (on the chosen board, if any), or show the one picked. */
export function ItemField({ id, error, boardId, itemId, pickedName, onPick, onChange }: {
  id: string; error?: string; boardId: string; itemId: string; pickedName: string | null;
  onPick(item: Item): void; onChange(): void;
}) {
  const { call } = useUiCall();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Item[]>([]);
  const searching = !itemId;

  useEffect(() => {
    const q = query.trim();
    if (!searching || !q) return setFound([]);
    const timer = setTimeout(() => {
      void call("items.search", { query: q, limit: 20, ...(boardId ? { boardId } : {}) }).then((res) => { if (res.ok) setFound(res.data.items); });
    }, 200);
    return () => clearTimeout(timer);
  }, [query, searching, boardId, call]);

  return (
    <Field id={id} label="Item" error={error}>
      {itemId ? (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm">{pickedName ?? "The chosen item"}</span>
          <Button type="button" size="xs" variant="outline" onClick={onChange}>Change item</Button>
        </div>
      ) : (
        <>
          <Input id={id} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search items by name"
            onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }} />
          {found.length ? (
            <ul className="max-h-40 overflow-y-auto">
              {found.map((r) => (
                <li key={r.id}>
                  <button type="button" className="w-full truncate rounded-sm px-2 py-1 text-left text-sm outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => { onPick(r); setQuery(""); }}>
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : query.trim() ? <p className="text-xs text-muted-foreground">No items match.</p> : null}
        </>
      )}
    </Field>
  );
}

/** The unit and which side of the number it goes on. */
export function UnitField({ id, error, draft, set }: {
  id: string; error?: string; draft: Pick<GoalDraft, "unit" | "unitPosition">; set(patch: Partial<GoalDraft>): void;
}) {
  return (
    <Field id={id} label="Unit" error={error}>
      <div className="flex gap-2">
        <Input id={id} className="min-w-0 flex-1" placeholder="$, h, km" value={draft.unit} onChange={(e) => {
          const unit = e.target.value;
          // A currency sign goes before the number unless the person already chose a side.
          set({ unit, ...(draft.unit === "" && /^[$€£¥₪₹]/.test(unit) ? { unitPosition: "left" as const } : {}) });
        }} />
        <Select value={draft.unitPosition} onValueChange={(v) => set({ unitPosition: v === "left" ? "left" : "right" })}>
          <SelectTrigger aria-label="Where the unit goes" className="w-40 shrink-0"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="left">Before the number</SelectItem>
            <SelectItem value="right">After the number</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Field>
  );
}

export function StatusField({ id, status, set }: { id: string; status: GoalDraft["status"]; set(patch: Partial<GoalDraft>): void }) {
  return (
    <Field id={id} label="Status">
      <Select value={status || "auto"} onValueChange={(v) => set({ status: v === "auto" ? "" : (v as GoalDraft["status"]) })}>
        <SelectTrigger id={id}><SelectValue /></SelectTrigger>
        <SelectContent>{STATUSES.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  );
}
