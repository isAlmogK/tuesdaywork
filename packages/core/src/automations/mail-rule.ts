import { type Condition, INTEREST_LABELS, type Interest, isFieldCondition, REPLY_LABEL_FIELD } from "../automation-text.ts";
import type { LookupResult } from "../lookup/types.ts";

/** How long an email rule waits for Instantly to see the reply (and label it), and how often. */
export const LOOKUP_WAIT_MS = 120_000;
export const MAX_LOOKUP_WAITS = 2;
/** The sender's clock and the source's may differ by this much. */
const REPLY_SLACK_MS = 60_000;

/** An email rule's lookup conditions against its variables (mailVariables). Column and reply.label conditions are not judged here. */
export function lookupConditionsMet(conds: Condition[], vars: Record<string, string>): boolean {
  return conds.every((c) => {
    if (!isFieldCondition(c) || c.field === REPLY_LABEL_FIELD) return true;
    const actual = (vars[c.field.trim().toLowerCase()] ?? "").trim().toLowerCase();
    const wanted = (typeof c.value === "string" ? c.value : "").trim().toLowerCase();
    switch (c.op) {
      case "is_empty": return actual === "";
      case "is_not_empty": return actual !== "";
      case "is": return actual === wanted;
      case "is_not": return actual !== wanted;
      case "contains": return actual.includes(wanted);
      default: return false;
    }
  });
}

/**
 * True while a source that reports its last reply (Instantly) hasn't seen this message yet: its interest label would
 * be missing, or left over from an older reply.
 */
export function replyNotSeen(result: LookupResult, messageDate: string): boolean {
  if (!result.found || result.repliedAt === undefined) return false;
  const sent = Date.parse(messageDate);
  if (Number.isNaN(sent)) return false;
  const replied = Date.parse(result.repliedAt);
  return Number.isNaN(replied) || replied < sent - REPLY_SLACK_MS;
}

/** "Instantly: Dana Smith, Acme Kennels, interested", for the run history. */
export function lookupSummary(sourceName: string, r: LookupResult): string {
  const parts = [r.name, r.company, r.interest ? INTEREST_LABELS[r.interest as Interest] : ""].filter(Boolean);
  return `${sourceName}: ${parts.length ? parts.join(", ") : "known"}`;
}

export const mailSummary = (from: string, subject: string) => `Email from ${from}: ${subject || "(no subject)"}`;
