"use client";

import { CalendarIcon, type LucideIcon } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDateValue } from "@/columns/date/value";
import { fromIso, toIsoDay } from "@/lib/days";

/**
 * A due date as a button that opens a calendar: a day picks and closes, Clear removes it. `value` is a day
 * (YYYY-MM-DD) or "". `empty` is the button's words without a date. Extra props go to the button.
 */
export function DuePick({ value, onChange, empty = "No due date", icon: Icon = CalendarIcon, ...props }: {
  value: string; onChange(day: string): void; empty?: string; icon?: LucideIcon;
} & Omit<ComponentProps<typeof Button>, "value" | "onChange">) {
  const [open, setOpen] = useState(false);
  const pick = (day: string) => {
    onChange(day);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" {...props}>
          <Icon aria-hidden className="text-muted-foreground" />
          <span className="min-w-0 truncate tabular-nums">{value ? formatDateValue({ date: value }, new Date(), false) : empty}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3">
        <Calendar
          mode="single"
          defaultMonth={value ? fromIso(value) : new Date()}
          selected={value ? fromIso(value) : undefined}
          // The clicked day, not `next`: clicking the picked day again would otherwise unpick it.
          onSelect={(_next, day) => pick(toIsoDay(day))}
          classNames={{ selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary" }}
          autoFocus
        />
        {value ? (
          <div className="mt-2 flex">
            <Button type="button" size="xs" variant="ghost" onClick={() => pick("")}>Clear</Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
