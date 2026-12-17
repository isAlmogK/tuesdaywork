import type { ActionOutput } from "@tuesday/core";
import { INTEREST_LABELS, type Interest } from "@tuesday/core/automation-text";

export type LookupSource = ActionOutput<"lookupSources.list">["sources"][number];
export type LookupAnswer = ActionOutput<"lookupSources.test">["result"];

export const KIND_LABELS: Record<LookupSource["kind"], string> = { instantly: "Instantly", url: "Custom URL" };

/** The lookup's state in words: a label, one line under it, and whether that line is a problem to act on. */
export function lookupState(s: Pick<LookupSource, "kind" | "status" | "lastError">): { label: string; detail: string; problem: boolean } {
  if (s.status !== "needs_attention") return { label: "Active", detail: "", problem: false };
  const reason = (s.lastError ?? "The lookup refused the request").replace(/\.$/, "");
  const fix = s.kind === "instantly" ? "Enter a new API key to start again." : "Check the URL and save it to start again.";
  return { label: "Needs attention", detail: `${reason}. ${fix}`, problem: true };
}

export function canSaveLookup(v: { kind: LookupSource["kind"]; name: string; apiKey: string; url: string }): boolean {
  if (v.name.trim() === "") return false;
  return v.kind === "instantly" ? v.apiKey.trim() !== "" : /^https:\/\/\S+\.\S+/.test(v.url.trim());
}

/** What a test lookup answered, in words. */
export function answerText(r: LookupAnswer): string {
  if (!r.found) return "Not found: this lookup doesn't know that address.";
  const parts = [
    r.name, r.company, r.title, r.campaign ? `campaign ${r.campaign}` : "",
    r.interest ? `interest ${INTEREST_LABELS[r.interest as Interest] ?? r.interest}` : "",
  ].filter(Boolean);
  return parts.length ? `Found: ${parts.join(", ")}.` : "Found, with no details.";
}

/** For the remove dialog: the rules that look senders up here. */
export function usedByText(rules: string[]): string {
  if (rules.length === 0) return "No rule uses it.";
  const one = rules.length === 1;
  return `${rules.length} rule${one ? " uses" : "s use"} it and will show Needs fixing until ${one ? "it gets" : "they get"} another lookup: ${rules.join(", ")}.`;
}
