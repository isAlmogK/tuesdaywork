import type { ReactNode } from "react";

/**
 * An empty page, board, view or list: say what's missing, then offer one action (DESIGN.md: copy).
 * With `art` (components/empty-art.tsx) it is a full-page empty state, centred under its picture; without, a quiet
 * left-aligned line for small places.
 */
export function EmptyState({ message, hint, art, children }: { message: string; hint?: string; art?: ReactNode; children?: ReactNode }) {
  if (!art) {
    return (
      <div className="flex flex-col items-start gap-3 px-6 py-8">
        <p className="text-sm text-muted-foreground">{message}{hint ? ` ${hint}` : ""}</p>
        {children}
      </div>
    );
  }
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 pt-16 pb-8 text-center">
      <div className="mb-5">{art}</div>
      <p className="text-sm font-medium text-balance">{message}</p>
      {hint ? <p className="mt-1 text-sm text-balance text-muted-foreground">{hint}</p> : null}
      {children ? <div className="mt-5">{children}</div> : null}
    </div>
  );
}
