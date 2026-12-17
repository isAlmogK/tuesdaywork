"use client";

import { RotateCcwIcon } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { cn } from "@/lib/utils";

/**
 * A fixed-height frame (no layout shift), a description for screen readers, and Replay once the demo has played.
 * The frame contains its inline size, so a demo's unwrapped text (truncated names, tool calls) never widens the column
 * it sits in: without it a grid column grows to the demo's min-content and the page scrolls sideways on phones.
 * Without onReplay (a demo used as decoration in the app) there is no Replay row.
 */
export function DemoFrame({ frameRef, height, label, done, onReplay, children, className }: {
  frameRef: RefObject<HTMLDivElement | null>; height: string; label: string; done: boolean; onReplay?: () => void;
  children: ReactNode; className?: string;
}) {
  return (
    <figure className={cn("relative", className)}>
      <div ref={frameRef} className="relative overflow-hidden rounded-lg border bg-background [contain:inline-size]" style={{ height }}>
        <div aria-hidden={!done}>{children}</div>
      </div>
      <figcaption className="sr-only">{label}</figcaption>
      {onReplay ? (
        <div className="mt-2 flex h-11 justify-end">
          {done ? (
            <button type="button" onClick={onReplay} className="inline-flex h-11 items-center gap-1.5 rounded-md px-2 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
              <RotateCcwIcon className="size-4" aria-hidden /> Replay
            </button>
          ) : null}
        </div>
      ) : null}
    </figure>
  );
}
