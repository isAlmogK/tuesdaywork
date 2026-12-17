"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatSize } from "@/files/upload";
import { ChangeLabelMenu, LabelChip } from "@/inbox/reply-label";
import { useUiCall } from "@/lib/call-context";
import type { Email, EmailThread, ItemEmails } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Attachments } from "./comments";
import { isSending, splitQuoted, statusLabel } from "./email-format";
import { type Choice, type Recipients, replyAllCc, replyChoices, replyTo, startingTo } from "./email-recipients";
import { usePanelIsExpanded } from "./panel-expand";
import { RecipientFields } from "./recipient-fields";
import { relativeTime } from "./update-format";

/** How many times the Emails tab looks again, three seconds apart, while an email is still sending. */
const MAX_POLLS = 10;

/** The item's emails, loaded when the item opens. A subitem has none of its own: pass null. */
export function useItemEmails(itemId: string | null): { data: ItemEmails | null; failed: boolean; reload: () => void } {
  const { call } = useUiCall();
  const [loaded, setLoaded] = useState<{ itemId: string; data: ItemEmails } | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState(0);
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (!itemId) return;
    let live = true;
    void call("emails.list", { itemId }).then((res) => {
      if (!live) return;
      setFailed(!res.ok);
      if (res.ok) setLoaded({ itemId, data: res.data });
      else toast.error(res.message);
    });
    return () => {
      live = false;
    };
  }, [itemId, call, round]);

  // Another item's emails are never shown while this one's load.
  const data = loaded && loaded.itemId === itemId ? loaded.data : null;
  const sending = data !== null && isSending(data);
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
  return { data, failed, reload };
}

/**
 * One email. The body is text, never HTML: React escapes it, and line breaks are kept with CSS. The Inbox's Replies panel
 * uses it too. A received email that has been read shows its label and the AI's reason; with onLabelled, it also has
 * Change label, and onLabelled runs after a change. An email with no label yet (older mail, or one still waiting for
 * its read) shows no chip: only the Replies list counts those as Needs a look.
 */
export function Message({ message: m, author, onRetry, onLabelled }: { message: Email; author: string; onRetry: () => void; onLabelled?: () => void }) {
  const { call } = useUiCall();
  const [labelling, setLabelling] = useState(false);
  const { text, quoted } = splitQuoted(m.body);
  const label = statusLabel(m);
  const read = m.direction === "in" ? m.label : null;

  async function relabel(next: NonNullable<typeof read>) {
    setLabelling(true);
    const res = await call("replies.setLabel", { messageId: m.id, label: next });
    setLabelling(false);
    if (!res.ok) return void toast.error(res.message);
    onLabelled?.();
  }

  return (
    <li>
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <span className="text-sm font-medium text-foreground">{author}</span>
        <span className="break-all">{m.direction === "in" ? m.from.address : `to ${m.to.map((a) => a.address).join(", ")}`}</span>
        {m.cc.length > 0 ? <span className="break-all">cc {m.cc.map((a) => a.address).join(", ")}</span> : null}
        <time dateTime={m.sentAt} title={new Date(m.sentAt).toLocaleString()} className="tabular-nums">{relativeTime(m.sentAt)}</time>
        {label ? <span className={m.status === "failed" ? "text-destructive" : undefined}>{label}</span> : null}
      </p>
      {read ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <LabelChip label={read} />
          {m.labelReason ? <span className="min-w-0 break-words text-xs text-muted-foreground">{m.labelReason}</span> : null}
          {onLabelled ? <ChangeLabelMenu label={read} disabled={labelling} context={author} onPick={(l) => void relabel(l)} /> : null}
        </div>
      ) : null}
      <EmailText text={text} />
      {quoted ? (
        <details className="mt-1 text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded-sm pointer-coarse:py-3">Show quoted text</summary>
          <p className="mt-1 whitespace-pre-wrap break-words">{quoted}</p>
        </details>
      ) : null}
      {m.files.length > 0 ? <Attachments files={m.files} /> : null}
      {m.skippedAttachments.length > 0 ? (
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {m.skippedAttachments.map((a, i) => (
            <li key={`${i} ${a.name}`}><span className="break-all">{a.name}</span> · <span className="tabular-nums">{formatSize(a.size)}</span> · Too large to show here</li>
          ))}
        </ul>
      ) : null}
      {m.status === "failed" ? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          {m.error ? <span className="text-xs text-muted-foreground">{m.error}</span> : null}
          <Button size="xs" variant="outline" className="pointer-coarse:h-11" onClick={onRetry}>Retry sending</Button>
        </div>
      ) : null}
    </li>
  );
}

/**
 * An email's own text, on a readable line (at most 75 characters): up to 12 lines, then Show full email, and Show less
 * once open. The button shows only when the text really is cut off at the current width, so the text is measured again
 * whenever its box changes size: when the panel is expanded, and when it is first shown (a hidden tab or folded thread
 * measures 0). Once opened it stays open until Show less.
 */
function EmailText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setCut(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open, text]);

  return (
    <>
      <p ref={ref} className={cn("mt-1 max-w-[75ch] whitespace-pre-wrap break-words text-sm", !open && "line-clamp-12")}>{text}</p>
      {open || cut ? (
        <Button size="xs" variant="ghost" className="mt-0.5 -ml-2 text-muted-foreground pointer-coarse:h-11" onClick={() => setOpen(!open)}>
          {open ? "Show less" : "Show full email"}
        </Button>
      ) : null}
    </>
  );
}

