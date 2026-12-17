"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { Parsed } from "./parse";

/** An input over the cell. Enter saves, Esc cancels, leaving the cell saves if the input is valid. */
export function TextEditor<V>({
  initial, parse, onCommit, onCancel, placeholder, inputMode, className,
}: {
  initial: string; parse(input: string): Parsed<V>; onCommit(value: V | null): void; onCancel(): void;
  placeholder?: string; inputMode?: "text" | "decimal" | "email" | "tel" | "url"; className?: string;
}) {
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);

  function finish(mode: "commit" | "blur" | "cancel") {
    if (done.current) return;
    if (mode === "cancel") {
      done.current = true;
      return onCancel();
    }
    const result = parse(draft);
    if (result.ok) {
      done.current = true;
      return onCommit(result.value);
    }
    if (mode === "blur") {
      done.current = true;
      return onCancel();
    }
    setError(result.error);
  }

  return (
    <div className="absolute inset-0 z-20" onClick={(e) => e.stopPropagation()}>
      <input
        autoFocus
        value={draft}
        placeholder={placeholder}
        inputMode={inputMode}
        aria-label="Edit value"
        aria-invalid={error ? true : undefined}
        className={cn("h-full w-full bg-background px-cell text-sm outline-none ring-2 ring-inset ring-cell-focus", className)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setDraft(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            finish("commit");
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish("cancel");
          }
        }}
        onBlur={() => finish("blur")}
      />
      {error ? (
        <p role="alert" className="absolute left-0 top-full z-30 mt-1 whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-destructive shadow-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}
