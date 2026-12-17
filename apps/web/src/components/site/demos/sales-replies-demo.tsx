"use client";

import { cn } from "@/lib/utils";
import { DemoFrame } from "./demo-frame";
import { Chip, enter, Initials, SALES_DEMO_H, type SalesDemoProps } from "./sales-parts";
import { needsYouCount, REPLIES, REPLIES_INITIAL, REPLIES_MAILBOX, REPLIES_STEPS, rowsOf } from "./sales-replies-logic";
import { usePlayOnCue } from "./use-play-on-cue";

/**
 * "Replies, labelled": Maya's Replies list. Replies arrive newest on top, each showing the start of the email until its
 * label and reason replace it; then the ones that need you move to the top. Every row has a fixed height and moves by
 * transform only. On phones a row drops the subject and the company, so the label and reason keep their room.
 */
export function SalesRepliesDemo({ label, cue, onDone }: SalesDemoProps) {
  const { ref, state, done } = usePlayOnCue(REPLIES_INITIAL, REPLIES_STEPS, cue, onDone);
  const rows = rowsOf(state);
  const count = needsYouCount(state);

  return (
    <DemoFrame frameRef={ref} height={SALES_DEMO_H} label={label} done={done}>
      <div className="px-3 pt-2 [--reply-row-h:4rem] sm:[--reply-row-h:5.5rem] md:px-5 md:pt-3">
        <div className="flex h-11 items-end gap-5 border-b text-sm">
          <span className="pb-2 text-muted-foreground">Notifications</span>
          <span className="-mb-px border-b-2 border-primary pb-2 font-medium">
            Replies <span className="text-muted-foreground tabular-nums">{count > 0 ? count : null}</span>
          </span>
          <span className="ml-auto hidden truncate pb-2 text-[0.8125rem] text-muted-foreground sm:block">{REPLIES_MAILBOX}</span>
        </div>
        <ol className="relative" style={{ height: `calc(var(--reply-row-h) * ${REPLIES.length})` }}>
          {REPLIES.map((r, i) => {
            const arrived = i < state.arrived;
            const read = i < state.labelled;
            return (
              <li
                key={r.name}
                aria-hidden={!arrived}
                className={cn("absolute inset-x-0 top-0 transition-[opacity,transform] duration-300 ease-out", arrived ? "opacity-100" : "opacity-0")}
                style={{ transform: `translateY(calc(var(--reply-row-h) * ${rows[i]} + ${arrived ? 0 : -0.5}rem))` }}
              >
                <div className="flex h-[var(--reply-row-h)] gap-3 border-b py-2.5 sm:py-3">
                  <Initials name={r.name} className="hidden sm:flex" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="flex items-baseline gap-2">
                      <span className="shrink-0 font-medium">{r.name}</span>
                      <span className="hidden min-w-0 truncate text-muted-foreground sm:block">{r.company}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{r.time}</span>
                    </p>
                    <p className="mt-0.5 hidden truncate sm:block">{r.subject}</p>
                    {/* The email's first words until it's read, then its label and reason in the same place. */}
                    <div className="relative mt-1 h-5">
                      <p className={cn("absolute inset-0 truncate text-muted-foreground transition-opacity duration-200", read && "opacity-0")}>{r.preview}</p>
                      <p className={cn("absolute inset-0 flex min-w-0 items-center gap-2", enter(read))}>
                        <Chip label={r.label} />
                        <span className="truncate text-muted-foreground">{r.reason}</span>
                      </p>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </DemoFrame>
  );
}
