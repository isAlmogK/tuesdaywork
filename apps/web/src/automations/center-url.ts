// The Automations center lives in the board's URL: ?automations=rules|recipes|history, plus &automation=<id> on
// history for one rule's runs. No parameter means the center is closed; any other value opens Rules.
export const CENTER_SECTIONS = ["rules", "recipes", "history"] as const;
export type CenterSection = (typeof CENTER_SECTIONS)[number];
export interface CenterUrl { section: CenterSection; ruleId: string | null }

const isSection = (value: string): value is CenterSection => (CENTER_SECTIONS as readonly string[]).includes(value);

export function readCenterUrl(params: Pick<URLSearchParams, "get">): CenterUrl | null {
  const raw = params.get("automations");
  if (raw === null) return null;
  const section = isSection(raw) ? raw : "rules";
  return { section, ruleId: section === "history" ? params.get("automation") : null };
}

/** A patch for setBoardUrl that opens a section (and, on history, one rule). */
export const centerPatch = (section: CenterSection, ruleId: string | null = null): Record<string, string | null> =>
  ({ automations: section, automation: section === "history" ? ruleId : null });

export const closePatch = (): Record<string, string | null> => ({ automations: null, automation: null });
