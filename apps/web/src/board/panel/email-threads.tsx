"use client";

import { ChevronRightIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LabelChip } from "@/inbox/reply-label";
import { useUiCall } from "@/lib/call-context";
import type { Email, EmailThread, ItemEmails } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { earlierEmails, emptyEmails, foldedRow, newestAt, replyBlocked, replyTarget, startsOpen, threadId, threadsNewestFirst } from "./email-format";
import { peopleOn } from "./email-recipients";
import { Message, NewEmail, ReplyBox } from "./emails";
import { relativeTime, updateAuthor } from "./update-format";

/**
 * The Emails tab: New email, then the item's threads, newest first. The newest is open, or the one a reply in the Inbox
 * was clicked for (`linked`), and each other is a folded row; opening one leaves the others as they are. Nothing here posts an update.
 */
export function EmailThreads({ itemId, data, failed, reload, linked }: {
  itemId: string; data: ItemEmails | null; failed: boolean; reload: () => void; linked: string | null;
}) {
  const [writing, setWriting] = useState(false);
  // A thread opened or folded by hand stays so. Otherwise the one open when the tab loaded stays open, so a reply sent
  // from another thread doesn't fold it, and so does the newest unless the link named another.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [first, setFirst] = useState<ReadonlySet<string> | null>(null);
  const threads = data ? threadsNewestFirst(data.threads) : [];
  const starts = startsOpen(threads, linked);
  if (first === null && threads.length > 0) setFirst(starts);
  const canWrite = data !== null && data.mailboxes.length > 0 && data.addresses.length > 0;
  const empty = data ? emptyEmails(data) : null;
  const people = data ? peopleOn(data) : [];

  return (
    <div className="space-y-4 pt-3">
      {canWrite && !writing ? (
        <div className="flex justify-end">
          <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={() => setWriting(true)}>New email</Button>
        </div>
      ) : null}
      {canWrite && writing ? <NewEmail itemId={itemId} data={data} onDone={(sent) => { setWriting(false); if (sent) reload(); }} /> : null}
      {data === null && failed ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-muted-foreground">
          Couldn't load the emails.
          <Button size="sm" variant="outline" className="pointer-coarse:h-11" onClick={reload}>Try again</Button>
        </div>
      ) : data === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : empty ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ol aria-label="Emails on this item" className="divide-y">
          {threads.map((t) => {
            const id = threadId(t);
            const open = toggled[id] ?? (starts.has(id) || (first?.has(id) ?? false));
            return (
              <ThreadEntry key={id} itemId={itemId} thread={t} reload={reload} open={open} reveal={t.threadKey === linked}
                onToggle={() => setToggled((was) => ({ ...was, [id]: !open }))}
                signature={data.mailboxes.find((m) => m.id === t.mailboxId)?.signature ?? ""} addresses={data.addresses} people={people}
                mailboxes={data.mailboxes.map((m) => m.address)} />
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * One thread. Its row (a button) shows the subject; folded, also who wrote last and the start of it, the label, its state
 * and the time. Open: the mailbox, its newest message with the earlier ones behind "Show N earlier emails", and Write
 * reply. Once opened, folding hides it rather than unmounting it, so a reply being written keeps its text.
 */
function ThreadEntry({ itemId, thread, signature, addresses, people, mailboxes, reload, open, reveal, onToggle }: {
  itemId: string; thread: EmailThread; signature: string; addresses: ItemEmails["addresses"]; people: string[]; mailboxes: string[]; reload: () => void; open: boolean; reveal: boolean; onToggle: () => void;
}) {
  const api = useBoardApi();
  const { call } = useUiCall();
  const bodyId = useId();
  const entry = useRef<HTMLLIElement>(null);
  // The conversation a reply in the Inbox was clicked for can sit below the fold, under the fields and newer threads.
  useEffect(() => {
    if (reveal) entry.current?.scrollIntoView({ block: "nearest" });
  }, [reveal]);
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  const [replying, setReplying] = useState(false);
  const [showEarlier, setShowEarlier] = useState(false);
  const blocked = replyBlocked(thread);
  const target = replyTarget(thread);
  const earlier = thread.messages.length - 1;
  const shown = showEarlier ? thread.messages : thread.messages.slice(-1);
  const row = foldedRow(thread);
  const at = newestAt(thread);
  const author = (m: Email) => (m.direction === "out" && m.sentBy ? updateAuthor(api.members, m.sentBy).name : m.from.name || m.from.address);

  async function retry(messageId: string) {
    const res = await call("emails.retry", { messageId });
    if (!res.ok) return void toast.error(res.message);
    reload();
  }

  return (
    <li ref={entry} className="py-3 first:pt-0">
      <h3 className="text-sm">
        <button type="button" aria-expanded={open} aria-controls={opened ? bodyId : undefined} onClick={onToggle}
          className="-mx-1 flex w-[calc(100%+0.5rem)] min-w-0 items-start gap-2 rounded-sm px-1 py-0.5 text-left outline-none hover:bg-row-hover focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11">
          <ChevronRightIcon aria-hidden className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform duration-150", open && "rotate-90")} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{thread.subject || "(no subject)"}</span>
            {open ? null : (
              <span className="mt-0.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                {row.label ? <LabelChip label={row.label} /> : null}
                <span className="min-w-0 truncate">{row.line}</span>
                {row.status ? <span className={cn("shrink-0", row.status === "Not sent" && "text-destructive")}>{row.status}</span> : null}
              </span>
            )}
          </span>
          {open ? null : (
            <time dateTime={at} title={new Date(at).toLocaleString()} className="mt-0.5 shrink-0 text-xs tabular-nums text-muted-foreground">{relativeTime(at)}</time>
          )}
        </button>
      </h3>
      {opened ? (
        <div id={bodyId} hidden={!open} className="pl-6">
          <p className="text-xs text-muted-foreground">{thread.mailboxAddress}</p>
          {earlier > 0 && !showEarlier ? (
            <Button size="xs" variant="ghost" className="mt-1 -ml-2 text-muted-foreground pointer-coarse:h-11" onClick={() => setShowEarlier(true)}>
              {earlierEmails(earlier)}
            </Button>
          ) : null}
          <ol className="mt-2 space-y-3 border-l pl-3">
            {shown.map((m) => <Message key={m.id} message={m} onRetry={() => void retry(m.id)} author={author(m)} onLabelled={reload} />)}
          </ol>
          {blocked ? <p className="mt-2 text-xs text-muted-foreground">{blocked}</p> : null}
          {!blocked && target ? (
            replying
              ? <ReplyBox itemId={itemId} thread={thread} target={target} signature={signature} addresses={addresses} people={people} mailboxes={mailboxes}
                  onDone={(sent) => { setReplying(false); if (sent) reload(); }} />
              : <Button size="sm" variant="outline" className="mt-2 pointer-coarse:h-11" onClick={() => setReplying(true)}>Write reply</Button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
