import { timeAgo } from "@/lib/time";
import type { Automation, AutomationRun } from "@/lib/types";
import { ACTION_LABELS } from "./options";

const SKIPPED: Record<string, string> = {
  conditions_not_met: "Skipped: conditions not met",
  chain_limit: "Skipped: too many automations in a row",
  rule_off: "Skipped: the rule was off",
  item_gone: "Skipped: the item was deleted",
  item_moved: "Skipped: the item moved to another board",
  already_on_board: "Skipped: already on the board",
  no_replies: "Skipped: no replies",
};

export function runStatusText(run: Pick<AutomationRun, "status" | "reason">): string {
  if (run.status === "succeeded") return "Succeeded";
  if (run.status === "failed") return "Failed";
  return SKIPPED[run.reason ?? ""] ?? "Skipped";
}

/** "Step 2 (call a webhook): hooks.example.com answered 500", or the run's error when no step ran. */
export function runFailureText(run: Pick<AutomationRun, "status" | "steps" | "failedStep" | "error">): string | null {
  if (run.status !== "failed") return null;
  const step = run.failedStep === null ? undefined : run.steps[run.failedStep];
  if (run.failedStep === null || !step) return run.error ?? "Failed";
  // "send the replies summary to" names its person in the sentence; here the step stands alone.
  const label = ((ACTION_LABELS as Record<string, string>)[step.type] ?? step.type).replace(/ to$/, "");
  return `Step ${run.failedStep + 1} (${label}): ${step.error?.message ?? run.error ?? "failed"}`;
}

/**
 * An email rule's run: the email that started it ("Email from …" or, for a reply on an item, "Reply from …: subject"),
 * then what the lookup answered. Empty for other rules.
 */
export const runContext = (run: Pick<AutomationRun, "summary" | "lookup">): string[] => [run.summary, run.lookup].filter((line): line is string => !!line);

/** The toast after "Check the last 30 days". */
export function checkMailText(r: { queued: number; senders: number; mailboxes: number }): string {
  if (r.queued === 0) return r.senders === 0 ? "No new senders in the last 30 days" : `No new senders in the last 30 days: the rule already ran for all ${r.senders}`;
  return `Running the rule for ${r.queued} sender${r.queued === 1 ? "" : "s"} from the last 30 days`;
}

export function lastRunText(lastRun: Automation["lastRun"], now: number = Date.now()): string {
  if (!lastRun) return "Never ran";
  return `Last run ${lastRun.status === "succeeded" ? "succeeded" : "failed"} ${timeAgo(lastRun.at, now)}`;
}

export const enabledCount = (rules: Pick<Automation, "enabled">[]) => rules.filter((r) => r.enabled).length;

/** The Run history tabs. "all" is what the server returns without skipped runs. */
export type RunFilter = "all" | "failed" | "skipped";

export function filterRuns<T extends Pick<AutomationRun, "status">>(runs: T[], filter: RunFilter): T[] {
  if (filter === "failed") return runs.filter((r) => r.status === "failed");
  if (filter === "skipped") return runs.filter((r) => r.status === "skipped");
  return runs.filter((r) => r.status !== "skipped");
}
