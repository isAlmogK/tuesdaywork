export function displayName(member: { name: string; email: string }): string {
  return member.name.trim() || member.email;
}

export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
}

/** The tints a person can have: label colours that aren't status hues (green, orange, red) or gray. */
export const PERSON_COLORS = ["blue", "purple", "teal", "indigo", "pink", "sky", "violet", "cyan"] as const;

/** One steady colour per person, from their id. */
export function personColor(userId: string): (typeof PERSON_COLORS)[number] {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (hash * 31 + userId.charCodeAt(i)) >>> 0;
  return PERSON_COLORS[hash % PERSON_COLORS.length]!;
}
