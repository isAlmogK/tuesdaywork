import { expect, test } from "vitest";
import { contrastRatio, inSrgbGamut, parseOklch, readTokens, toHex, toLinearSrgb } from "./oklch";

test("parses oklch() with and without alpha", () => {
  expect(parseOklch("oklch(0.55 0.16 255)")).toEqual({ l: 0.55, c: 0.16, h: 255, alpha: 1 });
  expect(parseOklch("oklch(1 0 0 / 9%)")).toEqual({ l: 1, c: 0, h: 0, alpha: 0.09 });
  expect(() => parseOklch("#ffffff")).toThrow("Not an oklch() colour");
});

test("converts white, black and sRGB red to linear sRGB", () => {
  for (const v of toLinearSrgb(parseOklch("oklch(1 0 0)"))) expect(v).toBeCloseTo(1, 3);
  for (const v of toLinearSrgb(parseOklch("oklch(0 0 0)"))) expect(v).toBeCloseTo(0, 6);
  const [r, g, b] = toLinearSrgb(parseOklch("oklch(0.627955 0.257683 29.2339)")); // #ff0000
  expect(r).toBeCloseTo(1, 2);
  expect(g).toBeCloseTo(0, 2);
  expect(b).toBeCloseTo(0, 2);
});

test("contrast is 21:1 for black on white and 1:1 for a colour on itself", () => {
  expect(contrastRatio(parseOklch("oklch(0 0 0)"), parseOklch("oklch(1 0 0)"))).toBeCloseTo(21, 1);
  expect(contrastRatio(parseOklch("oklch(0.5 0.1 200)"), parseOklch("oklch(0.5 0.1 200)"))).toBe(1);
});

test("flags colours outside sRGB", () => {
  expect(inSrgbGamut(parseOklch("oklch(0.55 0.16 255)"))).toBe(true);
  expect(inSrgbGamut(parseOklch("oklch(0.9 0.3 150)"))).toBe(false);
});

test("reads the custom properties of one block", () => {
  const css = ":root {\n  --a: oklch(1 0 0);\n  /* a note */\n  --b-fg: oklch(0 0 0);\n}\n\n.dark {\n  --a: oklch(0.2 0 0);\n}\n";
  expect(readTokens(css, ":root")).toEqual({ a: "oklch(1 0 0)", "b-fg": "oklch(0 0 0)" });
  expect(readTokens(css, ".dark")).toEqual({ a: "oklch(0.2 0 0)" });
  expect(() => readTokens(css, ".light")).toThrow("No .light block");
});

test("converts to an sRGB hex colour, clipping out-of-gamut channels", () => {
  expect(toHex(parseOklch("oklch(1 0 0)"))).toBe("#ffffff");
  expect(toHex(parseOklch("oklch(0 0 0)"))).toBe("#000000");
  expect(toHex(parseOklch("oklch(0.627955 0.257683 29.2339)"))).toBe("#ff0000");
  expect(toHex(parseOklch("oklch(0.7 0.4 145)"))).toMatch(/^#[0-9a-f]{6}$/);
});