/**
 * How tall a reply or new-email box starts, in lines: 10 in the expanded panel. It grows with its text
 * (field-sizing-content) and scrolls inside at 60% of the window's height.
 */
const BOX_HEIGHT = {
  4: "min-h-[calc(4lh+1rem+2px)] max-h-[60vh]",
  5: "min-h-[calc(5lh+1rem+2px)] max-h-[60vh]",
  10: "min-h-[calc(10lh+1rem+2px)] max-h-[60vh]",
} as const;

/**
 * The reply box under a thread. itemId null: a conversation kept without an item (the Inbox's Replies panel), which
 * stays open there, so it has no Cancel (cancel false) and doesn't take focus when the panel opens (autoFocus false).
 * It starts with whoever wrote last, or on one of `people` (peopleOn) when nobody has answered. addresses are the item's,
 * offered beside the people in the thread, and mailboxes the board's own addresses, never offered or in Reply all.
 */
export function ReplyBox({ itemId, thread, target, signature, onDone, addresses = [], people = [], mailboxes = [], cancel = true, autoFocus = true }: {
  itemId: string | null; thread: EmailThread; target: Email; signature: string; onDone: (sent: boolean) => void;
  addresses?: Choice[]; people?: string[]; mailboxes?: string[]; cancel?: boolean; autoFocus?: boolean;
}) {
  const { call } = useUiCall();
  const expanded = usePanelIsExpanded();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [who, setWho] = useState<Recipients>(() => ({ to: replyTo(thread, people), cc: [] }));
  const box = useRef<HTMLTextAreaElement>(null);
  const others = replyAllCc(thread, mailboxes, people).filter((a) => !who.to.includes(a) && !who.cc.includes(a));
  const ready = body.trim() !== "" && who.to.length > 0;

  async function send() {
    if (busy || !ready) return;
    setBusy(true);
    const res = await call("emails.send", { ...(itemId ? { itemId } : {}), ...who, body, replyToMessageId: target.id });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    onDone(true);
  }

  return (
    <div className="mt-2 space-y-2">
      <RecipientFields choices={replyChoices(thread, addresses, mailboxes)} value={who} onChange={setWho} />
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="text-xs text-muted-foreground">From {thread.mailboxAddress}</p>
        {others.length > 0 ? (
          <Button size="xs" variant="ghost" className="text-muted-foreground pointer-coarse:h-11" onClick={() => { setWho({ ...who, cc: [...who.cc, ...others] }); box.current?.focus(); }}>Reply all</Button>
        ) : null}
      </div>
      <Textarea ref={box} rows={expanded ? 10 : 4} className={BOX_HEIGHT[expanded ? 10 : 4]} autoFocus={autoFocus} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Write a reply"
        placeholder="Write a reply. The email you answer is quoted under it when it is sent."
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }} />
      {signature ? <p className="whitespace-pre-wrap text-xs text-muted-foreground">{signature}</p> : null}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">⌘ Enter to send</span>
        <div className="flex gap-2">
          {cancel ? <Button size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={() => onDone(false)}>Cancel</Button> : null}
          <Button size="sm" disabled={busy || !ready} className="pointer-coarse:h-11" onClick={() => void send()}>Send reply</Button>
        </div>
      </div>
    </div>
  );
}

/**
 * A new email to the item's addresses, from one of the mailboxes that work with the item's board. emails.list puts the
 * board's default mailbox for new emails first (Settings → Email), so it starts chosen; To starts on a person (startingTo).
 */
export function NewEmail({ itemId, data, onDone }: { itemId: string; data: ItemEmails; onDone: (sent: boolean) => void }) {
  const { call } = useUiCall();
  const expanded = usePanelIsExpanded();
  const id = useId();
  const [mailboxId, setMailboxId] = useState(data.mailboxes[0]!.id);
  const [who, setWho] = useState<Recipients>(() => ({ to: [startingTo(data)], cc: [] }));
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = subject.trim() !== "" && body.trim() !== "" && who.to.length > 0;

  async function send() {
    if (busy || !ready) return;
    setBusy(true);
    const res = await call("emails.send", { itemId, ...who, body, mailboxId, subject: subject.trim() });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    onDone(true);
  }

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="space-y-1.5">
        <Label id={`${id}-from`}>From</Label>
        <Select value={mailboxId} onValueChange={setMailboxId}>
          <SelectTrigger aria-labelledby={`${id}-from`} className="w-full pointer-coarse:h-11"><SelectValue /></SelectTrigger>
          <SelectContent>
            {data.mailboxes.map((m) => <SelectItem key={m.id} value={m.id} className="pointer-coarse:min-h-11">{m.address}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <RecipientFields choices={data.addresses} value={who} onChange={setWho} />
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-subject`}>Subject</Label>
        <Input id={`${id}-subject`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} className="pointer-coarse:h-11" />
      </div>
      <Textarea rows={expanded ? 10 : 5} className={BOX_HEIGHT[expanded ? 10 : 5]} value={body} onChange={(e) => setBody(e.target.value)} aria-label="Write an email"
        placeholder="Write an email. The mailbox's signature is added when it is sent."
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          }
        }} />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">⌘ Enter to send</span>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" className="pointer-coarse:h-11" onClick={() => onDone(false)}>Cancel</Button>
          <Button size="sm" disabled={busy || !ready} className="pointer-coarse:h-11" onClick={() => void send()}>Send email</Button>
        </div>
      </div>
    </div>
  );
}
