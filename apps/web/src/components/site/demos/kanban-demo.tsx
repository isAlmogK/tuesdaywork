"use client";

import { solidLabelStyle } from "@/columns/shared/label-colors";
import { DemoFrame } from "./demo-frame";
import { KANBAN_CARDS, KANBAN_INITIAL, KANBAN_LABEL, KANBAN_STEPS, type Lane, laneCounts, MOVING } from "./kanban-logic";
import { usePlayOnView } from "./use-play-on-view";

const LANES: { lane: Lane; color: "orange" | "green" }[] = [
  { lane: "In Progress", color: "orange" },
  { lane: "Done", color: "green" },
];

const DUE: Record<string, string> = {
  "Record the onboarding video": "Nov 28",
  "Load test the export service": "Dec 1",
  "Finalize pricing page copy": "Nov 27",
  "Press kit": "Dec 1",
  [MOVING]: "Dec 2",
};

/** As on the app's kanban: white, hairline border, 4px radius. Every card is the same height, so the slots line up. */
function Card({ name }: { name: string }) {
  return (
    <article aria-label={name} className="h-16 rounded-sm border bg-card p-2.5 text-sm">
      <p className="line-clamp-2 font-medium sm:line-clamp-1">{name}</p>
      <p className="mt-1 hidden text-[0.8125rem] text-muted-foreground tabular-nums sm:block">{DUE[name]}</p>
    </article>
  );
}

/**
 * The kanban tab's demo: the Launch board as lanes. Write the launch post moves from In Progress to Done and the
 * counts follow. Its slot is the last in both lanes, at the same height, so the card only slides sideways: it lives in
 * the first lane's slot and translates one lane width (the card's width, the lane padding and the gap) to the right.
 */
export function KanbanDemo() {
  const { ref, state, done, replay } = usePlayOnView(KANBAN_INITIAL, KANBAN_STEPS);
  const counts = laneCounts(state);

  return (
    <DemoFrame frameRef={ref} height="22rem" label={KANBAN_LABEL} done={done} onReplay={replay}>
      <div className="flex h-11 items-end gap-6 border-b px-3 md:px-6">
        <p className="flex h-full items-center text-base font-semibold">Launch</p>
        <div className="flex h-full items-end gap-5">
          <span className="-mb-px flex h-full items-center border-b-2 border-transparent px-0.5 text-sm font-medium text-muted-foreground">Table</span>
          <span className="-mb-px flex h-full items-center border-b-2 border-primary px-0.5 text-sm font-medium text-foreground">Kanban</span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-[repeat(2,18rem)] md:px-6 md:pt-4">
        {LANES.map(({ lane, color }, li) => (
          <section key={lane} aria-label={lane} className="min-w-0 rounded-md bg-muted/60">
            <header className="flex h-9 items-center gap-2 rounded-t-md px-3" style={solidLabelStyle(color)}>
              <span className="truncate text-sm font-semibold">{lane}</span>
              <span className="ml-auto text-[0.8125rem] font-medium tabular-nums">{counts[lane]}</span>
            </header>
            <div className="flex flex-col gap-2 p-2">
              {KANBAN_CARDS[lane].map((name) => <Card key={name} name={name} />)}
              <div className="relative h-16">
                {state.lane === lane ? <span className="sr-only">{MOVING}</span> : null}
                {li === 0 ? (
                  <div
                    aria-hidden
                    className="absolute inset-0 transition-transform duration-400 ease-out"
                    style={{ transform: state.lane === "Done" ? "translateX(calc(100% + 1.75rem))" : "translateX(0)" }}
                  >
                    <Card name={MOVING} />
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ))}
      </div>
    </DemoFrame>
  );
}
