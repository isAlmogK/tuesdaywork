import { fail, ok, type Parsed } from "../shared/parse";

// Same names and defaults as core's numbers settings (packages/core/src/columns/types.ts).
export const NUMBER_SUMMARIES = ["sum", "avg", "min", "max", "count", "none"] as const;
export type NumberSummary = (typeof NUMBER_SUMMARIES)[number];
export interface NumberSettings { unit: string; unitPosition: "left" | "right"; decimals: number | null; summary: NumberSummary }

export function parseNumber(input: string): Parsed<number> {
  const raw = input.trim().replace(/[\s,]/g, "");
  if (!raw) return ok(null);
  const n = Number(raw);
  return Number.isFinite(n) ? ok(n) : fail("Enter a number");
}

/** decimals null means "up to 2", the format before Plan 2c. */
export function numberSettings(settings: Record<string, unknown>): NumberSettings {
  const { unit, unitPosition, decimals, summary } = settings;
  return {
    unit: typeof unit === "string" ? unit : "",
    unitPosition: unitPosition === "left" ? "left" : "right",
    decimals: typeof decimals === "number" && Number.isInteger(decimals) && decimals >= 0 && decimals <= 4 ? decimals : null,
    summary: (NUMBER_SUMMARIES as readonly unknown[]).includes(summary) ? (summary as NumberSummary) : "sum",
  };
}

const formats = new Map<number | null, Intl.NumberFormat>();
function formatFor(decimals: number | null): Intl.NumberFormat {
  let format = formats.get(decimals);
  if (!format) {
    format = new Intl.NumberFormat("en-US", decimals === null ? { maximumFractionDigits: 2 } : { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    formats.set(decimals, format);
  }
  return format;
}

/** "40 h", "$1,234.50"; a unit on the left goes after the minus sign ("-$5.00"). */
export function formatNumber(value: number, settings: Pick<NumberSettings, "unit" | "unitPosition" | "decimals">): string {
  const sign = value < 0 ? "-" : "";
  const digits = formatFor(settings.decimals).format(Math.abs(value));
  if (!settings.unit) return `${sign}${digits}`;
  return settings.unitPosition === "left" ? `${sign}${settings.unit}${digits}` : `${sign}${digits} ${settings.unit}`;
}
