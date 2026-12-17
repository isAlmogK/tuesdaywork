"use client";

import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { finalState, lengthOf, type Step } from "./script";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * usePlayOnView for a demo something else starts (the Sales slider, which watches for 40% of itself in view): each new
 * number in `cue` plays the demo from the start, and onDone(cue) follows its last step. null stops its timers and keeps
 * what is drawn, so a demo sliding out doesn't jump. It never plays under reduced motion: the final state stays. The
 * server renders the final state too; the first effect resets to the start before anything plays. Going back to the
 * start is a cut, not a transition: the old result never fades out over the new play.
 */
export function usePlayOnCue<S>(initial: S, steps: readonly Step<S>[], cue: number | null, onDone?: (cue: number) => void): {
  ref: RefObject<HTMLDivElement | null>; state: S; done: boolean;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<S>(() => finalState(initial, steps));
  const [done, setDone] = useState(true);
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; });

  useEffect(() => {
    if (reducedMotion()) return;
    setState(initial);
    setDone(false);
  }, [initial]);

  // In a layout effect, so a step sliding back in never paints its old result first.
  useLayoutEffect(() => {
    if (cue === null || reducedMotion()) return;
    setState(initial);
    setDone(false);
    const timers = steps.map((step) => window.setTimeout(() => setState((s) => step.apply(s)), step.at));
    timers.push(window.setTimeout(() => { setDone(true); doneRef.current?.(cue); }, lengthOf(steps) + 50));
    return () => { for (const t of timers) window.clearTimeout(t); };
  }, [cue, initial, steps]);

  useLayoutEffect(() => {
    if (state !== initial) return;
    for (const a of ref.current?.getAnimations({ subtree: true }) ?? []) if (a instanceof CSSTransition) a.finish();
  }, [state, initial]);

  return { ref, state, done };
}
