"use client";

import { type Dispatch, type RefObject, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { finalState, lengthOf, type Step } from "./script";

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Plays a demo once, when 40% of it is on screen. It never loops or replays on scroll; replay() runs it again.
 * Under reduced motion it shows the final state at once. The server renders the final state too, so the page
 * makes sense without JavaScript; the first effect resets to the start before it is visible.
 */
export function usePlayOnView<S>(initial: S, steps: readonly Step<S>[]): {
  ref: RefObject<HTMLDivElement | null>; state: S; setState: Dispatch<SetStateAction<S>>; done: boolean; replay: () => void;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<S>(() => finalState(initial, steps));
  const [done, setDone] = useState(true);
  const timers = useRef<number[]>([]);

  const clear = () => { for (const t of timers.current) window.clearTimeout(t); timers.current = []; };

  const play = useCallback(() => {
    clear();
    setDone(false);
    setState(initial);
    for (const step of steps) timers.current.push(window.setTimeout(() => setState((s) => step.apply(s)), step.at));
    timers.current.push(window.setTimeout(() => setDone(true), lengthOf(steps) + 50));
  }, [initial, steps]);

  useEffect(() => {
    if (reducedMotion()) return;
    const el = ref.current;
    if (!el) return;
    setState(initial);
    setDone(false);
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); play(); }
    }, { threshold: 0.4 });
    io.observe(el);
    return () => { io.disconnect(); clear(); };
  }, [initial, play]);

  return { ref, state, setState, done, replay: play };
}
