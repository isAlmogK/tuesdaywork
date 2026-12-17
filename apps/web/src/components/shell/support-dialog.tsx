"use client";

import { ImagePlusIcon, LifeBuoyIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatSize, uploadSupportFile } from "@/files/upload";
import { cn } from "@/lib/utils";
import { sendSupport } from "@/server/support";
import {
  fallbackHref, isScreenshot, MAX_SCREENSHOT_MB, MAX_SCREENSHOTS, MAX_SUPPORT_MESSAGE, OPEN_SUPPORT, SCREENSHOT_TYPES, SENT_ALONG, sentLine, type SupportInfo,
} from "./support-info";

/** Upload tokens last 10 minutes; one kept for a retry is reused for 8. */
const REUSE_MS = 8 * 60 * 1000;

interface Shot { file: File; upload?: { token: string; at: number } }

/**
 * Contact support. Mounted once per screen; Help and the
 * command palette open it with OPEN_SUPPORT. A failed send keeps what was typed and shows why inside the dialog. With
 * no support form it says where to write instead.
 */
export function SupportDialog({ info, teamId }: { info: SupportInfo; teamId: string | null }) {
  const [open, setOpen] = useState(false);
  // Held here, not in the content (which unmounts on close), so closing and reopening keeps the draft.
  const draft = useDraft(open);
  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_SUPPORT, onOpen);
    return () => window.removeEventListener(OPEN_SUPPORT, onOpen);
  }, []);
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!draft.busy) setOpen(o); }}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!draft.busy}>
        {info.available ? <SupportForm info={info} teamId={teamId} draft={draft} onClose={() => setOpen(false)} /> : <Fallback info={info} />}
      </DialogContent>
    </Dialog>
  );
}

type Draft = ReturnType<typeof useDraft>;

