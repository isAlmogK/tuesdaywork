"use client";

import type { GoalKind } from "@tuesday/core";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The ways to measure a goal, in the form's order: four that read a board, then the three that don't. */
export const MEASURES: { kind: GoalKind; name: string; hint: string }[] = [
  { kind: "board_done", name: "Items done on a board", hint: "The share of a board's items that are done." },
  { kind: "count", name: "Items that match on a board", hint: "How many items have the status or label you choose, against a target." },
  { kind: "sum", name: "Total of a number column", hint: "A number column added up, against a target." },
  { kind: "item", name: "One item is done", hint: "Reached when one item is done." },
  { kind: "targets", name: "Its own targets", hint: "Several targets under this goal, each measured its own way. Add them on the goal's card." },
  { kind: "subitems", name: "Its own steps", hint: "A list of steps under this goal. Reached when all of them are done." },
  { kind: "manual", name: "A number you update", hint: "A number you type, or send in from another tool." },
];

const BOARD_KINDS = new Set<GoalKind>(["board_done", "count", "sum", "item"]);
/** The kinds that read a board. */
export const isBoardKind = (kind: GoalKind): boolean => BOARD_KINDS.has(kind);

const STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/**
 * "How is it measured?": one row per way, a radio group (arrow keys move and choose, Tab leaves). The chosen row opens
 * with its hint and its own fields (`children`). `kinds` leaves rows out (a target has no targets or steps of its own).
 */
export function MeasureRows({ kind, kinds, onChoose, error, children }: {
  kind: GoalKind | null; kinds: readonly GoalKind[]; onChoose(kind: GoalKind): void; error?: string; children?: ReactNode;
}) {
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const shown = MEASURES.filter((m) => kinds.includes(m.kind));
  const chosen = shown.findIndex((m) => m.kind === kind);

  function onKeyDown(e: KeyboardEvent, index: number) {
    const step = STEP[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (index + step + shown.length) % shown.length;
    onChoose(shown[next]!.kind);
    rows.current[next]?.focus();
  }

  return (
    <div className="grid gap-1.5" data-goal-field>
      <span aria-hidden className="text-sm leading-none font-medium">How is it measured?</span>
      <div role="radiogroup" aria-label="How is it measured?" className="grid gap-1">
        {shown.map((m, i) => {
          const on = m.kind === kind;
          return (
            <div key={m.kind} className={cn("grid min-w-0 rounded-md border transition-colors duration-100", on ? "border-primary" : "hover:bg-muted")}>
              <button
                ref={(el) => { rows.current[i] = el; }}
                type="button" role="radio" aria-checked={on}
                // Nothing chosen yet: the first row takes Tab.
                tabIndex={on || (chosen === -1 && i === 0) ? 0 : -1}
                onClick={() => onChoose(m.kind)} onKeyDown={(e) => onKeyDown(e, i)}
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span aria-hidden className={cn("flex size-3.5 shrink-0 items-center justify-center rounded-full border", on ? "border-primary" : "border-muted-foreground/60")}>
                  {on ? <span className="size-1.5 rounded-full bg-primary" /> : null}
                </span>
                <span className={cn("min-w-0 truncate", on && "font-medium")}>{m.name}</span>
              </button>
              {on ? (
                <div className="grid min-w-0 gap-3 px-2.5 pb-3">
                  <p className="text-xs text-muted-foreground">{m.hint}</p>
                  {children}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
