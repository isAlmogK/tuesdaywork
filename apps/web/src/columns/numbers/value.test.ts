import { expect, test } from "vitest";
import { formatNumber, numberSettings, parseNumber } from "./value";

test("numbers accept commas and spaces as separators", () => {
  expect(parseNumber(" 1,234.5 ")).toEqual({ ok: true, value: 1234.5 });
  expect(parseNumber("-3")).toEqual({ ok: true, value: -3 });
  expect(parseNumber("")).toEqual({ ok: true, value: null });
  expect(parseNumber("12abc").ok).toBe(false);
});

test("by default: at most two decimals and the unit on the right", () => {
  expect(formatNumber(1234.567, numberSettings({}))).toBe("1,234.57");
  expect(formatNumber(40, numberSettings({ unit: "h" }))).toBe("40 h");
  expect(formatNumber(-3, numberSettings({}))).toBe("-3");
});

test("unitPosition left and fixed decimals", () => {
  const usd = numberSettings({ unit: "$", unitPosition: "left", decimals: 2 });
  expect(formatNumber(1234.5, usd)).toBe("$1,234.50");
  expect(formatNumber(-5, usd)).toBe("-$5.00");
  expect(formatNumber(2.345, numberSettings({ decimals: 0 }))).toBe("2");
});

test("numberSettings falls back to the defaults for missing or bad values", () => {
  expect(numberSettings({})).toEqual({ unit: "", unitPosition: "right", decimals: null, summary: "sum" });
  expect(numberSettings({ unitPosition: "up", decimals: 9, summary: "median" })).toEqual({ unit: "", unitPosition: "right", decimals: null, summary: "sum" });
  expect(numberSettings({ summary: "avg", decimals: 3 })).toMatchObject({ summary: "avg", decimals: 3 });
});
