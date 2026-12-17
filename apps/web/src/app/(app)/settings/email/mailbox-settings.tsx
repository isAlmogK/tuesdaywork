"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { timeAgo } from "@/lib/time";
import { uiCall } from "@/server/ui-call";
import {
  type BoardOption, boardsInput, boardsText, canConnect, groupByWorkspace, type Mailbox, mailboxState, newPeopleBoard,
  readWithAiHint, type SharedBoard, sharedBoards, warmupAnswer,
} from "./mailbox-format";

/** Tuesday Cloud: mailboxes used of the plan's limit; at the limit Connect mailbox gives way to `message` and See plans. */
export interface MailboxRoom { used: string; full: boolean; message: string }

/**
 * instantly: the team has an Instantly lookup, so the edit form can read the warm-up tag from it. aiKey: the team has an
 * AI key the server can use, so replies are read with AI where the switch is on. room: null with plans off or no limit.
 */
export function MailboxSettings({ mailboxes, boards, instantly, aiKey, room = null }: {
  mailboxes: Mailbox[]; boards: BoardOption[]; instantly: boolean; aiKey: boolean; room?: MailboxRoom | null;
}) {
  const router = useRouter();
  // null: closed. "new": the connect form. A mailbox: its edit form.
  const [editing, setEditing] = useState<Mailbox | "new" | null>(null);
  const done = () => {
    setEditing(null);
    router.refresh();
  };
  const shared = sharedBoards(mailboxes);

  async function disconnect(m: Mailbox) {
    const res = await uiCall("mailboxes.disconnect", { mailboxId: m.id });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  return (
    <div className="space-y-4">
      {mailboxes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No mailbox connected yet.</p>
      ) : (
        <ul aria-label="Connected mailboxes" className="divide-y rounded-md border">
          {mailboxes.map((m) => {
            const state = mailboxState(m, timeAgo);
            return (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-sm font-medium">{m.address}</p>
                  <p className="text-xs text-muted-foreground">{m.name} · {boardsText(m)} · {state.label}</p>
                  <p className={state.problem ? "text-xs text-destructive" : "text-xs text-muted-foreground tabular-nums"}>{state.detail}</p>
                  {/* Keyed by the saved value, so a refresh after saving starts the switch from the server's answer. */}
                  <ReadWithAi key={`${m.id} ${m.readWithAi}`} mailbox={m} aiKey={aiKey} onSaved={() => router.refresh()} />
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => setEditing(m)}>Edit mailbox</Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" size="sm" className="pointer-coarse:h-11">Disconnect</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Disconnect {m.address}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Tuesday stops reading and sending from this mailbox, and deletes its app password and the replies it kept from people on no board. Emails already on items stay.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => void disconnect(m)}>Disconnect mailbox</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {room ? <p className="text-sm text-muted-foreground tabular-nums">{room.used}</p> : null}
      {room?.full ? (
        <p className="text-sm">
          {room.message}{" "}
          <Link href="/plan" className="font-medium text-primary underline-offset-4 hover:underline">See plans</Link>
        </p>
      ) : (
        <Button className="pointer-coarse:h-11" onClick={() => setEditing("new")}>Connect mailbox</Button>
      )}
      {shared.length > 0 ? (
        <section aria-labelledby="board-defaults-heading" className="space-y-3 pt-6">
          <h3 id="board-defaults-heading" className="text-sm font-semibold">Default mailbox for new emails</h3>
          <p className="text-sm text-muted-foreground">A new email from an item on these boards starts from this mailbox.</p>
          <ul aria-label="Default mailbox for new emails" className="divide-y rounded-md border">
            {/* Keyed by the saved default, so a refresh after saving starts the row from the server's answer. */}
            {shared.map((b) => <BoardDefault key={`${b.boardId} ${b.defaultId}`} board={b} onSaved={() => router.refresh()} />)}
          </ul>
        </section>
      ) : null}
      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
          {editing !== null ? (
            <MailboxForm key={editing === "new" ? "new" : editing.id} mailbox={editing === "new" ? null : editing} boards={boards} instantly={instantly} onDone={done} />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** "Read replies with AI" on one mailbox: each received email's text goes to Anthropic, to label it. */
function ReadWithAi({ mailbox, aiKey, onSaved }: { mailbox: Mailbox; aiKey: boolean; onSaved: () => void }) {
  const id = useId();
  const [on, setOn] = useState(mailbox.readWithAi);
  const [busy, setBusy] = useState(false);
  const copy = readWithAiHint(aiKey);

  async function save(next: boolean) {
    setOn(next);
    setBusy(true);
    const res = await uiCall("mailboxes.update", { mailboxId: mailbox.id, readWithAi: next });
    setBusy(false);
    if (!res.ok) {
      setOn(!next);
      return void toast.error(res.message);
    }
    toast.success("Saved");
    onSaved();
  }

  return (
    <div className="flex items-start gap-3 pt-2">
      <Switch id={`${id}-ai`} checked={on} disabled={busy} aria-describedby={`${id}-ai-hint`} onCheckedChange={(v) => void save(v)}
        className="mt-0.5" />
      <div className="min-w-0 space-y-0.5">
        <label htmlFor={`${id}-ai`} className="block text-sm">Read replies with AI</label>
        <p id={`${id}-ai-hint`} className="text-xs text-muted-foreground">
          {copy.hint}
          {copy.keyMissing ? <> <Link href="/settings/ai" className="text-primary underline">{copy.keyMissing}</Link></> : null}
        </p>
      </div>
    </div>
  );
}

/** One board that two or more mailboxes work with, and the select that picks its default mailbox. */
function BoardDefault({ board, onSaved }: { board: SharedBoard; onSaved: () => void }) {
  const id = useId();
  const [value, setValue] = useState(board.defaultId ?? "");
  const [busy, setBusy] = useState(false);

  async function pick(mailboxId: string) {
    if (busy || mailboxId === value) return;
    const before = value;
    setValue(mailboxId);
    setBusy(true);
    const res = await uiCall("mailboxes.setBoardDefault", { boardId: board.boardId, mailboxId });
    setBusy(false);
    if (!res.ok) {
      setValue(before);
      return void toast.error(res.message);
    }
    onSaved();
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 p-3">
      <span id={`${id}-board`} className="min-w-0 truncate text-sm font-medium">{board.boardName}</span>
      <Select value={value} onValueChange={(v) => void pick(v)} disabled={busy}>
        <SelectTrigger aria-labelledby={`${id}-board`} className="w-full sm:w-64 pointer-coarse:h-11"><SelectValue placeholder="Choose a mailbox" /></SelectTrigger>
        <SelectContent>
          {board.mailboxes.map((m) => <SelectItem key={m.id} value={m.id} className="pointer-coarse:min-h-11">{m.address}</SelectItem>)}
        </SelectContent>
      </Select>
    </li>
  );
}

/** Connect (mailbox is null) or edit. Editing leaves the app password alone unless a new one is typed. */
function MailboxForm({ mailbox, boards, instantly, onDone }: { mailbox: Mailbox | null; boards: BoardOption[]; instantly: boolean; onDone: () => void }) {
  const id = useId();
  const [address, setAddress] = useState(mailbox?.address ?? "");
  const [name, setName] = useState(mailbox?.name ?? "");
  const [password, setPassword] = useState("");
  const [signature, setSignature] = useState(mailbox?.signature ?? "");
  // A team with one board connects to it without a click.
  const [ticked, setTicked] = useState<string[]>(() => (mailbox ? mailbox.boards.map((b) => b.id) : boards.length === 1 ? [boards[0]!.id] : []));
  const [chosen, setChosen] = useState(mailbox?.boardId ?? "");
  const [warmupTag, setWarmupTag] = useState(mailbox?.warmupTag ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const groups = groupByWorkspace(boards);
  const sent = boardsInput(ticked, chosen, boards);
  const ready = sent !== null && (mailbox ? name.trim() !== "" : canConnect({ address, name, password }));

  function tick(boardId: string, on: boolean) {
    setTicked((list) => (on ? [...list.filter((b) => b !== boardId), boardId] : list.filter((b) => b !== boardId)));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy || !sent) return;
    setBusy(true);
    setError(null);
    const res = mailbox
      ? await uiCall("mailboxes.update", {
        mailboxId: mailbox.id, name: name.trim(), signature, warmupTag: warmupTag.trim(), ...sent, ...(password.trim() ? { password } : {}),
      })
      : await uiCall("mailboxes.connect", { address: address.trim(), name: name.trim(), password, signature, ...sent });
    // The warm-up tag is set by update; a new mailbox gets it straight after it connects.
    const tagged = !mailbox && res.ok && warmupTag.trim() !== ""
      ? await uiCall("mailboxes.update", { mailboxId: res.data.id, warmupTag: warmupTag.trim() })
      : null;
    setBusy(false);
    // Google's reason (a wrong app password, All Mail hidden) stays in the form, next to the field to fix.
    if (!res.ok) return void setError(res.message);
    if (tagged && !tagged.ok) toast.error(tagged.message);
    toast.success(mailbox ? "Saved" : `${res.data.address} is connected`);
    onDone();
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{mailbox ? `Edit ${mailbox.address}` : "Connect a mailbox"}</DialogTitle>
        <DialogDescription>
          Tuesday signs in to Google with an app password, reads the mailbox&apos;s mail to and from the boards&apos; Email addresses, and sends replies from it.
        </DialogDescription>
      </DialogHeader>
      {/* From md two columns: the account on the left, the boards its mail goes to on the right. */}
      <div className="grid gap-4 md:grid-cols-2 md:gap-x-8">
        <div className="min-w-0 space-y-4">
          {mailbox ? null : (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-address`}>Email address</Label>
              <Input id={`${id}-address`} type="email" autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)}
                placeholder="you@company.com" className="pointer-coarse:h-11" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-name`}>Name recipients see</Label>
            <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="pointer-coarse:h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-password`}>{mailbox ? "New app password" : "App password"}</Label>
            <Input id={`${id}-password`} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)}
              aria-describedby={`${id}-password-help`} aria-invalid={error !== null} className="pointer-coarse:h-11" />
            <p id={`${id}-password-help`} className="text-xs text-muted-foreground">
              {mailbox ? "Leave empty to keep the current one. " : null}
              Create one at{" "}
              <a className="text-primary underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">myaccount.google.com/apppasswords</a>.
              The account needs 2-Step Verification, and All Mail must be shown in IMAP (Gmail → Settings → Labels).
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-signature`}>Signature</Label>
            <Textarea id={`${id}-signature`} value={signature} onChange={(e) => setSignature(e.target.value)} rows={3} maxLength={2000} />
          </div>
        </div>
        <div className="min-w-0 space-y-4">
          <fieldset className="space-y-1.5" aria-describedby={`${id}-boards-help`}>
            <legend className="text-sm leading-none font-medium">Boards</legend>
            {boards.length === 0 ? null : <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border px-3 py-2">
              {groups.map((g) => (
                <div key={g.workspace} role="group" aria-label={groups.length > 1 ? g.workspace : undefined}>
                  {groups.length > 1 ? <p className="text-xs text-muted-foreground">{g.workspace}</p> : null}
                  <ul>
                    {g.boards.map((b) => (
                      <li key={b.id}>
                        <label className="flex min-h-8 items-center gap-2 text-sm pointer-coarse:min-h-11">
                          <Checkbox checked={ticked.includes(b.id)} onCheckedChange={(v) => tick(b.id, v === true)} />
                          <span className="truncate">{b.name}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>}
            <p id={`${id}-boards-help`} className="text-xs text-muted-foreground">
              {boards.length === 0 ? "Your team has no boards yet. " : null}
              With no board, the mailbox is connected and reads no mail until you add one here.
            </p>
          </fieldset>
          {ticked.length > 1 ? (
            <div className="space-y-1.5">
              <Label id={`${id}-new-people`}>New people go to</Label>
              <Select value={newPeopleBoard(ticked, chosen)} onValueChange={setChosen}>
                <SelectTrigger aria-labelledby={`${id}-new-people`} className="w-full pointer-coarse:h-11"><SelectValue placeholder="Choose a board" /></SelectTrigger>
                <SelectContent>
                  {boards.filter((b) => ticked.includes(b.id)).map((b) => (
                    <SelectItem key={b.id} value={b.id} className="pointer-coarse:min-h-11">{groups.length > 1 ? `${b.workspace} · ${b.name}` : b.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <WarmupTagField mailboxId={mailbox?.id ?? null} instantly={instantly} value={warmupTag} onChange={setWarmupTag} />
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <DialogFooter>
        <Button type="submit" disabled={!ready || busy} className="pointer-coarse:h-11">{busy ? "Checking with Google…" : mailbox ? "Save mailbox" : "Connect mailbox"}</Button>
      </DialogFooter>
    </form>
  );
}

/** The warm-up tag, and (editing, with an Instantly lookup) a button that reads it from Instantly into the field. */
function WarmupTagField({ mailboxId, instantly, value, onChange }: { mailboxId: string | null; instantly: boolean; value: string; onChange: (v: string) => void }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  // Instantly's answer when it has no tag (a plain line), or why it couldn't be asked (a problem).
  const [message, setMessage] = useState<{ text: string; problem: boolean } | null>(null);

  async function read() {
    if (busy || !mailboxId) return;
    setBusy(true);
    setMessage(null);
    const res = await uiCall("mailboxes.readWarmupTag", { mailboxId });
    setBusy(false);
    if (!res.ok) return void setMessage({ text: res.message, problem: true });
    const answer = warmupAnswer(res.data);
    if (answer.tag) onChange(answer.tag);
    setMessage(answer.message ? { text: answer.message, problem: false } : null);
  }

  function type(v: string) {
    setMessage(null);
    onChange(v);
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-tag`}>Warm-up tag</Label>
      <div className="flex gap-2">
        <Input id={`${id}-tag`} value={value} onChange={(e) => type(e.target.value)} maxLength={100} autoComplete="off"
          aria-describedby={`${id}-tag-help`} className="pointer-coarse:h-11" />
        {mailboxId && instantly ? (
          <Button type="button" variant="outline" disabled={busy} className="shrink-0 pointer-coarse:h-11" onClick={() => void read()}>
            {busy ? "Reading…" : "Read it from Instantly"}
          </Button>
        ) : null}
      </div>
      <p id={`${id}-tag-help`} className="text-xs text-muted-foreground">Mail that contains this tag is skipped. Instantly&apos;s warm-up emails carry one.</p>
      {message ? <p role="status" className={message.problem ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{message.text}</p> : null}
    </div>
  );
}
