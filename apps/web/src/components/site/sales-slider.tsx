"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import {
  type ComponentType, type KeyboardEvent, type PointerEvent, useCallback, useEffect, useReducer, useRef, useSyncExternalStore,
} from "react";
import { solidColor } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { SalesAnswerDemo } from "./demos/sales-answer-demo";
import { ANSWER_STEPS } from "./demos/sales-answer-logic";
import { SalesLeadDemo } from "./demos/sales-lead-demo";
import { LEAD_STEPS } from "./demos/sales-lead-logic";
import type { SalesDemoProps } from "./demos/sales-parts";
import { SalesRepliesDemo } from "./demos/sales-replies-demo";
import { REPLIES_STEPS } from "./demos/sales-replies-logic";
import { lengthOf } from "./demos/script";
import { nextGroup } from "./box-features-logic";
import { ADVANCE_AFTER_MS, canAdvance, SLIDER_INITIAL, sliderReducer } from "./sales-slider-logic";
import { bodyClass, h3Class } from "./section";

/** How long a step takes to slide in (and the last one out), as in What's in the box. */
const SLIDE_MS = 250;
const COLOR = "teal"; // the section's colour (SectionHead)

/** Each step's demo and how long it plays, for its tab's track. In SECTIONS.sales.steps order. */
const DEMOS: { Demo: ComponentType<SalesDemoProps>; ms: number }[] = [
  { Demo: SalesRepliesDemo, ms: lengthOf(REPLIES_STEPS) },
  { Demo: SalesLeadDemo, ms: lengthOf(LEAD_STEPS) },
  { Demo: SalesAnswerDemo, ms: lengthOf(ANSWER_STEPS) },
];

/** A media query's match; false on the server (as in box-features.tsx). */
function useMedia(query: string) {
  const subscribe = useCallback((onChange: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/**
 * The 2px track on top of a step: empty, filling over `ms` while its demo plays (scaleX, so only a transform moves),
 * or full once it has played. Under reduced motion the active step's is simply full.
 */
function Track({ mode, ms, run }: { mode: "empty" | "filling" | "full"; ms: number; run: number }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (mode !== "filling") return;
    const a = bar.current?.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: ms, easing: "linear", fill: "forwards" });
    return () => a?.cancel();
  }, [mode, ms, run]);
  return (
    <span aria-hidden className="absolute inset-x-0 top-0 h-0.5 overflow-hidden bg-border">
      <span
        ref={bar}
        className="absolute inset-0 origin-left"
        style={{ background: solidColor(COLOR), transform: mode === "full" ? "scaleX(1)" : "scaleX(0)" }}
      />
    </span>
  );
}

/**
 * The Sales section's slider: three step tabs over one stage that slides between their demos. From 768px each tab is
 * a column with its number, title and text; below, a numbered row with the chosen step's title and text above the
 * stage. When 40% of the slider is in view the first demo plays, and as each ends the slider moves on by itself, once
 * through, stopping on the last (sales-slider-logic.ts). Any click, key press or keyboard focus inside stops that for
 * good (a touch that only scrolls the page doesn't); a mouse over it holds it. A step slides in a full width (250ms,
 * transform only, clipped to the column) and plays from the start. Under reduced motion steps switch at once, demos
 * show their end, and nothing moves by itself.
 */
