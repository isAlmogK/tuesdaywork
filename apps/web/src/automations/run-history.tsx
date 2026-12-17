"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { timeAgo } from "@/lib/time";
import type { Automation, AutomationRun } from "@/lib/types";
import { uiCall } from "@/server/ui-call";
import { filterRuns, type RunFilter, runContext, runFailureText, runStatusText } from "./run-format";

const EMPTY: Record<RunFilter, string> = { all: "No runs yet.", failed: "No failed runs.", skipped: "No skipped runs." };

/** The Run history section: pick a rule (the first by default), then its last 50 runs under All, Failed or Skipped. */
export function RunHistory({ rules, ruleId, onPickRule, onBrowse, onOpenItem }: {
  rules: Automation[] | null; ruleId: string | null; onPickRule(automationId: string): void; onBrowse(): void; onOpenItem(itemId: string): void;
}) {
  const [filter, setFilter] = useState<RunFilter>("all");
  const rule = rules?.find((r) => r.id === ruleId) ?? rules?.[0] ?? null;
  return (
    <section aria-labelledby="history-heading" className="space-y-4">
      <h2 id="history-heading" className="text-lg font-semibold">Run history</h2>
      {rules === null ? <p className="text-sm text-muted-foreground">Loading…</p> : !rule ? (
        <div className="space-y-3 rounded-lg border px-6 py-10 text-center text-sm">
          <p className="text-muted-foreground">No rules on this board yet.</p>
          <Button size="sm" variant="outline" onClick={onBrowse}>Browse recipes</Button>
        </div>
      ) : (
        <>
          <Select value={rule.id} onValueChange={onPickRule}>
            <SelectTrigger aria-label="Rule" className="w-full max-w-xl"><SelectValue /></SelectTrigger>
            <SelectContent>
              {rules.map((r) => <SelectItem key={r.id} value={r.id}>{r.name || r.sentence}</SelectItem>)}
            </SelectContent>
          </Select>
          <Tabs value={filter} onValueChange={(v) => setFilter(v as RunFilter)}>
            <TabsList className="w-full justify-start border-b">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="failed">Failed</TabsTrigger>
              <TabsTrigger value="skipped">Skipped</TabsTrigger>
            </TabsList>
          </Tabs>
          <RunList key={`${rule.id}:${filter === "skipped"}`} automationId={rule.id} filter={filter} onOpenItem={onOpenItem} />
        </>
      )}
    </section>
  );
}

/** Keyed by rule and by whether skipped runs are fetched, so switching either starts from Loading. */
function RunList({ automationId, filter, onOpenItem }: { automationId: string; filter: RunFilter; onOpenItem(itemId: string): void }) {
  const [runs, setRuns] = useState<AutomationRun[] | null>(null);
  const includeSkipped = filter === "skipped";
  useEffect(() => {
    let live = true;
    void uiCall("automations.runs", { automationId, includeSkipped }).then((res) => {
      if (!live) return;
      if (res.ok) setRuns(res.data.runs);
      else {
        toast.error(res.message);
        setRuns([]);
      }
    });
    return () => { live = false; };
  }, [automationId, includeSkipped]);
  if (runs === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  const shown = filterRuns(runs, filter);
  if (shown.length === 0) return <p className="text-sm text-muted-foreground">{EMPTY[filter]}</p>;
  return (
    <ul aria-label="Runs" className="divide-y rounded-lg border">
      {shown.map((run) => {
        const failure = runFailureText(run);
        return (
          <li key={run.id} className="space-y-0.5 px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-x-3">
              <span className={run.status === "failed" ? "font-medium text-destructive" : "font-medium"}>{runStatusText(run)}</span>
              <time dateTime={run.startedAt} title={new Date(run.startedAt).toLocaleString()} className="text-xs text-muted-foreground">{timeAgo(run.startedAt)}</time>
              {run.itemId && run.itemName ? (
                <button type="button" className="text-xs underline underline-offset-4" onClick={() => onOpenItem(run.itemId!)}>{run.itemName}</button>
              ) : run.itemId ? <span className="text-xs text-muted-foreground">a deleted item</span> : null}
            </div>
            {runContext(run).map((line) => <p key={line} className="text-xs text-muted-foreground">{line}</p>)}
            {failure ? <p className="text-xs text-destructive">{failure}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
