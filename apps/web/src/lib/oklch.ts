// OKLCH maths for the design-token contrast test (app/tokens.test.ts) and the form cards' accents: Björn Ottosson's
// OKLab to linear sRGB.
export interface Oklch { l: number; c: number; h: number; alpha: number }

const OKLCH = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/;

export function parseOklch(value: string): Oklch {
  const m = OKLCH.exec(value.trim());
  if (!m) throw new Error(`Not an oklch() colour: ${value}`);
  const alpha = m[4] === undefined ? 1 : m[5] ? Number(m[4]) / 100 : Number(m[4]);
  return { l: Number(m[1]), c: Number(m[2]), h: Number(m[3]), alpha };
}

/** Linear sRGB channels, not clamped: a channel outside 0..1 means the colour is outside sRGB. */
export function toLinearSrgb({ l: L, c: C, h }: Oklch): [number, number, number] {
  const rad = (h * Math.PI) / 180;
  const a = C * Math.cos(rad);
  const b = C * Math.sin(rad);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function inSrgbGamut(color: Oklch, tolerance = 0.001): boolean {
  return toLinearSrgb(color).every((v) => v >= -tolerance && v <= 1 + tolerance);
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** The colour as an sRGB hex string, clipped to sRGB: for places CSS variables can't reach, such as share cards. */
export function toHex(color: Oklch): string {
  const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
  return `#${toLinearSrgb(color).map((v) => Math.round(encode(clamp01(v)) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG relative luminance (of the colour clipped to sRGB). */
export function luminance(color: Oklch): number {
  const [r, g, b] = toLinearSrgb(color).map(clamp01) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. Both colours are treated as opaque. */
export function contrastRatio(a: Oklch, b: Oklch): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The custom properties declared in one top-level block of a stylesheet, such as `:root { … }` or `.dark { … }`. */
export function readTokens(css: string, selector: string): Record<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!block) throw new Error(`No ${selector} block`);
  const tokens: Record<string, string> = {};
  for (const [, name, value] of block[1]!.matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[name!] = value!.trim();
  return tokens;
}
