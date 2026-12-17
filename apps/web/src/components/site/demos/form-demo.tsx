"use client";

import { ChevronDownIcon } from "lucide-react";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { DemoFrame } from "./demo-frame";
import { FORM_FIELDS, FORM_INITIAL, FORM_LABEL, FORM_STEPS } from "./form-logic";
import { usePlayOnView } from "./use-play-on-view";

const GROUP = "teal"; // a group colour, never a status hue (DESIGN.md)

/** The two requests already on the board, then the slot the submitted form fills. */
const ROWS = [
  { name: "Update the pricing table", by: "Sam Ortiz", status: "In Progress", color: "orange" },
  { name: "Brand refresh assets", by: "Priya Shah", status: "Done", color: "green" },
  { name: FORM_FIELDS[2].value, by: FORM_FIELDS[0].value, status: "New", color: "blue" },
] as const;

/**
 * The form tab's demo: the Request work form on the left fills in field by field and is submitted, and the request
 * appears as a row on the Requests board on the right (stacked below the form on phones). The new row's slot is always
 * laid out and only transparent until then, so nothing shifts.
 */
export function FormDemo() {
  const { ref, state, done, replay } = usePlayOnView(FORM_INITIAL, FORM_STEPS);
  const pressed = state.submitted && !state.added;
  const count = state.added ? 3 : 2;

  return (
    <DemoFrame
      frameRef={ref} height="var(--form-demo-h)" label={FORM_LABEL} done={done} onReplay={replay}
      className="[--form-demo-h:33rem] md:[--form-demo-h:22rem]"
    >
      <div className="grid md:h-[22rem] md:grid-cols-12">
        <div className="border-b p-3 md:col-span-5 md:border-r md:border-b-0 md:p-5">
          <p className="text-base font-semibold">Request work</p>
          <div className="mt-2 space-y-2 md:mt-3 md:space-y-3">
            {FORM_FIELDS.map((f, i) => (
              <div key={f.label}>
                <p className="text-[0.8125rem] text-muted-foreground">{f.label}</p>
                <p
                  className={cn(
                    "mt-1 flex h-9 items-center rounded-md border px-2.5 text-sm transition-[border-color,box-shadow] duration-150",
                    state.filled === i && !state.submitted && "border-ring ring-3 ring-ring/50",
                  )}
                >
                  <span className={cn("truncate transition-opacity duration-200", state.filled > i ? "opacity-100" : "opacity-0")}>{f.value}</span>
                </p>
              </div>
            ))}
          </div>
          <span
            className={cn(
              "mt-3 inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-[opacity,transform] duration-150 md:mt-4",
              pressed && "scale-95 opacity-80",
            )}
          >
            Submit
          </span>
        </div>

        <div className="px-3 pb-3 md:col-span-7 md:px-5 md:pt-3">
          <p className="flex h-10 items-center text-base font-semibold md:h-11">Requests</p>
          <div className="flex h-9 items-center gap-1.5 px-1 text-base font-semibold md:h-10" style={{ color: accentColor(GROUP) }}>
            <ChevronDownIcon className="size-4" aria-hidden />
            Incoming
            <span className="ml-1 text-[0.8125rem] font-normal text-muted-foreground tabular-nums">{count} items</span>
          </div>
          <table className="w-full table-fixed border-collapse text-sm">
            <caption className="sr-only">Requests, Incoming</caption>
            <colgroup>
              <col className="w-1" />
              <col />
              <col className="hidden w-[7.5rem] sm:table-column md:w-[8.5rem]" />
              <col className="w-[7.5rem] md:w-[8.5rem]" />
            </colgroup>
            <tbody>
              {ROWS.map((row, i) => {
                const shown = i < 2 || state.added;
                return (
                  // Collapsed borders belong to the table, so the empty slot also clears its own lines.
                  <tr key={row.name} aria-hidden={!shown} className={cn("h-10 transition-opacity duration-300", !shown && "opacity-0 [&>*]:border-transparent")}>
                    <td aria-hidden style={{ background: solidColor(GROUP) }} />
                    <th scope="row" className="truncate border border-grid-line px-3 text-left font-medium">{row.name}</th>
                    <td className="hidden truncate border border-grid-line px-3 text-center sm:table-cell">{row.by}</td>
                    <td className="border border-grid-line p-0">
                      <span className="flex h-10 items-center justify-center px-2 font-medium" style={solidLabelStyle(row.color)}>
                        <span className="truncate">{row.status}</span>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </DemoFrame>
  );
}
