import { fail, ok, type Parsed } from "../shared/parse";

export function parseEmail(input: string): Parsed<string> {
  const email = input.trim();
  if (!email) return ok(null);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? ok(email) : fail("Enter an email like ada@example.com");
}
