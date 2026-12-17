"use client";

import { BellIcon, ChevronDownIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { accentColor, labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DemoFrame } from "./demo-frame";
import {
  isFilled, LEAD_INITIAL, LEAD_NEW, LEAD_NOTICE, LEAD_REPLY, LEAD_ROWS, LEAD_RULE, LEAD_STATUS_COLORS, LEAD_STEPS,
  type LeadCell, type LeadRow, type LeadState,
} from "./sales-lead-logic";
import { Chip, enter, Initials, SALES_DEMO_H, type SalesDemoProps } from "./sales-parts";
import { usePlayOnCue } from "./use-play-on-cue";

const GROUP = "teal"; // New replies' group colour on the seed's board, never a status hue (DESIGN.md)

/** Odd parts of the rule are its blanks: soft blue chips, as in the automation demo. */
function Rule({ shown }: { shown: boolean }) {
  return (
    <p className={cn("text-[0.8125rem] leading-6 md:text-sm md:leading-7", enter(shown))}>
      {LEAD_RULE.map((part, i) => (
        <Fragment key={part}>
          {i > 0 && !part.startsWith(",") ? " " : null}
          {i % 2 === 1 ? <span className="rounded-sm px-1.5 py-0.5 font-medium whitespace-nowrap" style={labelStyle("blue")}>{part}</span> : part}
        </Fragment>
      ))}
    </p>
  );
}

/** A cell of the new row: empty until it fills in, so the row never changes size. */
function Fill({ shown, children }: { shown: boolean; children: ReactNode }) {
  return <span className={cn("block truncate", enter(shown))}>{children}</span>;
}

/** The status fill wipes in from the left (transform only), as a status cell does when its value changes. */
function Status({ row, shown = true }: { row: LeadRow; shown?: boolean }) {
  return (
    <td className="relative border border-grid-line p-0">
      <span
        aria-hidden
        className={cn("absolute inset-0 origin-left transition-transform duration-200", shown ? "scale-x-100" : "scale-x-0")}
        style={{ background: solidColor(LEAD_STATUS_COLORS[row.status]) }}
      />
      <span
        className={cn("relative flex h-10 items-center justify-center px-2 font-medium transition-opacity duration-200", !shown && "opacity-0")}
        style={{ color: solidLabelStyle(LEAD_STATUS_COLORS[row.status]).color }}
      >
        <span className="truncate">{row.status}</span>
      </span>
    </td>
  );
}

function Row({ row, state }: { row: LeadRow; state?: LeadState }) {
  // The rows already on the board are filled in; the rule's row (with state) fills in cell by cell.
  const has = (cell: LeadCell) => !state || isFilled(state, cell);
  const shown = !state || state.row;
  return (
    <tr aria-hidden={!shown} className={cn("h-10 transition-opacity duration-300", !shown && "opacity-0 [&>*]:border-transparent")}>
      <td aria-hidden style={{ background: solidColor(GROUP) }} />
      <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{row.item}</th>
      <td className="hidden border border-grid-line px-3 sm:table-cell"><Fill shown={has("contact")}>{row.contact}</Fill></td>
      <td className="hidden border border-grid-line px-3 text-muted-foreground lg:table-cell"><Fill shown={has("email")}>{row.email}</Fill></td>
      <td className="hidden border border-grid-line px-3 md:table-cell"><Fill shown={has("campaign")}>{row.campaign}</Fill></td>
      <Status row={row} shown={has("status")} />
      <td className="border border-grid-line px-2">
        <span className={cn("flex justify-center", enter(has("owner")))} title={row.owner}>
          <Initials name={row.owner} className="size-6 border-0 bg-muted" />
        </span>
      </td>
    </tr>
  );
}

/**
 * "Interested people become items": Omar Haddad's Hot reply beside the Sales pipeline board (above it below lg). The
 * rule's sentence shows, then Brightlane Dental's row appears in New replies and fills in cell by cell, and Maya is
 * notified. Phones keep the item, its status and owner; the contact joins from sm, the campaign from md, the email from lg.
 */
export function SalesLeadDemo({ label, cue, onDone }: SalesDemoProps) {
  const { ref, state, done } = usePlayOnCue(LEAD_INITIAL, LEAD_STEPS, cue, onDone);
  const count = LEAD_ROWS.length + (state.row ? 1 : 0);

  return (
    <DemoFrame frameRef={ref} height={SALES_DEMO_H} label={label} done={done}>
      <div className="flex flex-col gap-3 p-3 md:gap-4 md:p-5 lg:flex-row lg:gap-6">
        <div className="flex gap-3 border-l-2 pl-3 lg:w-[17rem] lg:shrink-0 lg:self-start">
          <Initials name={LEAD_REPLY.name} className="hidden sm:flex" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="flex items-baseline gap-2">
              <span className="shrink-0 font-medium">{LEAD_REPLY.name}</span>
              <span className="min-w-0 truncate text-muted-foreground">{LEAD_REPLY.company}</span>
            </p>
            <p className="mt-1 flex min-w-0 items-center gap-2">
              <Chip label={LEAD_REPLY.label} />
              <span className="truncate text-muted-foreground">{LEAD_REPLY.reason}</span>
            </p>
            <p className="mt-2 hidden font-medium lg:block">{LEAD_REPLY.subject}</p>
            <p className="mt-1 hidden text-muted-foreground lg:block">{LEAD_REPLY.body}</p>
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <Rule shown={state.rule} />
          <div className="mt-2 flex h-9 items-center gap-1.5 px-1 text-base font-semibold md:mt-3 md:h-10" style={{ color: accentColor(GROUP) }}>
            <ChevronDownIcon className="size-4" aria-hidden />
            New replies
            <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">{count} items</span>
          </div>
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">Sales pipeline, New replies</caption>
            <colgroup>
              <col className="w-1" />
              <col />
              <col className="hidden w-[7.5rem] sm:table-column" />
              <col className="hidden w-[13rem] lg:table-column" />
              <col className="hidden w-[8rem] md:table-column" />
              <col className="w-[6.5rem] md:w-[7.5rem]" />
              <col className="w-[3.5rem]" />
            </colgroup>
            <thead>
              <tr className="h-9 bg-header-bg text-[0.8125rem] text-muted-foreground">
                <td aria-hidden className="bg-background" />
                <th scope="col" className="border border-grid-line px-3 text-left font-normal">Item</th>
                <th scope="col" className="hidden border border-grid-line px-3 text-left font-normal sm:table-cell">Contact</th>
                <th scope="col" className="hidden border border-grid-line px-3 text-left font-normal lg:table-cell">Email</th>
                <th scope="col" className="hidden border border-grid-line px-3 text-left font-normal md:table-cell">Campaign</th>
                <th scope="col" className="border border-grid-line px-3 font-normal">Status</th>
                <th scope="col" className="border border-grid-line px-1 font-normal">Owner</th>
              </tr>
            </thead>
            <tbody>
              {LEAD_ROWS.map((row) => <Row key={row.item} row={row} />)}
              <Row row={LEAD_NEW} state={state} />
            </tbody>
          </table>
          <p className={cn("mt-3 inline-flex h-8 max-w-full items-center gap-2 rounded-sm border px-2.5 text-[0.8125rem]", enter(state.notified))}>
            <BellIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 truncate"><span className="font-semibold">Maya:</span> {LEAD_NOTICE}</span>
          </p>
        </div>
      </div>
    </DemoFrame>
  );
}
