"use client";

import type { ActionOutput } from "@tuesday/core";
import type { ReplyLabel } from "@tuesday/core/automation-text";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { replyTarget } from "@/board/panel/email-format";
import { Message, ReplyBox } from "@/board/panel/emails";
import { updateAuthor } from "@/board/panel/update-format";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CallProvider, type UiCaller } from "@/lib/call-context";
import type { Email, Member } from "@/lib/types";
import { uiCallAs } from "@/server/ui-call";
import { addedAsLead, localDay, reasonLine, replySender, shownLabel, type TeamReply } from "./replies-format";
import { ChangeLabelMenu, LabelChip } from "./reply-label";

type Conversation = ActionOutput<"replies.get">;

/** How many times the panel looks again, three seconds apart, while a reply is still sending (as an item's Emails tab does). */
const MAX_POLLS = 10;

/**
 * A conversation with no item, read and answered from the Inbox: the sender and subject, the thread oldest first (quoted
 * text folded, as on an item's Emails tab), the reply box, and Add as lead, Mark done or Mark not done, and Open item once
 * it has one. Every call runs as the conversation's team.
 */
export function ReplyPanel({ reply, members, onClose, onChanged, onOpenItem }: {
  reply: TeamReply;
  members: Member[];
  onClose(): void;
  /** The list loads again: the conversation's state changed. */
  onChanged(): void;
  onOpenItem(itemId: string, boardId: string): void;
}) {
  const call = useMemo(() => ((name, input) => uiCallAs(reply.teamId, name, input)) as UiCaller, [reply.teamId]);
  const [data, setData] = useState<Conversation | null>(null);
  const [round, setRound] = useState(0);
  const [polls, setPolls] = useState(0);
  const [busy, setBusy] = useState(false);
  // The item Add as lead made, before the history pull moves the conversation onto it; or a rule is making one.
  const [added, setAdded] = useState<{ itemId: string | null } | null>(null);
  // A new reply box after each reply sent, so it starts empty.
  const [sent, setSent] = useState(0);
  // The reader's day for "Follow up Mar 3": the panel opens from a click, so the browser's clock is there.
  const [today] = useState(() => localDay(Date.now()));
  const key = { mailboxId: reply.mailboxId, threadKey: reply.threadKey };

  useEffect(() => {
    let live = true;
    void uiCallAs(reply.teamId, "replies.get", { mailboxId: reply.mailboxId, threadKey: reply.threadKey }).then((res) => {
      if (!live) return;
      if (res.ok) return setData(res.data);
      toast.error(res.message);
      onClose();
    });
    return () => { live = false; };
  }, [reply.teamId, reply.mailboxId, reply.threadKey, round, onClose]);

  const sending = data?.thread.messages.some((m) => m.status === "queued") ?? false;
  useEffect(() => {
    if (!sending || polls >= MAX_POLLS) return;
    const timer = setTimeout(() => {
      setPolls((n) => n + 1);
      setRound((n) => n + 1);
    }, 3000);
    return () => clearTimeout(timer);
  }, [sending, polls]);

  const reload = useCallback(() => {
    setPolls(0);
    setRound((n) => n + 1);
  }, []);

  const current = data?.reply ?? reply;
  const itemId = current.itemId ?? added?.itemId ?? null;
  const author = (m: Email) => (m.direction === "out" && m.sentBy ? updateAuthor(members, m.sentBy).name : m.from.name || m.from.address);
  const thread = data?.thread ?? null;
  const target = thread ? replyTarget(thread) : null;
  const read = current.messageId ? shownLabel({ received: true, label: current.label }) : null;
  const why = reasonLine(current, today);

  async function markDone(done: boolean) {
    setBusy(true);
    const res = await uiCallAs(reply.teamId, "replies.markDone", { ...key, done });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    onChanged();
    // Done, it leaves Needs you: back to the list for the next one.
    if (done) onClose();
    else reload();
  }

  async function addAsLead() {
    setBusy(true);
    const res = await uiCallAs(reply.teamId, "replies.addAsLead", key);
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    toast.success(addedAsLead(res.data, current));
    setAdded({ itemId: res.data.itemId });
    onChanged();
  }

  /** A teammate's label for the conversation's latest received email: the list moves it to the view it now belongs in. */
  async function relabel(messageId: string, label: ReplyLabel) {
    setBusy(true);
    const res = await uiCallAs(reply.teamId, "replies.setLabel", { messageId, label });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    reload();
    onChanged();
  }

  async function retry(messageId: string) {
    const res = await uiCallAs(reply.teamId, "emails.retry", { messageId });
    if (!res.ok) return void toast.error(res.message);
    reload();
  }

  return (
    <Sheet open onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-xl">
        <SheetHeader className="gap-1 border-b p-4 pr-12">
          <SheetTitle className="break-words">{replySender(current)}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2 gap-y-1 break-words text-foreground">
            {read ? <LabelChip label={read} /> : null}
            <span className="min-w-0">{current.subject || "(no subject)"}</span>
          </SheetDescription>
          {why ? <p className="break-words text-sm">{why}</p> : null}
          <p className="flex flex-wrap gap-x-1.5 text-xs text-muted-foreground">
            <span className="break-all">{current.from.address}</span>
            <span aria-hidden>·</span>
            <span className="break-all">{current.mailboxAddress}</span>
            <span aria-hidden>·</span>
            <span>{current.boardName}</span>
          </p>
          <div className="flex flex-wrap gap-2 pt-2">
            {itemId ? (
              <Button size="sm" variant="outline" className="h-8 pointer-coarse:h-11" onClick={() => onOpenItem(itemId, current.boardId)}>Open item</Button>
            ) : added ? null : (
              <Button size="sm" variant="outline" className="h-8 pointer-coarse:h-11" disabled={busy || !data} onClick={() => void addAsLead()}>Add as lead</Button>
            )}
            {current.messageId ? (
              <Button size="sm" variant="outline" className="h-8 pointer-coarse:h-11" disabled={busy || !data} onClick={() => void markDone(!current.done)}>
                {current.done ? "Mark not done" : "Mark done"}
              </Button>
            ) : null}
            {current.messageId && read ? (
              <ChangeLabelMenu button="header" label={read} disabled={busy || !data} onPick={(l) => void relabel(current.messageId!, l)} />
            ) : null}
          </div>
        </SheetHeader>
        <CallProvider call={call} otherTeam={null}>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            {!thread ? <p className="text-sm text-muted-foreground">Loading…</p> : (
              <>
                <ol aria-label="Emails in this conversation" className="space-y-4">
                  {thread.messages.map((m) => <Message key={m.id} message={m} author={author(m)} onRetry={() => void retry(m.id)} />)}
                </ol>
                {!data?.mailbox ? (
                  <p className="mt-4 text-xs text-muted-foreground">Connect {current.mailboxAddress} to reply.</p>
                ) : target ? (
                  <div className="mt-4 border-t pt-2">
                    <ReplyBox key={sent} itemId={null} thread={thread} target={target} signature={data.mailbox.signature} cancel={false} autoFocus={false}
                      onDone={(ok) => {
                        if (!ok) return;
                        setSent((n) => n + 1);
                        reload();
                        onChanged();
                      }} />
                  </div>
                ) : null}
              </>
            )}
          </div>
        </CallProvider>
      </SheetContent>
    </Sheet>
  );
}