export function SalesSlider() {
  const s = SECTIONS.sales;
  const steps = s.steps;
  const count = steps.length;
  const reduce = useMedia("(prefers-reduced-motion: reduce)");
  const [state, dispatch] = useReducer(sliderReducer, SLIDER_INITIAL);
  const root = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const slide = reduce ? null : state.from;

  // The first demo plays when 40% of the slider is in view (not under reduced motion: nothing plays).
  useEffect(() => {
    const el = root.current;
    if (!el || reduce) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); dispatch({ type: "view" }); }
    }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduce]);

  const ready = canAdvance(state, count) && !reduce;
  useEffect(() => {
    if (!ready) return;
    const t = window.setTimeout(() => dispatch({ type: "advance", count }), ADVANCE_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [ready, count]);

  useEffect(() => {
    if (state.from === null) return;
    const t = window.setTimeout(() => dispatch({ type: "settled" }), SLIDE_MS);
    return () => window.clearTimeout(t);
  }, [state.from, state.run]);

  const onEnded = useCallback((run: number) => dispatch({ type: "ended", run }), []);

  function onTabKey(e: KeyboardEvent) {
    dispatch({ type: "key", key: e.key, count });
    // The reducer chooses the same step; focus follows it (automatic activation).
    const next = nextGroup(state.active, e.key, count);
    if (next === null) return;
    e.preventDefault();
    tabs.current[next.index]?.focus({ preventScroll: true });
  }

  const hold = (held: boolean) => (e: PointerEvent) => { if (e.pointerType === "mouse") dispatch({ type: "hold", held }); };
  const arrow = "inline-flex size-11 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors duration-100 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

  return (
    <div
      ref={root}
      onClick={() => dispatch({ type: "stop" })}
      onKeyDown={() => dispatch({ type: "stop" })}
      onFocus={() => dispatch({ type: "stop" })}
      onPointerEnter={hold(true)}
      onPointerLeave={hold(false)}
      className="mt-10 md:mt-14"
    >
      <div role="tablist" aria-label={s.slider.label} onKeyDown={onTabKey} className="grid grid-cols-3 gap-2 md:gap-8">
        {steps.map((step, i) => {
          const on = i === state.active;
          const mode = !on ? "empty" : reduce || state.ended ? "full" : state.run > 0 ? "filling" : "empty";
          return (
            <button
              key={step.title}
              ref={(el) => { tabs.current[i] = el; }}
              id={`sales-tab-${i}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`sales-panel-${i}`}
              aria-labelledby={`sales-tab-title-${i}`}
              tabIndex={on ? 0 : -1}
              onClick={() => dispatch({ type: "choose", index: i })}
              className="group relative min-h-11 rounded-sm pt-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring flex max-md:items-center max-md:justify-center max-md:pt-0.5 md:flex-col md:pt-5"
            >
              <Track mode={mode} ms={DEMOS[i]!.ms} run={state.run} />
              <span
                aria-hidden
                className={cn("text-[0.8125rem] font-semibold tabular-nums transition-colors duration-100", on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}
              >
                {i + 1}
              </span>
              <span id={`sales-tab-title-${i}`} className={cn(h3Class, "mt-2 block max-md:sr-only", !on && "text-muted-foreground transition-colors duration-100 group-hover:text-foreground")}>
                {step.title}
              </span>
              <span className={cn(bodyClass, "mt-2 block text-muted-foreground max-md:hidden")}>{step.body}</span>
            </button>
          );
        })}
      </div>

      {/* Phones: the chosen step's title and text. Every step's sits in the same cell, so the stage never moves. */}
      <div className="mt-6 grid md:hidden">
        {steps.map((step, i) => (
          <div key={step.title} aria-hidden={i !== state.active} className={cn("col-start-1 row-start-1", i !== state.active && "invisible")}>
            <p className={h3Class}>{step.title}</p>
            <p className={cn(bodyClass, "mt-2 text-muted-foreground")}>{step.body}</p>
          </div>
        ))}
      </div>

      <div className="relative mt-6 overflow-clip [--sales-stage-h:28rem] sm:[--sales-stage-h:27rem] md:mt-8 lg:[--sales-stage-h:26rem]" style={{ height: "var(--sales-stage-h)" }}>
        {steps.map((step, i) => {
          const { Demo } = DEMOS[i]!;
          const live = i === state.active;
          const leaving = slide === i;
          return (
            <div
              key={step.title}
              id={`sales-panel-${i}`}
              role="tabpanel"
              aria-labelledby={`sales-tab-${i}`}
              hidden={!live && !leaving}
              aria-hidden={leaving || undefined}
              inert={!live}
              className={cn(
                "absolute inset-0",
                // A full-width slide, transform only: page text moves, it never fades.
                leaving && "pointer-events-none animate-out fill-mode-forwards duration-250 ease-in-out",
                leaving && (state.step === -1 ? "slide-out-to-right" : "slide-out-to-left"),
                live && slide !== null && "animate-in duration-250 ease-in-out",
                live && slide !== null && (state.step === -1 ? "slide-in-from-left" : "slide-in-from-right"),
              )}
            >
              <Demo label={step.alt} cue={live && state.run > 0 ? state.run : null} onDone={onEnded} />
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex justify-end gap-1">
        <button type="button" aria-label={s.slider.previous} onClick={() => dispatch({ type: "arrow", step: -1, count })} className={arrow}>
          <ChevronLeftIcon aria-hidden className="size-4" />
        </button>
        <button type="button" aria-label={s.slider.next} onClick={() => dispatch({ type: "arrow", step: 1, count })} className={arrow}>
          <ChevronRightIcon aria-hidden className="size-4" />
        </button>
      </div>
    </div>
  );
}

