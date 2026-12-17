"use client";

import { KeyboardIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { togglesShortcuts } from "./shortcut-key";

export interface Shortcut { keys: string[]; label: string }

/** Shortcuts every page has: ⌘K (CommandPalette), ⌘\\ (the sidebar), ⌘Z (UndoShortcut) and ? for this list. */
export const COMMON_SHORTCUTS: Shortcut[] = [
  { keys: ["⌘", "K"], label: "Search and run commands" },
  { keys: ["⌘", "\\"], label: "Show or hide the sidebar" },
  { keys: ["⌘", "Z"], label: "Undo your last change" },
  { keys: ["?"], label: "Show these shortcuts" },
];

/** A quiet keyboard button that lists the page's shortcuts. ? opens it too, except while typing or in a dialog or menu. */
export function ShortcutsButton({ shortcuts }: { shortcuts: Shortcut[] }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!togglesShortcuts(e)) return;
      e.preventDefault();
      setOpen((o) => !o);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button size="icon-sm" variant="ghost" aria-label="Keyboard shortcuts" className="shrink-0 text-muted-foreground">
          <KeyboardIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-3" data-shortcuts-popover="">
        <h2 className="mb-2 text-sm font-semibold">Keyboard shortcuts</h2>
        <ul className="space-y-1.5 text-sm">
          {[...shortcuts, ...COMMON_SHORTCUTS].map((s) => (
            <li key={s.label} className="flex items-center justify-between gap-3">
              <span className="text-muted-foreground">{s.label}</span>
              <span className="flex shrink-0 gap-1">
                {s.keys.map((k) => <kbd key={k} className="min-w-5 rounded-sm border bg-muted px-1 text-center font-mono text-xs text-foreground">{k}</kbd>)}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
