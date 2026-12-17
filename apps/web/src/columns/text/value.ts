import { fail, ok, type Parsed } from "../shared/parse";

export function parseText(input: string): Parsed<string> {
  const text = input.trim();
  if (text.length > 2000) return fail("Text can be at most 2,000 characters");
  return ok(text || null);
}
