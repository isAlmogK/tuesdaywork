export function uniqueTitle(existing: string[], base: string): string {
  const taken = new Set(existing.map((t) => t.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const title = `${base} ${n}`;
    if (!taken.has(title.toLowerCase())) return title;
  }
}
