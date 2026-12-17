import { accentColor, solidColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { bodyClass, h2Class } from "./section";

export type SectionColor = "purple" | "blue" | "cyan" | "teal" | "indigo" | "gray" | "pink" | "violet";

/** A section opens like a group on a board: a bar and a label in its colour, then the title (DESIGN.md, The site). */
export function SectionHead({ id, color, label, title, intro, className }: {
  id: string; color: SectionColor; label: string; title: string; intro?: string; className?: string;
}) {
  return (
    <div className={cn("max-w-[44rem]", className)}>
      <div className="flex items-center gap-3">
        <span aria-hidden className="h-1 w-10 rounded-sm" style={{ background: solidColor(color) }} />
        <span className="text-[0.8125rem] font-semibold tracking-[0.02em]" style={{ color: accentColor(color) }}>{label}</span>
      </div>
      <h2 id={id} className={cn(h2Class, "mt-4")}>{title}</h2>
      {intro ? <p className={cn(bodyClass, "mt-4 text-muted-foreground")}>{intro}</p> : null}
    </div>
  );
}
