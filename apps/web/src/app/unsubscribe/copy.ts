type Kind = "mention" | "assigned" | "comment";
const ONE: Record<Kind, string> = { mention: "someone mentions you", assigned: "someone assigns you an item", comment: "someone comments on your item" };
const NOUN: Record<Kind, string> = { mention: "mentions", assigned: "assignments", comment: "comments" };

/** The unsubscribe page's question for the kinds a link turns off. Pure, safe for the client. */
export function question(kinds: Kind[], team: string): string {
  if (kinds.length === 1) return `Stop emails when ${ONE[kinds[0]!]} in ${team}?`;
  const nouns = kinds.map((k) => NOUN[k]);
  const list = nouns.length === 2 ? nouns.join(" and ") : `${nouns.slice(0, -1).join(", ")} and ${nouns.at(-1)}`;
  return `Stop these emails from ${team}: ${list}?`;
}
