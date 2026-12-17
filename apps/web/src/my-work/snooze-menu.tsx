"use client";

import { AlarmClockIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SnoozePreset } from "./use-my-work";

export const SNOOZE_CHOICES: { preset: SnoozePreset; label: string }[] = [
  { preset: "later_today", label: "Later today" },
  { preset: "tomorrow", label: "Tomorrow" },
  { preset: "next_week", label: "Next week" },
];

export function SnoozeMenu({ onSnooze, open, onOpenChange, label = "Snooze", className }: {
  onSnooze(p: SnoozePreset): void; open?: boolean; onOpenChange?(open: boolean): void; label?: string;
  /** Sizes the trigger (My Work's rows make it 44px on touch). */
  className?: string;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      {/* The alarm clock has no column title, so a tooltip names it. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={label} className={className}><AlarmClockIcon /></Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Snooze</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end">
        {SNOOZE_CHOICES.map((c) => <DropdownMenuItem key={c.preset} onSelect={() => onSnooze(c.preset)}>{c.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
