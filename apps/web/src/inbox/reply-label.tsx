"use client";

import { REPLY_LABEL_NAMES, type ReplyLabel } from "@tuesday/core/automation-text";
import { labelStyle } from "@/columns/shared/label-colors";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { LABEL_CHOICES, labelChipColor } from "./replies-format";

/** How a reply was read, as a soft label pill: the colours of the labels that need an answer, gray for the rest. */
export function LabelChip({ label, className }: { label: ReplyLabel; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-sm px-1.5 text-xs font-medium whitespace-nowrap", className)}
      style={labelStyle(labelChipColor(label))}>
      {REPLY_LABEL_NAMES[label]}
    </span>
  );
}

/** "Change label": the eleven labels, the current one checked. A pick is a teammate's label from then on. */
export function ChangeLabelMenu({ label, onPick, disabled, className, context, button = "inline" }: {
  label: ReplyLabel; onPick(label: ReplyLabel): void; disabled?: boolean; className?: string;
  /** Who the reply is from, for screen readers when several menus are on the page. */
  context?: string;
  /** inline: a small quiet button beside the label (an item's Emails tab); header: an outline button among a panel's actions. */
  button?: "inline" | "header";
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button size={button === "header" ? "sm" : "xs"} variant={button === "header" ? "outline" : "ghost"} disabled={disabled}
          className={cn(button === "header" ? "h-8 pointer-coarse:h-11" : "text-muted-foreground pointer-coarse:h-11", className)}
          aria-label={context ? `Change label: ${context}` : undefined}>
          Change label
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-y-auto">
        <DropdownMenuLabel>Label</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={label} onValueChange={(v) => { if (v !== label) onPick(v as ReplyLabel); }}>
          {LABEL_CHOICES.map((c) => <DropdownMenuRadioItem key={c.value} value={c.value} className="pointer-coarse:min-h-11">{c.name}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
