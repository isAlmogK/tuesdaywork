"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { uiCall } from "@/server/ui-call";
import { answerText, canSaveLookup, KIND_LABELS, lookupState, type LookupSource, usedByText } from "./lookup-format";

/** Settings → Email, second section: where email rules ask who a new sender is. */
export function LookupSettings({ sources }: { sources: LookupSource[] }) {
  const router = useRouter();
  // null: closed. "new": the add form. A lookup: its edit form.
  const [editing, setEditing] = useState<LookupSource | "new" | null>(null);
  const close = () => {
    setEditing(null);
    router.refresh();
  };

  async function remove(s: LookupSource) {
    const res = await uiCall("lookupSources.disconnect", { sourceId: s.id });
    if (!res.ok) return void toast.error(res.message);
    router.refresh();
  }

  return (
    <section aria-labelledby="lookups-heading" className="space-y-3 pt-6">
      <h3 id="lookups-heading" className="text-sm font-semibold">Sender lookups</h3>
      <p className="text-sm text-muted-foreground">
        When mail arrives from someone who isn&apos;t on the board, an automation rule can ask a lookup who they are and create the item with what it knows.
      </p>
      {sources.length === 0 ? (
        <p className="text-sm text-muted-foreground">No lookup yet.</p>
      ) : (
        <ul aria-label="Sender lookups" className="divide-y rounded-md border">
          {sources.map((s) => {
            const state = lookupState(s);
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-sm font-medium">{s.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{KIND_LABELS[s.kind]}{s.url ? ` · ${s.url}` : ""} · {state.label}</p>
                  {state.detail ? <p className="text-xs text-destructive">{state.detail}</p> : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => setEditing(s)}>Edit lookup</Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="outline" size="sm" className="pointer-coarse:h-11">Remove lookup</Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Remove {s.name}?</AlertDialogTitle>
                        <AlertDialogDescription>Tuesday deletes its {s.kind === "instantly" ? "API key" : "signing secret"}. {usedByText(s.rules)}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => void remove(s)}>Remove lookup</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button variant="outline" className="pointer-coarse:h-11" onClick={() => setEditing("new")}>Add lookup</Button>
      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open) close(); }}>
        <DialogContent className="sm:max-w-md">
          {editing !== null ? <LookupForm key={editing === "new" ? "new" : editing.id} source={editing === "new" ? null : editing} onDone={close} /> : null}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** Add (source is null) or edit. A new URL lookup shows its signing secret once, in place of the form. */
function LookupForm({ source, onDone }: { source: LookupSource | null; onDone: () => void }) {
  const id = useId();
  const [kind, setKind] = useState<LookupSource["kind"]>(source?.kind ?? "instantly");
  const [name, setName] = useState(source?.name ?? "Instantly");
  const [apiKey, setApiKey] = useState("");
  const [url, setUrl] = useState(source?.url ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const ready = source ? name.trim() !== "" && (kind === "instantly" || canSaveLookup({ kind, name, apiKey, url })) : canSaveLookup({ kind, name, apiKey, url });

  function pickKind(next: LookupSource["kind"]) {
    setKind(next);
    // The suggested name follows the kind until the admin types their own.
    if (name === "" || name === "Instantly") setName(next === "instantly" ? "Instantly" : "");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    if (source) {
      // Saving a URL again, even unchanged, makes a lookup that needed attention active.
      const res = await uiCall("lookupSources.update", {
        sourceId: source.id, name: name.trim(), ...(kind === "instantly" ? (apiKey.trim() ? { apiKey: apiKey.trim() } : {}) : { url: url.trim() }),
      });
      setBusy(false);
      if (!res.ok) return void setError(res.message);
      toast.success("Saved");
      return onDone();
    }
    const res = await uiCall("lookupSources.connect", { kind, name: name.trim(), ...(kind === "instantly" ? { apiKey: apiKey.trim() } : { url: url.trim() }) });
    setBusy(false);
    // The source's reason (a refused key) stays in the form, next to the field to fix.
    if (!res.ok) return void setError(res.message);
    if (res.data.signingSecret) return void setSecret(res.data.signingSecret);
    toast.success(`${res.data.source.name} is added`);
    onDone();
  }

  if (secret) {
    return (
      <div className="space-y-4">
        <DialogHeader>
          <DialogTitle>{name.trim()} is added</DialogTitle>
          <DialogDescription>Copy the signing secret now. Tuesday doesn&apos;t show it again.</DialogDescription>
        </DialogHeader>
        <p className="text-sm">Signing secret: <code className="break-all">{secret}</code></p>
        <p className="text-xs text-muted-foreground">Each request carries X-Tuesday-Signature: sha256=, the HMAC of the body with this secret.</p>
        <DialogFooter><Button className="pointer-coarse:h-11" onClick={onDone}>Done</Button></DialogFooter>
      </div>
    );
  }
  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <DialogHeader>
        <DialogTitle>{source ? `Edit ${source.name}` : "Add a lookup"}</DialogTitle>
        <DialogDescription>
          {kind === "instantly"
            ? "Tuesday asks Instantly for the lead with the sender's address: name, company, title, website, campaign and the reply's interest label."
            : "Tuesday POSTs { email, name, subject, mailbox, board } as JSON to your URL. Answer 404 for someone you don't know, or JSON with found: true and any of firstName, lastName, name, company, title, website, phone, linkedin, campaign, interest, fields."}
        </DialogDescription>
      </DialogHeader>
      {source ? null : (
        <div className="space-y-1.5">
          <Label id={`${id}-kind`}>Kind</Label>
          <Select value={kind} onValueChange={(v) => pickKind(v as LookupSource["kind"])}>
            <SelectTrigger aria-labelledby={`${id}-kind`} className="pointer-coarse:h-11"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="instantly" className="pointer-coarse:min-h-11">{KIND_LABELS.instantly}</SelectItem>
              <SelectItem value="url" className="pointer-coarse:min-h-11">{KIND_LABELS.url}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-name`}>Name</Label>
        <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} className="pointer-coarse:h-11" />
      </div>
      {kind === "instantly" ? (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-key`}>{source ? "New API key" : "API key"}</Label>
          <Input id={`${id}-key`} type="password" autoComplete="off" value={apiKey} onChange={(e) => setApiKey(e.target.value)}
            aria-describedby={`${id}-key-help`} aria-invalid={error !== null} className="pointer-coarse:h-11" />
          <p id={`${id}-key-help`} className="text-xs text-muted-foreground">
            {source ? "Leave empty to keep the current one. " : null}
            Create one in Instantly → Settings → Integrations → API keys, with the scopes leads:read and campaigns:read.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-url`}>URL</Label>
          <Input id={`${id}-url`} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" aria-invalid={error !== null} className="pointer-coarse:h-11" />
        </div>
      )}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {source ? <TryLookup sourceId={source.id} /> : null}
      <DialogFooter>
        <Button type="submit" disabled={!ready || busy} className="pointer-coarse:h-11">{busy ? "Checking…" : source ? "Save lookup" : "Add lookup"}</Button>
      </DialogFooter>
    </form>
  );
}

/** Ask the saved lookup about one address, to see what it answers. Not a form of its own: it sits inside the edit form. */
function TryLookup({ sourceId }: { sourceId: string }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; problem: boolean } | null>(null);

  async function look() {
    if (busy || !/^\S+@\S+\.\S+$/.test(email.trim())) return;
    setBusy(true);
    const res = await uiCall("lookupSources.test", { sourceId, email: email.trim() });
    setBusy(false);
    setResult(res.ok ? { text: answerText(res.data.result), problem: false } : { text: res.message, problem: true });
  }

  return (
    <div className="space-y-1.5 border-t pt-4">
      <Label htmlFor={`${id}-try`}>Try an address</Label>
      <div className="flex gap-2">
        <Input id={`${id}-try`} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="someone@company.com" className="pointer-coarse:h-11"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void look(); } }} />
        <Button type="button" variant="outline" disabled={busy} className="pointer-coarse:h-11" onClick={() => void look()}>{busy ? "Looking…" : "Look up"}</Button>
      </div>
      {result ? <p role="status" className={result.problem ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{result.text}</p> : null}
    </div>
  );
}
