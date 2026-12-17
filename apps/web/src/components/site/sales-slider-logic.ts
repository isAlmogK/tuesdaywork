import { nextGroup, type Step, stepGroup, stepTowards } from "./box-features-logic";

/** How long a finished demo stays on screen before the slider moves on by itself. */
export const ADVANCE_AFTER_MS = 1600;

/**
 * The Sales slider (sales-slider.tsx). `run` counts the plays: 0 until the section is 40% visible, then each new number
 * plays the active step's demo from the start. Moving on by itself (`auto`) goes 1, 2, 3 and stops on the last step; a
 * click, a key press or keyboard focus turns it off for good, and a pointer over the slider holds it (`held`).
 */
export interface SliderState {
  active: number;
  /** The step sliding out, and which way the slide goes, until the slide is over. */
  from: number | null;
  step: Step | null;
  auto: boolean;
  held: boolean;
  run: number;
  /** The active demo has played to its end. */
  ended: boolean;
}

export const SLIDER_INITIAL: SliderState = { active: 0, from: null, step: null, auto: true, held: false, run: 0, ended: false };

export type SliderEvent =
  | { type: "view" }
  | { type: "ended"; run: number }
  | { type: "advance"; count: number }
  | { type: "choose"; index: number }
  | { type: "arrow"; step: Step; count: number }
  | { type: "key"; key: string; count: number }
  | { type: "stop" }
  | { type: "hold"; held: boolean }
  | { type: "settled" };

/** Slides to `index` and plays its demo from the start; choosing the step already shown plays it again in place. */
function show(s: SliderState, index: number, step: Step): SliderState {
  const moves = index !== s.active;
  return { ...s, active: index, from: moves ? s.active : null, step: moves ? step : null, run: s.run + 1, ended: false };
}

/** Whether the slider should move on by itself now (after ADVANCE_AFTER_MS): never past the last step, never back to 1. */
export const canAdvance = (s: SliderState, count: number) => s.auto && !s.held && s.ended && s.active < count - 1;

export function sliderReducer(s: SliderState, e: SliderEvent): SliderState {
  switch (e.type) {
    case "view":
      return s.run === 0 ? { ...s, run: 1 } : s;
    case "ended":
      // A demo left mid-play can't end the one shown now.
      return e.run === s.run ? { ...s, ended: true } : s;
    case "advance":
      return canAdvance(s, e.count) ? show(s, s.active + 1, 1) : s;
    case "choose":
      return show({ ...s, auto: false }, e.index, stepTowards(s.active, e.index));
    case "arrow":
      return show({ ...s, auto: false }, stepGroup(s.active, e.step, e.count), e.step);
    case "key": {
      const next = nextGroup(s.active, e.key, e.count);
      return next ? show({ ...s, auto: false }, next.index, next.step) : { ...s, auto: false };
    }
    case "stop":
      return s.auto ? { ...s, auto: false } : s;
    case "hold":
      return s.held === e.held ? s : { ...s, held: e.held };
    case "settled":
      return s.from === null ? s : { ...s, from: null };
  }
}
