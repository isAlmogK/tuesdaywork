import { fail, ok, type Parsed } from "../shared/parse";

export function parseLongText(input: string): Parsed<string> {
  const text = input.trim();
  if (text.length > 100_000) return fail("Long text can be at most 100,000 characters");
  return ok(text || null);
}

export function firstLine(text: string | undefined): string {
  return (text ?? "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";
}
