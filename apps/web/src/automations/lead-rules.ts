import {
  type BoardColumnShape, type BoardShape, CREATOR, ENGAGED, REPLY_LABEL_FIELD, type RuleAction, type RuleShape, SENDER_EMAIL,
} from "@tuesday/core/automation-text";

// The two rules of the "Leads from cold email replies" recipe, built from what the board has.
export const LEAD_RULE_NAME = "New lead from a cold email reply";
export const SUMMARY_RULE_NAME = "Daily replies summary";
export const ITEM_NAME = "{lookup.company | sender.name | sender.email}";
export const CONTACT_NAME = "{lookup.name | sender.name}";
export const NOTIFY_MESSAGE = "New lead: {item} replied. {reply.reason}";
/** When the daily summary arrives, in the team's time zone, unless the setup says otherwise. */
export const SUMMARY_TIME = "08:00";
/** The Date column the recipe adds for the day the AI read in the reply ("next quarter", "in March"). */
export const FOLLOW_UP_TITLE = "Follow up";

type Scope = "item" | "subitem";
export interface Label { id: string; name: string }

const cols = (b: BoardShape, scope: Scope, ...types: string[]) => b.columns.filter((c) => c.scope === scope && types.includes(c.type) && c.settings.readOnly !== true);
const titled = (list: BoardColumnShape[], title: RegExp) => list.find((c) => title.test(c.title));
const labelsOf = (c: BoardColumnShape): Label[] => {
  const raw = c.type === "dropdown" ? c.settings.options : c.settings.labels;
  return Array.isArray(raw) ? (raw as Label[]) : [];
};
/** The first status or dropdown column with a label of this name, as [column id, value]. */
function labelled(list: BoardColumnShape[], name: RegExp, skip?: string): [string, unknown] | null {
  for (const c of list) {
    if (c.id === skip) continue;
    const label = labelsOf(c).find((l) => name.test(l.name.trim()));
    if (label) return [c.id, c.type === "dropdown" ? [label.id] : label.id];
  }
  return null;
}

/** What the board already has for the recipe. Missing columns are ones the setup dialog offers to add. */
export interface LeadBoard {
  /** The first item Status column and its labels. */
  status: BoardColumnShape | undefined;
  statusLabels: Label[];
  /** The subitem Email column: where the sender's address goes. */
  contactEmail: BoardColumnShape | undefined;
  linkedin: BoardColumnShape | undefined;
  campaign: BoardColumnShape | undefined;
  /** An item Date column titled like "Follow up": the AI's follow-up day goes there. */
  followUp: BoardColumnShape | undefined;
}

export function leadBoard(b: BoardShape): LeadBoard {
  const status = cols(b, "item", "status")[0];
  return {
    status,
    statusLabels: status ? labelsOf(status) : [],
    contactEmail: cols(b, "subitem", "email")[0],
    linkedin: titled(cols(b, "subitem", "link"), /linkedin/i),
    campaign: titled(cols(b, "item", "text"), /campaign/i),
    followUp: titled(cols(b, "item", "date"), /follow/i),
  };
}

export interface LeadPicks {
  /** The sender lookup, when the team uses one: it only adds data (company, title, LinkedIn). */
  sourceId?: string;
  groupId: string;
  /** Who hears about a new lead and gets the daily summary: a user id. */
  notify: string;
  /** The summary's time, "HH:MM" (SUMMARY_TIME when left out). */
  summaryTime?: string;
  /** The Status label of a new lead (optional). */
  leadLabel?: string;
  /** Column ids: the subitem Email column, and the LinkedIn, Campaign and Follow up columns when the board has or gets them. */
  contactEmailId: string; linkedinId?: string; campaignId?: string; followUpId?: string;
}

/**
 * 1. "New lead from a cold email reply": someone not on the board replies and the AI reads them as engaged → the company
 *    as an item, the person as its subitem, the follow-up day in Follow up, and an Inbox entry with the AI's reason.
 * 2. "Daily replies summary": every day at the chosen time, the board's replies counted by label in one Inbox entry.
 */
export function leadRules(b: BoardShape, p: LeadPicks): RuleShape[] {
  const status = leadBoard(b).status;
  const lookup = !!p.sourceId;
  const itemValues = (): Record<string, unknown> => {
    const v: Record<string, unknown> = {};
    if (lookup) {
      const links = cols(b, "item", "link");
      const website = titled(links, /web|site|url/i) ?? links.find((c) => !/linkedin/i.test(c.title));
      if (website) v[website.id] = { url: "{lookup.website}" };
    }
    const from = labelled(cols(b, "item", "status", "dropdown"), /^cold e-?mail$/i, status?.id);
    if (from) v[from[0]] = from[1];
    if (status && p.leadLabel) v[status.id] = p.leadLabel;
    if (p.followUpId) v[p.followUpId] = "{reply.follow_up}";
    const people = cols(b, "item", "people")[0];
    if (people) v[people.id] = CREATOR;
    if (lookup && p.campaignId) v[p.campaignId] = "{lookup.campaign}";
    return v;
  };
  const contactValues = (): Record<string, unknown> => {
    const v: Record<string, unknown> = { [p.contactEmailId]: SENDER_EMAIL };
    const title = titled(cols(b, "subitem", "text"), /title|role|position/i);
    if (lookup && title) v[title.id] = "{lookup.title}";
    if (lookup && p.linkedinId) v[p.linkedinId] = { url: "{lookup.linkedin}" };
    const primary = labelled(cols(b, "subitem", "status", "dropdown"), /^primary$/i);
    if (primary) v[primary[0]] = primary[1];
    return v;
  };
  const values = itemValues();
  const actions: RuleAction[] = [
    { type: "create_item", groupId: p.groupId, name: ITEM_NAME, ...(Object.keys(values).length ? { values } : {}) },
    { type: "create_subitem", name: CONTACT_NAME, values: contactValues() },
    { type: "notify", person: p.notify, message: NOTIFY_MESSAGE },
  ];
  return [
    {
      name: LEAD_RULE_NAME,
      trigger: p.sourceId ? { type: "email_from_unknown", lookup: { sourceId: p.sourceId } } : { type: "email_from_unknown" },
      conditions: [{ field: REPLY_LABEL_FIELD, op: "is", value: ENGAGED }],
      actions,
    },
    {
      name: SUMMARY_RULE_NAME,
      trigger: { type: "schedule", every: "day", time: p.summaryTime || SUMMARY_TIME },
      conditions: [],
      actions: [{ type: "reply_summary", person: p.notify }],
    },
  ];
}
