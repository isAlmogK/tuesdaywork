import { itemIdsIn } from "./item-links";

/** The docs.links input cap, and the most links docs.get resolves. */
export const MAX_LINKS = 100;

type Links<L> = Record<string, L | null>;

export const linksOf = <L extends { itemId: string }>(found: L[]): Links<L> => Object.fromEntries(found.map((l) => [l.itemId, l]));

/** Every item a doc links to: the known ones, and the rest looked up 100 at a time. null for an item that is gone. */
export async function withAllLinks<L extends { itemId: string }>(body: string, known: Links<L>, load: (itemIds: string[]) => Promise<L[]>): Promise<Links<L>> {
  const all = { ...known };
  const rest = itemIdsIn(body).filter((id) => !(id in known));
  for (let i = 0; i < rest.length; i += MAX_LINKS) {
    const ids = rest.slice(i, i + MAX_LINKS);
    const found = linksOf(await load(ids));
    for (const id of ids) all[id] = found[id] ?? null;
  }
  return all;
}
