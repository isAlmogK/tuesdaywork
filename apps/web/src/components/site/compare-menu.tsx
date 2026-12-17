"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { NAV, VS_LINKS } from "./content";

const focus = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";

/**
 * The nav's Compare menu: a native disclosure listing the /vs pages, so it opens without JavaScript. With it, a click
 * outside or Escape closes it. A bordered panel, no shadow (DESIGN.md, The site).
 */
export function CompareMenu({ className }: { className?: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onPointer = (e: PointerEvent) => { if (el.open && !el.contains(e.target as Node)) el.open = false; };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !el.open) return;
      el.open = false;
      el.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, []);

  return (
    <details ref={ref} className={cn("group relative", className)}>
      <summary className={cn("inline-flex h-11 cursor-pointer list-none items-center gap-1 rounded-md px-2 text-[0.9375rem] text-muted-foreground xl:px-3 transition-colors duration-150 hover:text-foreground group-open:text-foreground [&::-webkit-details-marker]:hidden", focus)}>
        {NAV.compare}
        <ChevronDownIcon aria-hidden className="size-4 transition-transform duration-150 group-open:rotate-180" />
      </summary>
      <ul className="absolute top-full left-0 z-50 mt-1 min-w-56 rounded-lg border bg-background p-1">
        {VS_LINKS.map((v) => (
          <li key={v.slug}>
            <Link
              href={`/vs/${v.slug}`} onClick={() => { if (ref.current) ref.current.open = false; }}
              className={cn("flex h-11 items-center rounded-md px-3 text-[0.9375rem] hover:bg-muted", focus)}
            >
              {v.label}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}