/** The dialog's fields, kept while it is closed. After a sent request, closing starts a fresh one. */
function useDraft(open: boolean) {
  const [topic, setTopic] = useState("");
  const [message, setMessage] = useState("");
  const [shots, setShots] = useState<Shot[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  useEffect(() => {
    if (open || !sentTo) return;
    setTopic("");
    setMessage("");
    setShots([]);
    setError(null);
    setSentTo(null);
  }, [open, sentTo]);
  return { topic, setTopic, message, setMessage, shots, setShots, busy, setBusy, error, setError, sentTo, setSentTo };
}

function Fallback({ info }: { info: SupportInfo }) {
  const fallback = info.fallback;
  return (
    <DialogHeader>
      <DialogTitle>Contact support</DialogTitle>
      <DialogDescription>
        {fallback?.kind === "email" ? (
          <>Write to us at <a href={fallbackHref(fallback)} className="font-medium text-foreground">{fallback.email}</a>.</>
        ) : fallback?.kind === "github" ? (
          <>Report it on <a href={fallback.url} target="_blank" rel="noreferrer" className="font-medium text-foreground">GitHub issues</a>.</>
        ) : (
          "Support isn't set up on this server yet."
        )}
      </DialogDescription>
    </DialogHeader>
  );
}

function SupportForm({ info, teamId, draft, onClose }: { info: SupportInfo; teamId: string | null; draft: Draft; onClose(): void }) {
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const { topic, setTopic, message, setMessage, shots, setShots, busy, setBusy, error, setError, sentTo, setSentTo } = draft;

  function addFiles(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (fileInput.current) fileInput.current.value = "";
    if (picked.length === 0) return;
    if (picked.some((f) => !isScreenshot(f.type))) return setError("Attach PNG, JPEG, GIF, WebP or AVIF images.");
    if (picked.some((f) => f.size > MAX_SCREENSHOT_MB * 1024 * 1024)) return setError(`Each screenshot can be at most ${MAX_SCREENSHOT_MB} MB.`);
    if (shots.length + picked.length > MAX_SCREENSHOTS) return setError(`Attach at most ${MAX_SCREENSHOTS} screenshots.`);
    setError(null);
    setShots([...shots, ...picked.map((file) => ({ file }))]);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!message.trim()) return setError("Write a message.");
    setBusy(true);
    setError(null);
    // Screenshots go to storage first; one uploaded for an earlier try is reused while its token is fresh.
    const next = [...shots];
    for (let i = 0; i < next.length; i++) {
      const shot = next[i]!;
      if (shot.upload && Date.now() - shot.upload.at < REUSE_MS) continue;
      const res = await uploadSupportFile(shot.file);
      if (!res.ok) {
        setShots(next);
        setBusy(false);
        return setError(res.message);
      }
      next[i] = { file: shot.file, upload: { token: res.data.upload, at: Date.now() } };
    }
    setShots(next);
    const res = await sendSupport({
      teamId, topic: topic || null, message, page: window.location.pathname, uploads: next.map((s) => s.upload!.token),
    }).catch(() => ({ ok: false as const, message: "We couldn't send that. Check your connection and try again." }));
    setBusy(false);
    if (!res.ok) return setError(res.message);
    setSentTo(res.data.email);
  }

  if (sentTo) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Request sent</DialogTitle>
          <DialogDescription role="status">{sentLine(sentTo)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" className="pointer-coarse:h-11" onClick={onClose}>Done</Button>
        </DialogFooter>
      </>
    );
  }

  const field = (name: string) => `${id}-${name}`;
  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      <DialogHeader>
        <DialogTitle>Contact support</DialogTitle>
        <DialogDescription>Tell us what happened or what you need. We read every request.</DialogDescription>
      </DialogHeader>
      {info.topics.length ? (
        <div className="space-y-1.5">
          <Label htmlFor={field("topic")}>Topic</Label>
          <Select value={topic} onValueChange={setTopic} disabled={busy}>
            <SelectTrigger id={field("topic")} className="w-full pointer-coarse:h-11"><SelectValue placeholder="Choose a topic" /></SelectTrigger>
            <SelectContent>
              {info.topics.map((t) => <SelectItem key={t.id} value={t.id} className="pointer-coarse:min-h-11">{t.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <div className="space-y-1.5">
        <Label htmlFor={field("message")}>Message</Label>
        <Textarea
          id={field("message")} required rows={6} maxLength={MAX_SUPPORT_MESSAGE} disabled={busy} value={message}
          className="max-h-[40dvh] min-h-32" onChange={(e) => setMessage(e.target.value)}
        />
      </div>
      {info.screenshots ? (
        <div className="space-y-2">
          <input
            ref={fileInput} type="file" multiple accept={SCREENSHOT_TYPES} className="sr-only" tabIndex={-1}
            aria-hidden onChange={(e) => addFiles(e.target.files)}
          />
          {shots.length ? (
            <ul className="space-y-1" aria-label="Screenshots">
              {shots.map((s, i) => (
                <li key={`${s.file.name}-${i}`} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
                  <span className="min-w-0 flex-1 truncate">{s.file.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{formatSize(s.file.size)}</span>
                  <Button
                    type="button" size="icon-xs" variant="ghost" aria-label={`Remove ${s.file.name}`} disabled={busy}
                    className="pointer-coarse:size-11" onClick={() => setShots(shots.filter((_, j) => j !== i))}
                  >
                    <XIcon />
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {shots.length < MAX_SCREENSHOTS ? (
            <Button type="button" variant="outline" size="sm" disabled={busy} className="pointer-coarse:h-11" onClick={() => fileInput.current?.click()}>
              <ImagePlusIcon />
              {shots.length ? "Add another screenshot" : "Add screenshots"}
            </Button>
          ) : null}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">{SENT_ALONG}</p>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy} className="pointer-coarse:h-11" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy} className="pointer-coarse:h-11">{busy ? "Sending…" : "Send request"}</Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Contact support as a button, for screens without the sidebar's Help (the plan screen, where a locked team lands). With
 * no support form it is a link to the fallback; with no fallback either, nothing.
 */
export function ContactSupportButton({ info }: { info: SupportInfo }) {
  const content = (
    <>
      <LifeBuoyIcon />
      <span className="hidden sm:inline">Contact support</span>
    </>
  );
  const className = cn(buttonVariants({ variant: "ghost" }), "pointer-coarse:h-11");
  if (info.available) {
    return (
      <Button variant="ghost" className="pointer-coarse:h-11" aria-label="Contact support" onClick={() => window.dispatchEvent(new Event(OPEN_SUPPORT))}>
        {content}
      </Button>
    );
  }
  if (!info.fallback) return null;
  return info.fallback.kind === "email"
    ? <a href={fallbackHref(info.fallback)} aria-label="Contact support" className={className}>{content}</a>
    : <a href={info.fallback.url} target="_blank" rel="noreferrer" aria-label="Contact support" className={className}>{content}</a>;
}
