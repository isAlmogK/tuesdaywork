import { cn } from "@/lib/utils";

/** A neutral chip naming an item's team, for views that mix teams (My Work, Inbox). `shrink` lets it give way
 *  (truncating) to the text beside it. Inline, so it can sit in a line of text; top-aligned, so inside a 20px line it
 *  adds no height. */
export function TeamTag({ name, shrink = false }: { name: string; shrink?: boolean }) {
  return (
    <span title={name} className={cn("inline-block max-w-32 truncate align-top rounded-sm bg-muted px-1.5 text-xs leading-5 text-muted-foreground", shrink ? "min-w-10 shrink-[8]" : "shrink-0")}>
      {name}
    </span>
  );
}
