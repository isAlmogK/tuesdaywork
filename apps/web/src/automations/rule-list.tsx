"use client";

import { CheckIcon, MoreHorizontalIcon, PlusIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { accentColor } from "@/columns/shared/label-colors";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import type { Automation } from "@/lib/types";
import { lastRunText } from "./run-format";

interface RowProps {
  rule: Automation;
  onEdit(rule: Automation): void;
  onHistory(rule: Automation): void;
  onCheckMail(rule: Automation): void;
  onToggle(automationId: string, enabled: boolean): Promise<void>;
  onDelete(automationId: string): Promise<void>;
}

/** The Rules section: one bordered list, a row per rule. */
export function RuleList({ rules, error, onNew, onRetry, ...row }: Omit<RowProps, "rule"> & {
  rules: Automation[] | null; error: string | null; onNew(): void; onRetry(): void;
}) {
  return (
    <section aria-labelledby="rules-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h2 id="rules-heading" className="text-lg font-semibold">Rules on this board</h2>
        <Button size="sm" onClick={onNew}><PlusIcon /> New rule</Button>
      </div>
      {rules === null && error ? (
        <div className="space-y-2 text-sm">
          <p className="text-muted-foreground">Couldn&apos;t load rules.</p>
          <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button>
        </div>
      ) : rules === null ? (
        <ul aria-hidden className="divide-y rounded-lg border">
          {[0, 1, 2].map((i) => (
            <li key={i} className="space-y-2 px-4 py-4"><div className="h-3.5 w-2/3 rounded-sm bg-muted" /><div className="h-3 w-1/3 rounded-sm bg-muted" /></li>
          ))}
        </ul>
      ) : rules.length === 0 ? (
        <div className="space-y-3 rounded-lg border px-6 py-10 text-center text-sm">
          <p className="text-muted-foreground">No rules on this board yet.</p>
          <Button size="sm" variant="outline" onClick={onNew}>Browse recipes</Button>
        </div>
      ) : (
        <ul aria-label="Rules" className="divide-y rounded-lg border">
          {rules.map((rule) => <RuleRow key={rule.id} rule={rule} {...row} />)}
        </ul>
      )}
    </section>
  );
}

function RuleRow({ rule, onEdit, onHistory, onCheckMail, onToggle, onDelete }: RowProps) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 space-y-1">
        <button
          type="button" disabled={!rule.canEdit} onClick={() => onEdit(rule)}
          className="block w-full rounded-sm text-left outline-none decoration-muted-foreground/40 underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring/50 enabled:hover:underline disabled:cursor-default"
        >
          {rule.name ? <span className="block text-sm font-medium">{rule.name}</span> : null}
          <span className={rule.name ? "block text-sm text-muted-foreground" : "block text-sm"}>{rule.sentence}</span>
        </button>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {/* null: the author left the team. An empty name (a member who never set one) shows no byline. */}
          {rule.createdByName === null ? <span>By a former member</span> : rule.createdByName ? <span>By {rule.createdByName}</span> : null}
          <span className="inline-flex items-center gap-1">
            {rule.lastRun?.status === "succeeded" ? <CheckIcon className="size-3" style={{ color: accentColor("green") }} aria-hidden /> : null}
            {rule.lastRun?.status === "failed" ? <XIcon className="size-3 text-destructive" aria-hidden /> : null}
            {lastRunText(rule.lastRun)}
          </span>
          {rule.problems.length > 0 ? (
            <span className="rounded bg-destructive/10 px-1.5 text-destructive" title={rule.problems.join("\n")}>Needs fixing</span>
          ) : null}
        </p>
        {rule.disabledReason ? <p className="text-xs text-destructive">Switched off: {rule.disabledReason}</p> : null}
      </div>
      <Switch className="mt-0.5" checked={rule.enabled} disabled={!rule.canEdit} aria-label={rule.enabled ? "Turn rule off" : "Turn rule on"} onCheckedChange={(on) => void onToggle(rule.id, on)} />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label="Rule actions"><MoreHorizontalIcon /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={!rule.canEdit} onSelect={() => onEdit(rule)}>Edit</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onHistory(rule)}>Run history</DropdownMenuItem>
          {rule.trigger.type === "email_from_unknown" ? (
            <DropdownMenuItem disabled={!rule.canEdit || !rule.enabled} onSelect={() => onCheckMail(rule)}>Check the last 30 days</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem disabled={!rule.canEdit} variant="destructive" onSelect={() => setConfirming(true)}>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this rule?</AlertDialogTitle>
            <AlertDialogDescription>“{rule.name || rule.sentence}” and its run history are deleted. This can&apos;t be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void onDelete(rule.id)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
