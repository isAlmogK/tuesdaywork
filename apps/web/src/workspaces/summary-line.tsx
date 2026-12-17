import { Fragment } from "react";
import { solidColor } from "@/columns/shared/label-colors";
import type { WorkspaceOverview } from "@/lib/types";
import { cn } from "@/lib/utils";
import { summaryLine } from "./summary-line-model";

/** The workspace in one sentence, after a done bar (DESIGN.md: a sentence, never a row of number tiles). */
export function SummaryLine({ summary }: { summary: WorkspaceOverview["summary"] }) {
  if (summary.items === 0) return null;
  const line = summaryLine(summary);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm tabular-nums">
      {line.bar ? (
        <span role="img" aria-label={line.label ?? undefined} className="mr-1 flex h-1.5 w-40 shrink-0 overflow-hidden rounded-sm bg-muted">
          <span className="h-full" style={{ width: `${line.bar.done * 100}%`, backgroundColor: solidColor("green") }} />
          <span className="h-full" style={{ width: `${line.bar.stuck * 100}%`, backgroundColor: solidColor("red") }} />
        </span>
      ) : null}
      {line.donePercent !== null ? <span className="font-medium">{line.donePercent}% done</span> : null}
      {line.parts.map((p, i) => (
        <Fragment key={p.text}>
          {i > 0 || line.donePercent !== null ? <span aria-hidden className="text-muted-foreground">·</span> : null}
          <span className={cn(p.alarm ? "font-medium text-destructive" : "text-muted-foreground")}>{p.text}</span>
        </Fragment>
      ))}
    </div>
  );
}
