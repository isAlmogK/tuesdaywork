import { solidColor } from "@/columns/shared/label-colors";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { StatusSummary } from "@/lib/types";
import { statusSegments, statusText } from "./status-bar-model";

/** A board's Status column (its first not titled "Priority") at a glance: 120 × 6px, solid label fills in label order (DESIGN.md: colour that
 *  carries data). Hidden below 640px. */
export function StatusBar({ status }: { status: StatusSummary | null }) {
  const segments = statusSegments(status);
  if (!status || !segments) return null;
  const text = statusText(status);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={text} className="hidden h-1.5 w-30 shrink-0 overflow-hidden rounded-sm sm:flex">
          {segments.map((s) => (
            <span key={s.key} className="h-full" style={{ width: `${s.share * 100}%`, backgroundColor: solidColor(s.color) }} />
          ))}
        </span>
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
