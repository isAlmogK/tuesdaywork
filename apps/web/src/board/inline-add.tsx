"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { addRowAction } from "./new-item";

/**
 * The "+ Add item" field of a table add row and a kanban lane: no box of its own (the cell or lane draws focus).
 * Enter adds and stays open for the next, blur keeps what was typed, Esc clears and leaves. onLeave runs after either
 * leaves the field (My Work closes its subitem box then).
 */
export function InlineAdd({ label, placeholder, onAdd, className, autoFocus, onLeave }: {
  label: string; placeholder: string; onAdd(name: string): void; className?: string; autoFocus?: boolean; onLeave?(): void;
}) {
  const [draft, setDraft] = useState("");
  // Esc blurs; without this the blur would still see the typed text and add it.
  const cancelled = useRef(false);
  return (
    <input
      value={draft}
      aria-label={label}
      autoFocus={autoFocus}
      placeholder={placeholder}
      className={cn("h-full w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground", className)}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation(); // the grid's arrow keys and Enter stay out of the field
        if (e.key !== "Enter" && e.key !== "Escape") return;
        e.preventDefault();
        const action = addRowAction(draft, e.key === "Enter" ? "enter" : "escape");
        if (action.kind === "create") onAdd(action.name);
        if (action.kind !== "none") setDraft("");
        if (action.kind === "cancel") {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        const action = cancelled.current ? { kind: "none" as const } : addRowAction(draft, "blur");
        cancelled.current = false;
        if (action.kind === "create") {
          onAdd(action.name);
          setDraft("");
        }
        onLeave?.();
      }}
    />
  );
}
