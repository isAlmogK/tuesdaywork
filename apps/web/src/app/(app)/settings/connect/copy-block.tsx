"use client";

import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

/** A command or snippet with a Copy button. Without clipboard access it selects the text instead. */
export function CopyBlock({ label, value }: { label: string; value: string }) {
  const ref = useRef<HTMLPreElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      const selection = window.getSelection();
      if (ref.current && selection) {
        const range = document.createRange();
        range.selectNodeContents(ref.current);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      toast.error("Press ⌘C to copy.");
    }
  }
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <Button size="xs" variant="outline" aria-label={`Copy ${label}`} onClick={() => void copy()}>Copy</Button>
      </div>
      <pre ref={ref} aria-label={label} className="overflow-x-auto rounded-md bg-muted p-2 text-xs"><code>{value}</code></pre>
    </div>
  );
}
