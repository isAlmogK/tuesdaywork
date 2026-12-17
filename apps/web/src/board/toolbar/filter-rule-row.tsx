"use client";

import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { displayName } from "@/columns/people/value";
import { LabelPill } from "@/columns/shared/label-pill";
import { readLabels, toggleId } from "@/columns/shared/labels";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Column, Member } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { OP_LABELS, needsValue, newRule, operatorsFor, withOp } from "../view/filter";
import type { FilterOp, FilterRule, FilterValue } from "../view/types";
import { SELECT_CLASS } from "./toolbar-button";

const PICK_TYPES = new Set(["status", "priority", "dropdown", "people"]);
const NUMBER_OPS = new Set<FilterOp>(["eq", "neq", "gt", "lt"]);

export function FilterRuleRow({ rule, columns, onChange, onRemove }: {
  rule: FilterRule; columns: Column[]; onChange(rule: FilterRule): void; onRemove(): void;
}) {
  const api = useBoardApi();
  const column = columns.find((c) => c.id === rule.columnId);
  return (
    <li className="flex flex-wrap items-start gap-1.5">
      <Select
        value={rule.columnId}
        onValueChange={(v) => {
          const next = columns.find((c) => c.id === v);
          if (next) onChange(newRule(next));
        }}
      >
        <SelectTrigger aria-label="Filter column" className={SELECT_CLASS}><SelectValue /></SelectTrigger>
        <SelectContent>
          {column ? null : <SelectItem value={rule.columnId}>Deleted column</SelectItem>}
          {columns.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
        </SelectContent>
      </Select>
      <Select value={rule.op} onValueChange={(v) => onChange(withOp(rule, v as FilterOp))}>
        <SelectTrigger aria-label="Filter operator" className={SELECT_CLASS}><SelectValue /></SelectTrigger>
        <SelectContent>
          {(column ? operatorsFor(column.type) : [rule.op]).map((op) => <SelectItem key={op} value={op}>{OP_LABELS[op]}</SelectItem>)}
        </SelectContent>
      </Select>
      {column && needsValue(rule.op) ? <ValueEditor column={column} rule={rule} members={api.members} onChange={(value) => onChange({ ...rule, value })} /> : null}
      <Button size="icon-sm" variant="ghost" aria-label="Remove filter" className="ml-auto" onClick={onRemove}>
        <XIcon />
      </Button>
    </li>
  );
}

function ValueEditor({ column, rule, members, onChange }: { column: Column; rule: FilterRule; members: Member[]; onChange(value: FilterValue): void }) {
  if (PICK_TYPES.has(column.type)) {
    const choices: { id: string; name: string; node: ReactNode }[] = column.type === "people"
      ? members.map((m) => ({ id: m.userId, name: displayName(m), node: <span className="truncate">{displayName(m)}</span> }))
      : readLabels(column.settings, column.type === "dropdown" ? "options" : "labels").map((l) => ({ id: l.id, name: l.name, node: <LabelPill label={l} /> }));
    const picked = Array.isArray(rule.value) ? rule.value : [];
    return (
      <div role="group" aria-label="Filter values" className="flex max-h-40 min-w-40 flex-1 flex-col gap-1 overflow-y-auto rounded-md border p-1.5">
        {choices.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm">
            <Checkbox checked={picked.includes(c.id)} aria-label={c.name} onCheckedChange={() => onChange(toggleId(picked, c.id))} />
            {c.node}
          </label>
        ))}
        {choices.length === 0 ? <span className="text-xs text-muted-foreground">Nothing to pick.</span> : null}
      </div>
    );
  }
  if (column.type === "date" || rule.op === "before" || rule.op === "after") {
    return <Input type="date" aria-label="Filter date" value={typeof rule.value === "string" ? rule.value : ""} onChange={(e) => onChange(e.target.value)} className="h-7 w-40" />;
  }
  if (column.type === "numbers" || NUMBER_OPS.has(rule.op)) {
    return (
      <Input
        type="number"
        aria-label="Filter number"
        defaultValue={typeof rule.value === "number" ? rule.value : ""}
        onChange={(e) => onChange(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : "")}
        className="h-7 w-28"
      />
    );
  }
  return <Input aria-label="Filter text" defaultValue={typeof rule.value === "string" ? rule.value : ""} onChange={(e) => onChange(e.target.value)} className="h-7 w-44" />;
}
