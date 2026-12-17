import { expect, test } from "vitest";
import { canAdvance, SLIDER_INITIAL, type SliderEvent, sliderReducer, type SliderState } from "./sales-slider-logic";

const N = 3;
const run = (events: SliderEvent[], from: SliderState = SLIDER_INITIAL) => events.reduce(sliderReducer, from);
/** The active demo plays to its end, then the slider is asked to move on. */
const finish = (s: SliderState) => run([{ type: "ended", run: s.run }, { type: "advance", count: N }], s);

test("nothing plays until the section is in view, then the first demo plays once", () => {
  expect(SLIDER_INITIAL).toMatchObject({ active: 0, run: 0, auto: true, ended: false });
  const seen = run([{ type: "view" }]);
  expect(seen).toMatchObject({ active: 0, run: 1 });
  // Coming into view again doesn't replay it.
  expect(run([{ type: "view" }], seen)).toBe(seen);
});

test("it moves on by itself once through, 1, 2, 3, and stops on 3", () => {
  let s = run([{ type: "view" }]);
  expect(canAdvance(s, N)).toBe(false);
  s = finish(s);
  expect(s).toMatchObject({ active: 1, from: 0, step: 1, run: 2, ended: false });
  s = finish(run([{ type: "settled" }], s));
  expect(s).toMatchObject({ active: 2, from: 1, step: 1, run: 3 });
  const last = run([{ type: "ended", run: 3 }], s);
  expect(canAdvance(last, N)).toBe(false);
  expect(run([{ type: "advance", count: N }], last)).toBe(last);
});

test("it doesn't move on before the demo has ended, nor for a demo that was left mid-play", () => {
  const s = run([{ type: "view" }, { type: "advance", count: N }]);
  expect(s.active).toBe(0);
  const stale = run([{ type: "ended", run: 0 }], s);
  expect(stale.ended).toBe(false);
});

test("a click, key press or keyboard focus stops the moving for good", () => {
  const playing = run([{ type: "view" }]);
  for (const e of [{ type: "stop" }, { type: "key", key: "a", count: N }] as SliderEvent[]) {
    const s = finish(run([e], playing));
    expect(s.auto, e.type).toBe(false);
    expect(s.active, e.type).toBe(0);
  }
  // Choosing a step also stops it; that step's demo ending doesn't move on.
  const chosen = finish(run([{ type: "choose", index: 1 }], playing));
  expect(chosen).toMatchObject({ active: 1, auto: false });
});

test("a pointer over the slider holds the moving until it leaves", () => {
  const ended = run([{ type: "view" }, { type: "hold", held: true }, { type: "ended", run: 1 }]);
  expect(canAdvance(ended, N)).toBe(false);
  expect(run([{ type: "advance", count: N }], ended).active).toBe(0);
  const left = run([{ type: "hold", held: false }], ended);
  expect(canAdvance(left, N)).toBe(true);
  expect(run([{ type: "advance", count: N }], left)).toMatchObject({ active: 1, auto: true });
});

test("choosing a step slides toward it and plays its demo from the start", () => {
  const s = run([{ type: "view" }, { type: "choose", index: 2 }]);
  expect(s).toMatchObject({ active: 2, from: 0, step: 1, run: 2, ended: false });
  const back = run([{ type: "settled" }, { type: "choose", index: 0 }], s);
  expect(back).toMatchObject({ active: 0, from: 2, step: -1, run: 3 });
  // The step already shown plays again in place.
  const again = run([{ type: "settled" }, { type: "choose", index: 0 }], back);
  expect(again).toMatchObject({ active: 0, from: null, step: null, run: 4 });
});

test("the arrows and the tab keys wrap, as the box switcher's do", () => {
  const start = run([{ type: "view" }]);
  expect(run([{ type: "arrow", step: -1, count: N }], start)).toMatchObject({ active: 2, step: -1, auto: false });
  expect(run([{ type: "arrow", step: 1, count: N }], start)).toMatchObject({ active: 1, step: 1 });
  expect(run([{ type: "key", key: "ArrowLeft", count: N }], start)).toMatchObject({ active: 2, step: -1 });
  expect(run([{ type: "key", key: "End", count: N }], start)).toMatchObject({ active: 2, step: 1 });
  const atEnd = run([{ type: "key", key: "End", count: N }, { type: "settled" }], start);
  expect(run([{ type: "key", key: "Home", count: N }], atEnd)).toMatchObject({ active: 0, step: -1 });
  expect(run([{ type: "key", key: "ArrowRight", count: N }], atEnd)).toMatchObject({ active: 0, step: 1 });
});

test("the slide is over once settled", () => {
  const s = run([{ type: "view" }, { type: "choose", index: 1 }, { type: "settled" }]);
  expect(s.from).toBeNull();
  expect(run([{ type: "settled" }], s)).toBe(s);
});
