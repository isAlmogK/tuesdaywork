"use client";

import { APPEARANCE_COLORS } from "@tuesday/core/appearance";
import { useState } from "react";
import { solidColor } from "@/columns/shared/label-colors";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AppearanceSquare } from "./appearance-square";
import { filterIcons } from "./icon-search";
import { iconFor } from "./icons";
import type { AppearancePatch } from "./use-appearance";

export function AppearancePicker({ name, icon, color, size = "sm", onChange, open, onOpenChange, tabIndex }: {
  name: string; icon: string; color: string; size?: "sm" | "md"; onChange(patch: AppearancePatch): void;
  /** Controlled when a menu's Change icon opens it too. */
  open?: boolean; onOpenChange?(open: boolean): void;
  /** -1 in the sidebar, where the row's menu has Change icon, so the square isn't a tab stop of its own. */
  tabIndex?: number;
}) {
  const [query, setQuery] = useState("");
  const icons = filterIcons(query);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange?.(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`Change icon for ${name}`}
          tabIndex={tabIndex}
          data-icon={icon}
          data-color={color}
          className="shrink-0 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={(e) => e.stopPropagation()}
        >
          <AppearanceSquare icon={icon} color={color} size={size} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search icons" aria-label="Search icons" className="h-8" />
        <div role="group" aria-label="Icons" className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto">
          {icons.map((name) => {
            const Icon = iconFor(name);
            return (
              <button
                key={name}
                type="button"
                aria-label={name}
                aria-pressed={name === icon}
                title={name}
                className="flex size-7 items-center justify-center rounded-md hover:bg-accent aria-pressed:bg-accent aria-pressed:ring-1 aria-pressed:ring-ring [&_svg]:size-4"
                onClick={() => onChange({ icon: name })}
              >
                <Icon aria-hidden />
              </button>
            );
          })}
          {icons.length === 0 ? <p className="col-span-8 py-2 text-center text-xs text-muted-foreground">No icons found.</p> : null}
        </div>
        <div role="group" aria-label="Colors" className="flex flex-wrap gap-1.5 border-t pt-2.5">
          {APPEARANCE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={c}
              aria-pressed={c === color}
              className="size-6 rounded-sm ring-offset-2 ring-offset-popover aria-pressed:ring-2 aria-pressed:ring-ring"
              style={{ backgroundColor: solidColor(c) }}
              onClick={() => onChange({ color: c })}
            />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
