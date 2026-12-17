/** Vertical WAI-ARIA tabs keys (automatic activation): the index to select, or null. Arrows wrap. */
export function nextFeature(current: number, key: string, count: number): number | null {
  if (key === "ArrowDown") return (current + 1) % count;
  if (key === "ArrowUp") return (current - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/** Which way the group panel slides: 1 is next (in from the right), -1 is previous (in from the left). */
export type Step = 1 | -1;

/** The group one step away, wrapping at both ends (the switcher's previous and next arrows). */
export function stepGroup(current: number, step: Step, count: number): number {
  return (current + step + count) % count;
}

/**
 * Horizontal WAI-ARIA tabs keys for the group tabs (automatic activation): the group to show and the way it slides,
 * or null. Left and right wrap and slide the way the key points; Home slides back, End slides on.
 */
export function nextGroup(current: number, key: string, count: number): { index: number; step: Step } | null {
  if (key === "ArrowRight") return { index: stepGroup(current, 1, count), step: 1 };
  if (key === "ArrowLeft") return { index: stepGroup(current, -1, count), step: -1 };
  if (key === "Home") return { index: 0, step: -1 };
  if (key === "End") return { index: count - 1, step: 1 };
  return null;
}

/** A clicked group tab slides in from the side it sits on. */
export function stepTowards(from: number, to: number): Step {
  return to < from ? -1 : 1;
}

/** A rectangle in fractions of a screenshot, measured by scripts/capture-screens.mjs (shot-focus.json). */
export interface Focus { x: number; y: number; w: number; h: number }

/** How far a stage zooms toward a focus by default. */
export const MAX_ZOOM = 1.6;
/** The share of the stage a focus may fill once zoomed. */
const FILL = 0.9;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The transform that zooms a screenshot toward `focus` in a stage: `translate(x%, y%) scale(scale)` with
 * `transform-origin: 0 0` on an image as wide as the stage. Ratios are height / width. The scale runs from 1 to
 * `maxZoom`; the focus is centred where it can be, and the image never shows past its own edges.
 * `x` is in % of the image's width, `y` in % of its height.
 */
export function focusTransform(focus: Focus | null, imageRatio: number, stageRatio: number, maxZoom = MAX_ZOOM) {
  if (!focus) return { scale: 1, x: 0, y: 0 };
  const scale = clamp(Math.min(FILL / focus.w, (FILL * stageRatio) / (focus.h * imageRatio)), 1, maxZoom);
  // In units of the stage's width.
  const tx = clamp(0.5 - scale * (focus.x + focus.w / 2), 1 - scale, 0);
  const ty = clamp(stageRatio / 2 - scale * (focus.y + focus.h / 2) * imageRatio, Math.min(0, stageRatio - scale * imageRatio), 0);
  return { scale, x: tx * 100, y: (ty / imageRatio) * 100 };
}
