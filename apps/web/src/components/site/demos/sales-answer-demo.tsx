"use client";

import { ChevronDownIcon, SendIcon } from "lucide-react";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DemoFrame } from "./demo-frame";
import {
  ANSWER_BOARD, ANSWER_INITIAL, ANSWER_ITEM, ANSWER_MAILBOX, ANSWER_REPLY, ANSWER_SENDER, ANSWER_STEPS, ANSWER_THREAD,
} from "./sales-answer-logic";
import { Chip, enter, Initials, SALES_DEMO_H, type SalesDemoProps } from "./sales-parts";
import { usePlayOnCue } from "./use-play-on-cue";

const GROUP = "teal"; // New replies, as on the lead demo's board

/** The Sales pipeline board the item was opened from, its row selected (lg only, as the panel's backdrop). */
function Board() {
  return (
    <div aria-hidden className="hidden min-w-0 flex-1 px-5 pt-3 lg:block">
      <p className="flex h-10 items-center text-base font-semibold">{ANSWER_ITEM.board}</p>
      <div className="flex h-10 items-center gap-1.5 px-1 text-base font-semibold" style={{ color: accentColor(GROUP) }}>
        <ChevronDownIcon className="size-4" aria-hidden />
        {ANSWER_ITEM.group}
      </div>
      <table className="w-full table-fixed border-collapse text-sm">
        <colgroup><col className="w-1" /><col /><col className="w-[7.5rem]" /></colgroup>
        <tbody>
          {ANSWER_BOARD.map((r, i) => (
            <tr key={r.item} className={cn("h-10", i === 0 && "bg-row-selected")}>
              <td style={{ background: solidColor(GROUP) }} />
              <td className="truncate border border-grid-line px-3 font-medium">{r.item}</td>
              <td className="border border-grid-line p-0">
                <span className="flex h-10 items-center justify-center px-2 font-medium" style={solidLabelStyle(r.color)}>
                  <span className="truncate">{r.status}</span>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * "Answer from the item": Juniper Bakehouse's panel on its Emails tab, with Dana Reyes's Hot email. Maya's reply types
 * into the reply box, Send reply is pressed, and the reply takes the box's place in the thread, marked with the mailbox
 * it left from (both share one fixed slot, so nothing shifts). From lg the panel sits beside the board, as in the app;
 * phones drop the tabs and the addresses.
 */
export function SalesAnswerDemo({ label, cue, onDone }: SalesDemoProps) {
  const { ref, state, done } = usePlayOnCue(ANSWER_INITIAL, ANSWER_STEPS, cue, onDone);
  const t = ANSWER_THREAD;

  return (
    <DemoFrame frameRef={ref} height={SALES_DEMO_H} label={label} done={done}>
      <div className="flex">
        <Board />
        <div className="min-w-0 flex-1 px-3 pt-3 text-sm md:px-5 lg:h-[var(--sales-stage-h)] lg:w-[36rem] lg:flex-none lg:border-l">
          <p className="text-base font-semibold">{ANSWER_ITEM.name}</p>
          <p className="mt-0.5 text-[0.8125rem] text-muted-foreground">{ANSWER_ITEM.board} · {ANSWER_ITEM.group}</p>
          <div className="mt-2 hidden h-10 items-end gap-5 border-b sm:flex">
            <span className="pb-2 text-muted-foreground">Updates</span>
            <span className="-mb-px border-b-2 border-primary pb-2 font-medium">Emails</span>
            <span className="pb-2 text-muted-foreground">Files</span>
            <span className="pb-2 text-muted-foreground">Activity</span>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <Initials name={t.name} />
            <p className="min-w-0 truncate font-medium">{t.subject}</p>
          </div>
          <div className="mt-2 border-l-2 pl-3 sm:ml-10">
            <p className="flex items-baseline gap-2">
              <span className="shrink-0 font-medium">{t.name}</span>
              <span className="hidden min-w-0 truncate text-muted-foreground sm:block">{t.email}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{t.time}</span>
            </p>
            <p className="mt-1 flex min-w-0 items-center gap-2">
              <Chip label={t.label} />
              <span className="truncate text-muted-foreground">{t.reason}</span>
            </p>
            <p className="mt-1.5 line-clamp-3 lg:line-clamp-2">{t.body}</p>
          </div>

          {/* The reply box and, once sent, the reply: one slot, the box fading out as the reply comes in. */}
          <div className="relative mt-3 h-[9.5rem] sm:ml-10">
            <div aria-hidden={state.sent} className={cn("absolute inset-0 transition-opacity duration-200", state.sent && "opacity-0")}>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">To {t.email} · from {ANSWER_MAILBOX}</p>
              <div
                className={cn(
                  "mt-1 h-[5.25rem] overflow-hidden rounded-md border px-3 py-2 text-[0.8125rem] leading-snug transition-colors duration-150",
                  state.focused && "border-ring",
                )}
              >
                {state.typed > 0 ? ANSWER_REPLY.slice(0, state.typed) : <span className="text-muted-foreground">Write a reply.</span>}
              </div>
              <div className="mt-2 flex items-center justify-end gap-2">
                <span className="inline-flex h-8 items-center px-2 text-muted-foreground">Cancel</span>
                <span
                  className={cn(
                    "inline-flex h-8 items-center rounded-sm bg-primary px-3 font-medium text-primary-foreground transition-[opacity,transform] duration-150",
                    state.typed === 0 && "opacity-50",
                    state.pressed && "scale-95",
                  )}
                >
                  Send reply
                </span>
              </div>
            </div>
            <div aria-hidden={!state.sent} className={cn("absolute inset-x-0 top-0 border-l-2 pl-3", enter(state.sent))}>
              <p className="flex items-baseline gap-2">
                <span className="shrink-0 font-medium">{ANSWER_SENDER}</span>
                <span className="shrink-0 text-xs text-muted-foreground">just now</span>
              </p>
              <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
                <SendIcon className="size-3.5 shrink-0" aria-hidden />
                <span className="truncate">Sent from {ANSWER_MAILBOX}</span>
              </p>
              <p className="mt-1.5 line-clamp-3">{ANSWER_REPLY}</p>
            </div>
          </div>
        </div>
      </div>
    </DemoFrame>
  );
}
