"use client";

import { useRef } from "react";
import { myWorkRank, nextMyWorkRank } from "@/columns/date/my-work-rank";
import { COLUMN_META, isKnownColumnType } from "@/columns/meta";
import { ratingMax } from "@/columns/rating/value";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Column } from "@/lib/types";
import { useBoardApi } from "../../board-context";
import { widthOf } from "../layout";
import { SelectField, SettingsSection, ToggleField, WidthField } from "./fields";
import { LabelSettings } from "./label-settings";
import { FormulaSettings } from "./formula-settings";
import { NumbersSettings } from "./numbers-settings";
import { RollupSettings } from "./rollup-settings";

type OnChange = (settings: Record<string, unknown>) => void;

const RATING_OPTIONS = [5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: `${n} stars` }));

/** Date and Timeline: whether My Work reads this column's dates. On puts it last in the board's order. */
function CountsForMyWork({ column, set }: { column: Column; set(patch: Record<string, unknown>): void }) {
  const { board } = useBoardApi();
  const on = myWorkRank(column) !== null;
  return (
    <div className="space-y-1">
      <ToggleField label="Counts for My Work" checked={on}
        onChange={(next) => set({ myWorkDateRank: next ? nextMyWorkRank(board.columns.filter((c) => c.scope === column.scope)) : null })} />
      <p className="pl-6 text-xs text-muted-foreground">
        My Work dates items by the first counted column that has a date. With none counted, it uses the first Date
        column, then the Timeline.
        {/* The Boards tab dialog lists item columns only; subitem columns go in the order they were counted. */}
        {column.scope === "item" ? " Change the order from the board's menu on My Work's Boards tab." : " Counted columns are read in the order you turned them on."}
      </p>
    </div>
  );
}

function TypeSettings({ column, onChange, onDragging }: { column: Column; onChange: OnChange; onDragging(dragging: boolean): void }) {
  const s = column.settings;
  const set = (patch: Record<string, unknown>) => onChange({ ...s, ...patch });
  switch (column.type) {
    case "status":
    case "priority":
      return <LabelSettings column={column} settingsKey="labels" withDone={column.type === "status"} withHold={column.type === "status"} onChange={onChange} onDragging={onDragging} />;
    case "dropdown":
      return (
        <>
          <LabelSettings column={column} settingsKey="options" withDone={false} onChange={onChange} onDragging={onDragging} />
          <SettingsSection title="Values">
            <ToggleField label="Allow several options" checked={s.multiple !== false} onChange={(multiple) => set({ multiple })} />
          </SettingsSection>
        </>
      );
    case "numbers":
      return <NumbersSettings column={column} onChange={onChange} />;
    case "date":
      return (
        <SettingsSection title="Date">
          <ToggleField label="Include a time" checked={s.includeTime === true} onChange={(includeTime) => set({ includeTime })} />
          <ToggleField label="Show overdue dates in red" checked={s.highlightOverdue !== false} onChange={(highlightOverdue) => set({ highlightOverdue })} />
          <CountsForMyWork column={column} set={set} />
        </SettingsSection>
      );
    case "people":
      return (
        <SettingsSection title="Values">
          <ToggleField label="Allow several people" checked={s.multiple !== false} onChange={(multiple) => set({ multiple })} />
          <ToggleField label="Counts for My Work" checked={s.countsForMyWork !== false} onChange={(countsForMyWork) => set({ countsForMyWork })} />
          <ToggleField
            label={`Assign new ${column.scope === "subitem" ? "subitems" : "items"} to the person who creates them`}
            checked={s.defaultToCreator === true} onChange={(defaultToCreator) => set({ defaultToCreator })}
          />
        </SettingsSection>
      );
    case "rating":
      return (
        <SettingsSection title="Stars">
          <SelectField label="Maximum" value={String(ratingMax(s))} options={RATING_OPTIONS} onChange={(max) => set({ max: Number(max) })} />
        </SettingsSection>
      );
    case "timeline":
      return (
        <SettingsSection title="Timeline">
          <ToggleField label="Show the duration" checked={s.showDuration === true} onChange={(showDuration) => set({ showDuration })} />
          <CountsForMyWork column={column} set={set} />
        </SettingsSection>
      );
    case "rollup":
      return <RollupSettings column={column} onChange={onChange} />;
    case "formula":
      return <FormulaSettings column={column} onChange={onChange} />;
    default:
      return null;
  }
}

export function ColumnSettingsDialog({ column, open, onOpenChange }: { column: Column; open: boolean; onOpenChange(open: boolean): void }) {
  const api = useBoardApi();
  const save: OnChange = (settings) => void api.updateColumn(column.id, { settings });
  const typeLabel = isKnownColumnType(column.type) ? COLUMN_META[column.type].label : column.type;
  // While an option is dragged with the keyboard, Escape cancels the drag and leaves the dialog open.
  const dragging = useRef(false);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl" onEscapeKeyDown={(e) => { if (dragging.current) e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle>{column.title} settings</DialogTitle>
          <DialogDescription>{typeLabel} column. Changes apply to everyone on this board.</DialogDescription>
        </DialogHeader>
        {/* The header stays put; the settings scroll inside the dialog. px-1 keeps focus rings clear of the scroll edge. */}
        <div className="-mx-1 max-h-[70vh] space-y-6 overflow-y-auto px-1">
          {column.settings.readOnly === true && (
            <SettingsSection title="Editing">
              <p className="text-sm text-muted-foreground">
                This column was imported from another tool
                {typeof column.settings.importedType === "string" ? ` (${column.settings.importedType})` : ""} as read-only text.
              </p>
              {/* The whole settings go back (as with width) so settingsPatch doesn't clear the other keys. */}
              <Button size="sm" variant="outline" onClick={() => save({ ...column.settings, readOnly: false })}>Make editable</Button>
            </SettingsSection>
          )}
          <TypeSettings column={column} onChange={save} onDragging={(d) => { dragging.current = d; }} />
          <SettingsSection title="Layout">
            <WidthField width={widthOf(column)} onChange={(width) => save({ ...column.settings, width })} />
          </SettingsSection>
        </div>
      </DialogContent>
    </Dialog>
  );
}
