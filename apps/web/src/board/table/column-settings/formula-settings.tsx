"use client";

import { FORMULA_FUNCTIONS, MAX_FORMULA_LENGTH, checkFormula, displayFormula } from "@tuesday/core/computed";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../../board-context";
import { computedSummaryKind } from "../summary";
import { SettingsSection } from "./fields";
import { GroupSummaryField } from "./group-summary-field";
import { NumberFormatFields } from "./number-format-fields";

export function FormulaSettings({ column, onChange }: { column: Column; onChange(settings: Record<string, unknown>): void }) {
  const api = useBoardApi();
  const id = useId();
  const board = [...api.itemColumns, ...api.subitemColumns];
  const stored = typeof column.settings.expression === "string" ? column.settings.expression : "";
  const [text, setText] = useState(() => displayFormula(stored, board));
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    // Checked here too, so the error shows under the box and the board stores ids (as the server does).
    const checked = checkFormula(text, { id: column.id, scope: column.scope }, board);
    if (!checked.ok) return setError(checked.error);
    setError(null);
    if (checked.expression !== stored) onChange({ ...column.settings, expression: checked.expression });
  };
  return (
    <>
      <SettingsSection title="Formula">
        <Label htmlFor={id} className="font-normal">Expression</Label>
        <Textarea
          id={id}
          value={text}
          maxLength={MAX_FORMULA_LENGTH}
          rows={3}
          spellCheck={false}
          placeholder="{Cost} * 12"
          className="font-mono text-sm"
          aria-invalid={error !== null}
          aria-describedby={`${id}-help`}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save(); }}
        />
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
        <p id={`${id}-help`} className="text-xs text-muted-foreground">
          Columns in braces, like {"{Cost}"} or {"{Timeline#Start}"}. Functions: {FORMULA_FUNCTIONS.join(", ")}.
        </p>
        <div className="flex justify-end">
          <Button size="sm" onClick={save}>Save formula</Button>
        </div>
      </SettingsSection>
      <NumberFormatFields column={column} onChange={onChange} />
      <GroupSummaryField value={computedSummaryKind(column)} onChange={(summary) => onChange({ ...column.settings, summary })} />
    </>
  );
}
