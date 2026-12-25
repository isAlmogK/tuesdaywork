import type { ColumnType } from "@tuesday/core";
import { CheckIcon, FileIcon, FileTextIcon, MapPinIcon, StarIcon } from "lucide-react";
import type { ReactNode } from "react";
import { accentColor, labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { SECTIONS } from "./content";
import { Container } from "./section";
import { SectionHead } from "./section-head";

const pill = "inline-block h-6 max-w-full shrink-0 truncate rounded-sm px-2 text-xs leading-6 font-medium";
const text = "block min-w-0 truncate text-sm";
const avatar = "flex size-6 shrink-0 items-center justify-center rounded-full border-2 border-background bg-muted text-[0.6875rem] font-medium text-muted-foreground";

/** One sample cell per type, drawn like the board's cells (columns/<type>/index.tsx). Sample data, not copy. */
const CELLS: Record<ColumnType, ReactNode> = {
  status: <span className="flex h-8 w-full items-center justify-center truncate rounded-sm text-[0.8125rem] font-medium" style={solidLabelStyle("green")}>Done</span>,
  priority: <span className="flex h-8 w-full items-center justify-center truncate rounded-sm text-[0.8125rem] font-medium" style={labelStyle("orange")}>High</span>,
  dropdown: (
    <span className="flex min-w-0 gap-1 overflow-hidden">
      <span className={pill} style={labelStyle("purple")}>Design</span>
      <span className={pill} style={labelStyle("blue")}>Web</span>
    </span>
  ),
  tags: <span className={pill} style={labelStyle("gray")}>#launch</span>,
  text: <span className={text}>Hero copy</span>,
  long_text: <span className={`${text} text-muted-foreground`}>Two lines on the new pricing page and why</span>,
  link: <span className={`${text} text-primary underline underline-offset-2`}>lumen.studio</span>,
  email: <span className={text}>priya@lumen.studio</span>,
  phone: <span className={`${text} tabular-nums`}>+1 415 555 0142</span>,
  numbers: <span className={`${text} w-full text-right tabular-nums`}>$4,200</span>,
  rating: (
    <span className="flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <StarIcon
          key={n} aria-hidden className="size-3.5 shrink-0"
          style={n <= 4 ? { color: accentColor("yellow"), fill: accentColor("yellow") } : { color: "var(--muted-foreground)", opacity: 0.4 }}
        />
      ))}
      <span className="sr-only">4 of 5 stars</span>
    </span>
  ),
  progress: (
    <span className="flex w-full min-w-0 items-center gap-2">
      <span aria-hidden className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-sm bg-muted">
        <span className="block h-full w-[60%] rounded-sm" style={{ background: accentColor("green") }} />
      </span>
      <span className="text-xs text-muted-foreground tabular-nums">60%</span>
    </span>
  ),
  date: <span className={`${text} tabular-nums`}>Dec 4</span>,
  // The column's bar (columns/timeline/index.tsx): 60% of the range has passed, the label drawn on the track and again,
  // clipped, on the fill.
  timeline: (
    <span className="relative block h-6 w-full overflow-hidden rounded-full text-xs tabular-nums" style={{ backgroundColor: "var(--timeline-track)", color: "var(--timeline-track-on)" }}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-[60%]" style={{ backgroundColor: solidColor("blue") }} />
      <span className="relative flex h-full items-center justify-center truncate px-2">Dec 1 – 5</span>
      <span aria-hidden className="absolute inset-0 flex items-center justify-center truncate px-2" style={{ clipPath: "inset(0 40% 0 0)", color: "var(--label-blue-on)" }}>Dec 1 – 5</span>
    </span>
  ),
  people: (
    <span className="flex items-center -space-x-1.5">
      <span aria-hidden className={avatar}>AK</span>
      <span aria-hidden className={avatar}>PR</span>
      <span className="sr-only">Almog and Priya</span>
    </span>
  ),
  checkbox: (
    <span className="flex size-4 items-center justify-center rounded-[4px] bg-primary text-primary-foreground">
      <CheckIcon aria-hidden className="size-3" strokeWidth={3} />
      <span className="sr-only">Checked</span>
    </span>
  ),
  item_id: <span className={`${text} font-mono text-xs text-muted-foreground`}>a3f9c2e1</span>,
  files: (
    <span className="flex h-6 min-w-0 items-center gap-1 rounded-sm border px-1 text-xs">
      <FileIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate">brief.pdf</span>
    </span>
  ),
  doc: (
    <span className="flex h-6 min-w-0 items-center gap-1 rounded border px-1 text-xs">
      <FileTextIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="truncate">Launch brief</span>
    </span>
  ),
  location: (
    <span className="flex min-w-0 items-center gap-1">
      <MapPinIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className={text}>Lisbon, Portugal</span>
    </span>
  ),
  rollup: <span className={`${text} tabular-nums`}>Dec 1 – Dec 19</span>,
  formula: <span className={`${text} w-full text-right tabular-nums`}>$50,400</span>,
  created: <span className={`${text} tabular-nums text-muted-foreground`}>Aug 27, 2024</span>,
  last_updated: <span className={`${text} tabular-nums text-muted-foreground`}>Dec 1, 2:40 PM</span>,
  goal: (
    <span className="flex w-full min-w-0 items-center gap-1.5">
      <span aria-hidden className="h-1.5 w-6 shrink-0 overflow-hidden rounded-[3px] bg-muted">
        <span className="block h-full w-3/5 bg-muted-foreground" />
      </span>
      <span className="shrink-0 text-xs tabular-nums">12 / 20</span>
      <span className={pill} style={labelStyle("blue")}>On track</span>
    </span>
  ),
};

/**
 * "25 column types": a tile per type, its name and a sample cell, so the grid reads like a board's column headers over
 * one row. Hairlines come from 1px gaps over bg-border, as in What's next. 3 across on phones, 6 from lg. It follows
 * What's in the box, also blue, so the gap between them is half a section's (each gives half its padding).
 */
export function ColumnTypes() {
  const c = SECTIONS.columns;
  return (
    <section aria-labelledby="columns-title" className="pt-10 pb-24 md:pt-14 md:pb-32">
      <Container>
        <SectionHead id="columns-title" color="blue" label={c.label} title={c.title} />
        <ul className="mt-10 grid grid-cols-3 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-6">
          {c.types.map((t) => (
            <li key={t.type} className="min-w-0 bg-background">
              <span className="flex h-9 items-center truncate bg-header-bg px-3 text-[0.8125rem] text-muted-foreground">{t.name}</span>
              <span className="flex h-12 min-w-0 items-center border-t border-grid-line px-2 sm:px-3">{CELLS[t.type]}</span>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
