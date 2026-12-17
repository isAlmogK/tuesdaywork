import { APPEARANCE_COLORS } from "@tuesday/core/appearance";
import { expect, test } from "vitest";
import { LABEL_COLORS, accentColor, labelColor, labelStyle, solidColor, solidLabelStyle } from "./label-colors";

test("label colors are the 16 appearance colors, gray last", () => {
  expect([...LABEL_COLORS].sort()).toEqual([...APPEARANCE_COLORS].sort());
  expect(LABEL_COLORS.at(-1)).toBe("gray");
  expect(labelColor("indigo")).toBe("indigo");
  expect(labelColor("chartreuse")).toBe("gray");
});

test("soft, solid and accent tones read their tokens; unknown colors are gray", () => {
  expect(labelStyle("blue")).toEqual({ backgroundColor: "var(--label-blue)", color: "var(--label-blue-fg)" });
  expect(solidLabelStyle("green")).toEqual({ backgroundColor: "var(--label-green-solid)", color: "var(--label-green-on)" });
  expect(solidLabelStyle("chartreuse")).toEqual({ backgroundColor: "var(--label-gray-solid)", color: "var(--label-gray-on)" });
  expect(solidColor("red")).toBe("var(--label-red-solid)");
  expect(accentColor("teal")).toBe("var(--label-teal-fg)");
});
