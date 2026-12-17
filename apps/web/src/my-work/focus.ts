// My Work's Focus stays put while the page is open (spec 2026-12-01-tuesday-my-work-add-and-focus, section 1).

/** The previous Focus, minus items no longer live, each with the server's newer reason when it has one. Nothing new
 *  joins: a task just added, or a row just edited, stays in its own section. */
export function keepFocus<F extends { itemId: string; reason: string }>(previous: F[], next: F[], live: ReadonlySet<string>): F[] {
  const fresh = new Map(next.map((n) => [n.itemId, n]));
  return previous.filter((p) => live.has(p.itemId)).map((p) => fresh.get(p.itemId) ?? p);
}
