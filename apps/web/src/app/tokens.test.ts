import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { APPEARANCE_COLORS } from "@tuesday/core/appearance";
import { LABEL_COLORS } from "../columns/shared/label-colors";
import { contrastRatio, inSrgbGamut, parseOklch, readTokens } from "../lib/oklch";

// The spec's contrast rule (2026-11-22 UI refresh): every text token passes 4.5:1 on the fill it sits on.
// A new text/fill pair in globals.css gets a line here.
const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const light = readTokens(css, ":root");
const themes = { light, dark: { ...light, ...readTokens(css, ".dark") } }; // .dark overrides :root
const AA = 4.5;

function ratio(tokens: Record<string, string>, text: string, fill: string): number {
  const t = tokens[text];
  const f = tokens[fill];
  if (!t || !f) throw new Error(`Missing --${t ? fill : text}`);
  return contrastRatio(parseOklch(t), parseOklch(f));
}

for (const [theme, tokens] of Object.entries(themes)) {
  test.each(LABEL_COLORS)(`${theme}: the %s solid fill is in sRGB and its text passes 4.5:1`, (color) => {
    expect(inSrgbGamut(parseOklch(tokens[`label-${color}-solid`] ?? ""))).toBe(true);
    expect(ratio(tokens, `label-${color}-on`, `label-${color}-solid`)).toBeGreaterThanOrEqual(AA);
  });

  test.each(LABEL_COLORS)(`${theme}: the %s soft text passes 4.5:1 on its tint and on the page`, (color) => {
    expect(ratio(tokens, `label-${color}-fg`, `label-${color}`)).toBeGreaterThanOrEqual(AA);
    expect(ratio(tokens, `label-${color}-fg`, "background")).toBeGreaterThanOrEqual(AA);
  });

  test(`${theme}: ink, secondary text and the primary button pass 4.5:1`, () => {
    const pairs = [
      ["foreground", "background"], ["muted-foreground", "background"], ["muted-foreground", "muted"],
      ["muted-foreground", "sidebar"], ["sidebar-foreground", "sidebar"], ["foreground", "row-selected"],
      ["primary-foreground", "primary"], ["destructive", "background"], ["timeline-track-on", "timeline-track"],
      // My Work's add row: a chip that holds a value.
      ["secondary-foreground", "secondary"],
    ] as const;
    for (const [text, fill] of pairs) expect(ratio(tokens, text, fill), `--${text} on --${fill}`).toBeGreaterThanOrEqual(AA);
  });
}

test("every appearance colour has a label token pair, including the six added 2026-11-28", () => {
  expect([...LABEL_COLORS].sort()).toEqual([...APPEARANCE_COLORS].sort());
  for (const c of ["lime", "amber", "cyan", "sky", "violet", "rose"]) expect(LABEL_COLORS as readonly string[]).toContain(c);
});

test("site: the blue field is in sRGB, its text passes 4.5:1, and the ink field is gone", () => {
  const site = { ...light, ...readTokens(css, ".site") };
  expect(site["site-field-ink"]).toBeUndefined();
  expect(inSrgbGamut(parseOklch(site["site-field-blue"] ?? ""))).toBe(true);
  expect(ratio(site, "site-field-blue-on", "site-field-blue")).toBeGreaterThanOrEqual(AA);
  expect(ratio(site, "foreground", "background")).toBeGreaterThanOrEqual(AA);
  expect(ratio(site, "muted-foreground", "sidebar")).toBeGreaterThanOrEqual(AA);
  expect(site["site-title"]).toBeDefined();
});

test.each(["purple", "blue", "teal", "indigo", "gray", "pink"])("site: the %s section label passes 4.5:1 on the page", (c) => {
  expect(ratio(light, `label-${c}-fg`, "background")).toBeGreaterThanOrEqual(AA);
});
