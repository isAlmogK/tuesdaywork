import type { CSSProperties } from "react";

// Matches the --label-<color> tokens in globals.css. The order is the order new labels take colors in.
export const LABEL_COLORS = ["blue", "green", "orange", "red", "purple", "pink", "teal", "yellow", "indigo", "lime", "amber", "cyan", "sky", "violet", "rose", "gray"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export function labelColor(color: string): LabelColor {
  return (LABEL_COLORS as readonly string[]).includes(color) ? (color as LabelColor) : "gray";
}

/** The soft tone, a tint with readable text: tags, dropdowns, kanban chips and the label picker. */
export function labelStyle(color: string): CSSProperties {
  const c = labelColor(color);
  return { backgroundColor: `var(--label-${c})`, color: `var(--label-${c}-fg)` };
}

/** The solid tone: status and priority cells, kanban lane headers. Its text passes 4.5:1 (app/tokens.test.ts). */
export function solidLabelStyle(color: string): CSSProperties {
  const c = labelColor(color);
  return { backgroundColor: `var(--label-${c}-solid)`, color: `var(--label-${c}-on)` };
}

/** The solid fill on its own: group bars, summary bars and colour swatches. */
export function solidColor(color: string): string {
  return `var(--label-${labelColor(color)}-solid)`;
}

/** The strong text tone of a color: group titles and other coloured text on the page. */
export function accentColor(color: string): string {
  return `var(--label-${labelColor(color)}-fg)`;
}
