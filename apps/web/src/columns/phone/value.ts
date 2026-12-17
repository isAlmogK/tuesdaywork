import { fail, ok, type Parsed } from "../shared/parse";

// Same rule as core's phone column.
export function parsePhone(input: string): Parsed<string> {
  const phone = input.trim();
  if (!phone) return ok(null);
  return /^\+?[0-9 ()\-.]{4,25}$/.test(phone) ? ok(phone) : fail("Use digits, spaces, +, -, ( and )");
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}
