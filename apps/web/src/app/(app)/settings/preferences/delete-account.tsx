"use client";

import { useId, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { emailMatches } from "@/lib/plan-text";
import { deleteAccount } from "@/server/plan";

/**
 * Delete my account (Settings → Preferences and the plan screen). Waits for the person's email address to be typed; the
 * server checks it again. An only owner is told which teams to hand over or delete first, in the dialog. Afterwards the
 * browser signs out to the landing page.
 */
export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm(typed: string) {
    setBusy(true);
    setError(null);
    const res = await deleteAccount(typed);
    if (!res.ok) {
      setBusy(false);
      return setError(res.message);
    }
    // The session went with the account; this clears the browser's cookie. A failure changes nothing.
    await authClient.signOut().catch(() => undefined);
    window.location.assign("/");
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (busy) return; setOpen(o); if (!o) setError(null); }}>
      <AlertDialogTrigger asChild>
        <Button variant="outline">Delete my account</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <ConfirmEmail email={email} busy={busy} error={error} onConfirm={(typed) => void confirm(typed)} />
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ConfirmEmail({ email, busy, error, onConfirm }: { email: string; busy: boolean; error: string | null; onConfirm(typed: string): void }) {
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const ok = emailMatches(typed, email) && !busy;
  return (
    <>
      <AlertDialogHeader>
        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
        <AlertDialogDescription>
          You leave every team you&apos;re in, and your sign-in, preferences and tokens are deleted. Your comments stay,
          shown as Deleted user. This can&apos;t be undone.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="space-y-2">
        <Label htmlFor={inputId} className="block font-normal leading-normal">
          Type <span className="font-medium break-all">{email}</span> to confirm
        </Label>
        <Input
          id={inputId}
          type="email"
          value={typed}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && ok) {
              e.preventDefault();
              onConfirm(typed);
            }
          }}
        />
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" disabled={!ok} onClick={(e) => { e.preventDefault(); onConfirm(typed); }}>
          {busy ? "Deleting…" : "Delete my account"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </>
  );
}
