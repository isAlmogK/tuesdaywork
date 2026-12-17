"use client";

import type { BoardShape } from "@tuesday/core/automation-text";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { uiCall } from "@/server/ui-call";
import { FOLLOW_UP_TITLE, leadBoard, leadRules, SUMMARY_TIME } from "./lead-rules";

/** A Select can't hold an empty value: this stands for "no lookup" and "leave the status as it is". */
const NONE = "none";
const TIME = /^\d{2}:\d{2}$/;

/**
 * "Leads from cold email replies": the person who hears about leads and gets the daily summary, and the summary's time.
 * Everything else has a default. Then the columns it needs and its two rules are created.
 */
export function LeadsRecipeDialog({ board, boardId, me, mailboxConnected, onClose, onCreated }: {
  board: BoardShape; boardId: string; me: string; mailboxConnected: boolean; onClose(): void; onCreated(): void;
}) {
  const id = useId();
  const router = useRouter();
  const found = useMemo(() => leadBoard(board), [board]);
  const sources = board.lookupSources ?? [];
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? NONE);
  const [groupId, setGroupId] = useState(board.groups[0]?.id ?? "");
  // The person setting this up, else the board's only member.
  const [notify, setNotify] = useState(board.members.some((m) => m.userId === me) ? me : board.members.length === 1 ? board.members[0]!.userId : "");
  const [time, setTime] = useState(SUMMARY_TIME);
  const [leadLabel, setLeadLabel] = useState(NONE);
  const [addFollowUp, setAddFollowUp] = useState(true);
  const [addLinkedin, setAddLinkedin] = useState(true);
  const [addCampaign, setAddCampaign] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What an earlier press of "Create rules" already made, so a second press after a failed step doesn't make it twice.
  const made = useRef<{ columns: Record<string, string>; rules: number }>({ columns: {}, rules: 0 });
  const lookup = sourceId !== NONE;
  const ready = groupId !== "" && notify !== "" && TIME.test(time);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    const fail = (message: string) => {
      setBusy(false);
      setError(message);
    };
    // Columns first: the rules name them by id.
    const column = async (existing: string | undefined, wanted: boolean, scope: "item" | "subitem", type: string, title: string) => {
      const known = existing ?? made.current.columns[title];
      if (known || !wanted) return { ok: true as const, id: known };
      const res = await uiCall("columns.create", { boardId, scope, type, title });
      if (!res.ok) return { ok: false as const, message: res.message };
      made.current.columns[title] = res.data.id;
      return { ok: true as const, id: res.data.id };
    };
    const email = await column(found.contactEmail?.id, true, "subitem", "email", "Email");
    if (!email.ok) return fail(email.message);
    const followUp = await column(found.followUp?.id, addFollowUp, "item", "date", FOLLOW_UP_TITLE);
    if (!followUp.ok) return fail(followUp.message);
    // LinkedIn and Campaign come from the lookup: without one they would stay empty.
    const linkedin = await column(found.linkedin?.id, lookup && addLinkedin, "subitem", "link", "LinkedIn");
    if (!linkedin.ok) return fail(linkedin.message);
    const campaign = await column(found.campaign?.id, lookup && addCampaign, "item", "text", "Campaign");
    if (!campaign.ok) return fail(campaign.message);
    const rules = leadRules(board, {
      groupId, notify, summaryTime: time, contactEmailId: email.id!,
      ...(lookup ? { sourceId } : {}), ...(leadLabel !== NONE ? { leadLabel } : {}),
      ...(followUp.id ? { followUpId: followUp.id } : {}), ...(linkedin.id ? { linkedinId: linkedin.id } : {}), ...(campaign.id ? { campaignId: campaign.id } : {}),
    });
    for (const rule of rules.slice(made.current.rules)) {
      const res = await uiCall("automations.create", { boardId, ...rule });
      if (!res.ok) return fail(res.message);
      made.current.rules += 1;
    }
    setBusy(false);
    toast.success(rules.length === 1 ? "1 rule created" : `${rules.length} rules created`);
    // New columns show on the board behind.
    router.refresh();
    onCreated();
  }

  const select = (key: string, label: string, value: string, onChange: (v: string) => void, options: { value: string; label: string }[], placeholder?: string) => (
    <div className="space-y-1.5">
      <Label id={`${id}-${key}`}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-labelledby={`${id}-${key}`} className="pointer-coarse:h-11"><SelectValue placeholder={placeholder} /></SelectTrigger>
        <SelectContent>
          {options.map((o) => <SelectItem key={o.value} value={o.value} className="pointer-coarse:min-h-11">{o.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
  const check = (checked: boolean, onChange: (v: boolean) => void, text: string) => (
    <label className="flex min-h-8 items-center gap-2 pointer-coarse:min-h-11">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {text}
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Leads from cold email replies</DialogTitle>
            <DialogDescription>
              When someone who isn&apos;t on this board replies and the AI reads the reply as engaged, Tuesday creates an item for the company with the
              person as a subitem, and tells you why. Every day it sends you a summary of the replies.
            </DialogDescription>
          </DialogHeader>
          {mailboxConnected ? null : <p role="note" className="text-xs text-destructive">Connect a mailbox to this board in Settings → Email</p>}
          {select("notify", "Send new leads and the summary to", notify, setNotify, board.members.map((m) => ({ value: m.userId, label: m.name })), "Choose a person")}
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-time`}>Send the summary every day at</Label>
            <Input id={`${id}-time`} type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="w-32 pointer-coarse:h-11" />
          </div>
          {select("group", "Create the item in", groupId, setGroupId, board.groups.map((g) => ({ value: g.id, label: g.name })), "Choose a group")}
          {select("source", "Look senders up in", sourceId, setSourceId, [{ value: NONE, label: "No lookup" }, ...sources.map((s) => ({ value: s.id, label: s.name }))])}
          {found.status
            ? select("lead", `${found.status.title} of a new lead`, leadLabel, setLeadLabel, [{ value: NONE, label: "Leave empty" }, ...found.statusLabels.map((l) => ({ value: l.id, label: l.name }))])
            : null}
          <div className="space-y-1 text-sm">
            {found.contactEmail ? null : <p className="text-xs text-muted-foreground">Adds an Email column to subitems for the sender&apos;s address.</p>}
            {found.followUp ? null : check(addFollowUp, setAddFollowUp, `Add a ${FOLLOW_UP_TITLE} date column to items`)}
            {lookup && !found.linkedin ? check(addLinkedin, setAddLinkedin, "Add a LinkedIn column to subitems") : null}
            {lookup && !found.campaign ? check(addCampaign, setAddCampaign, "Add a Campaign column to items") : null}
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button type="submit" disabled={!ready || busy} className="pointer-coarse:h-11">{busy ? "Creating…" : "Create rules"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
