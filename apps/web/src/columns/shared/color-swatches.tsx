"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { LABEL_COLORS, solidColor, labelColor, type LabelColor } from "./label-colors";

export function ColorSwatches({ value, onPick }: { value: string; onPick(color: LabelColor): void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={`Color: ${labelColor(value)}`} className="size-5 shrink-0 rounded-sm border" style={{ backgroundColor: solidColor(value) }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="grid grid-cols-8 gap-1 p-2">
        {LABEL_COLORS.map((color) => (
          <DropdownMenuItem key={color} aria-label={color} className="size-6 rounded-sm p-0" style={{ backgroundColor: solidColor(color) }} onSelect={() => onPick(color)} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
