"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fromIso, toIsoDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import { CellText } from "../shared/cell-text";
import { PopoverEditor } from "../shared/popover-editor";
import type { CellProps, ColumnUi, EditorProps } from "../types";
import { dateSettings, formatDateValue, isOverdue, parseDateValue, type DateValue } from "./value";

function DateCell({ value, column, item, ctx }: CellProps<DateValue>) {
  if (!value) return <CellText />;
  const settings = dateSettings(column.settings);
  const overdue = settings.highlightOverdue && isOverdue(value, toIsoDay(new Date()), ctx.isDone(item));
  return (
    // Overdue is red, plus cues that aren't colour: a dotted underline (its tooltip says "Overdue") and the word for
    // screen readers.
    <CellText className={cn("tabular-nums", overdue && "font-medium text-destructive underline decoration-dotted underline-offset-4")} title={overdue ? "Overdue" : undefined}>
      {overdue ? <span className="sr-only">Overdue: </span> : null}
      {formatDateValue(value, new Date(), settings.includeTime)}
    </CellText>
  );
}

function DateEditor({ value, column, onCommit, onCancel }: EditorProps<DateValue>) {
  const id = useId();
  const { includeTime } = dateSettings(column.settings);
  const [date, setDate] = useState(value?.date ?? "");
  const [time, setTime] = useState(value?.time ?? "");
  const [month, setMonth] = useState(() => (value ? fromIso(value.date) : new Date()));
  const [error, setError] = useState<string | null>(null);
  const save = () => {
    const result = parseDateValue(date, time);
    if (result.ok) onCommit(result.value);
    else setError(result.error);
  };
  // Without a time, a day is the whole edit: it saves and closes. With one, the day waits for the time, and closing
  // the picker (or Enter in the time field) saves.
  const pickDay = (day: string) => {
    if (!includeTime) return onCommit({ date: day });
    setDate(day);
    setMonth(fromIso(day));
    setError(null);
  };
  return (
    <PopoverEditor
      className="w-auto p-3"
      onClose={(cancelled) => {
        const result = parseDateValue(date, time);
        // Closing with nothing changed saves nothing.
        const changed = result.ok && (result.value?.date !== value?.date || result.value?.time !== value?.time);
        if (!cancelled && includeTime && changed) onCommit(result.ok ? result.value : null);
        else onCancel();
      }}
    >
      <Calendar
        mode="single"
        month={month}
        onMonthChange={setMonth}
        selected={date ? fromIso(date) : undefined}
        // The clicked day, not `next`: clicking the picked day again would otherwise unpick it.
        onSelect={(_next, day) => pickDay(toIsoDay(day))}
        // The shared Calendar leaves `selected` unstyled for the range mode; a single pick is a filled circle.
        classNames={{ selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary" }}
        autoFocus
      />
      {includeTime ? (
        <form className="mt-2 space-y-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Label htmlFor={`${id}-time`}>Time (optional)</Label>
          <Input id={`${id}-time`} type="time" value={time} onChange={(e) => { setTime(e.target.value); setError(null); }} />
        </form>
      ) : null}
      {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
      <div className="mt-2 flex justify-between">
        <Button type="button" size="xs" variant="ghost" onClick={() => onCommit(null)}>Clear</Button>
        <Button type="button" size="xs" variant="outline" onClick={() => pickDay(toIsoDay(new Date()))}>Today</Button>
      </div>
    </PopoverEditor>
  );
}

export const date: ColumnUi<DateValue> = {
  Cell: DateCell,
  Editor: DateEditor,
  sortValue: (value) => (value ? `${value.date} ${value.time ?? "00:00"}` : null),
};
