import type { ReactNode } from "react";
import { UndoShortcut } from "./undo-shortcut";

/** `overlays`: app-wide layers that render nothing until opened (the ⌘K palette) or nothing at all. `banner`: the plan
 *  line (Tuesday Cloud) above the page; without one the page fills the panel as before. */
export function AppShell({ sidebar, children, overlays, banner }: { sidebar: ReactNode; children: ReactNode; overlays?: ReactNode; banner?: ReactNode }) {
  return (
    <div className="flex h-dvh flex-col overflow-hidden md:flex-row md:bg-sidebar">
      <UndoShortcut />
      {/* The first tab stop: hidden until focused, it jumps past the sidebar to the page. */}
      <a href="#main" className="sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:left-2 focus-visible:top-2 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-background focus-visible:px-3 focus-visible:py-2 focus-visible:text-sm focus-visible:font-medium focus-visible:shadow-md focus-visible:ring-2 focus-visible:ring-ring">
        Skip to content
      </a>
      {sidebar}
      <main id="main" tabIndex={-1} className="min-h-0 min-w-0 flex-1 overflow-hidden bg-background outline-none md:my-2 md:mr-2 md:rounded-xl md:border">
        {banner ? (
          <div className="flex h-full flex-col">
            {banner}
            <div className="min-h-0 flex-1">{children}</div>
          </div>
        ) : children}
      </main>
      {overlays}
    </div>
  );
}
