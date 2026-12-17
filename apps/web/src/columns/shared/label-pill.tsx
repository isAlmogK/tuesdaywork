import { cn } from "@/lib/utils";
import { labelStyle } from "./label-colors";
import type { Label } from "./labels";

/** A label in its soft tone: tags, dropdowns, kanban chips and the label picker. Status cells use the solid tone. */
export function LabelPill({ label, className }: { label: Label | undefined; className?: string }) {
  if (!label) return null;
  return (
    <span className={cn("inline-block h-6 max-w-full truncate rounded-sm px-2 text-xs font-medium leading-6", className)} style={labelStyle(label.color)}>
      {label.name}
    </span>
  );
}
