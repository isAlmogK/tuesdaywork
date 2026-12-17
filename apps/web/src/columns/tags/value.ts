import { fail, ok, type Parsed } from "../shared/parse";

export function parseTags(input: string): Parsed<string[]> {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input.split(",")) {
    const tag = raw.trim();
    if (!tag || seen.has(tag.toLowerCase())) continue;
    if (tag.length > 40) return fail("Each tag can be at most 40 characters");
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  if (tags.length > 30) return fail("Use at most 30 tags");
  return ok(tags.length ? tags : null);
}

export function formatTags(tags: string[] | undefined): string {
  return (tags ?? []).join(", ");
}
