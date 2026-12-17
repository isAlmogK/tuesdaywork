"use client";

import { FORM_ACCESS, MAX_REDIRECT_DELAY_SECONDS } from "@tuesday/core/form-text";
import { CopyIcon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useBuilder } from "./builder-context";
import { copyLink, pageOrigin } from "./copy-link";
import { delaySeconds, formUrl, setAfterSubmit } from "./draft";
import { DELETE_FORM_BODY, DELETE_FORM_TITLE } from "./form-top-bar";

/** Radix Select has no empty value: the board's first group (groupId null) is this one. */
const FIRST_GROUP = "first";
const ACCESS_LABEL = { public: "Anyone with the link", team: "Signed-in members of this team" } as const;

function FieldError({ message }: { message?: string }) {
  return message ? <p role="alert" className="text-xs text-destructive">{message}</p> : null;
}

/** Where items go, what happens after submit, who can answer, the link, and deleting the form. */
export function SettingsTab() {
  const b = useBuilder();
  const c = b.content;
  const [confirm, setConfirm] = useState<"delete" | "regenerate" | null>(null);
  const url = formUrl(pageOrigin(), b.form.token);
  const redirect = c.afterSubmit.redirectUrl ?? "";
  return (
    <div className="min-w-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[640px] space-y-8 px-4 py-8">
        <section className="space-y-1 text-sm">
          <label htmlFor="form-group" className="block font-medium">New items go to</label>
          <Select value={c.groupId ?? FIRST_GROUP} disabled={b.readOnly} onValueChange={(v) => b.edit({ ...c, groupId: v === FIRST_GROUP ? null : v })}>
            <SelectTrigger id="form-group" aria-invalid={b.errors.groupId ? true : undefined}><SelectValue placeholder="Choose a group" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={FIRST_GROUP}>The board's first group</SelectItem>
              {b.groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <FieldError message={b.errors.groupId} />
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-medium">After submit</h3>
          <label className="block space-y-1 text-sm">
            <span>Message</span>
            <Textarea rows={2} maxLength={1000} value={c.afterSubmit.text} disabled={b.readOnly} onChange={(e) => b.edit(setAfterSubmit(c, { text: e.target.value }))} onBlur={b.flush} />
          </label>
          <FieldError message={b.errors["afterSubmit.text"]} />
          <label className="block space-y-1 text-sm">
            <span>Redirect link (optional)</span>
            <Input type="url" inputMode="url" placeholder="https://" maxLength={2000} value={redirect} disabled={b.readOnly} onChange={(e) => b.edit(setAfterSubmit(c, { redirectUrl: e.target.value.trim() }))} onBlur={b.flush} />
          </label>
          <FieldError message={b.errors["afterSubmit.redirectUrl"]} />
          <div className="flex items-center gap-2 text-sm">
            <span>Go there after</span>
            <Input
              type="number" min={0} max={MAX_REDIRECT_DELAY_SECONDS} className="w-20" aria-label="Redirect delay in seconds"
              value={c.afterSubmit.redirectDelaySeconds ?? 0} disabled={b.readOnly || !redirect}
              onChange={(e) => b.edit(setAfterSubmit(c, { redirectDelaySeconds: delaySeconds(e.target.valueAsNumber) }))}
            />
            <span>seconds</span>
          </div>
        </section>

        <fieldset className="space-y-2 text-sm">
          <legend className="font-medium">Who can answer</legend>
          {FORM_ACCESS.map((access) => (
            <label key={access} className="flex items-center gap-2">
              <input type="radio" name="form-access" checked={c.access === access} disabled={b.readOnly} onChange={() => b.edit({ ...c, access })} />
              {ACCESS_LABEL[access]}
            </label>
          ))}
        </fieldset>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Link</h3>
          <div className="flex gap-2">
            <Input readOnly value={url} aria-label="Form link" className="text-xs" onFocus={(e) => e.currentTarget.select()} />
            <Button size="sm" variant="outline" onClick={() => void copyLink(url)}><CopyIcon /> Copy link</Button>
          </div>
          <Button size="sm" variant="ghost" disabled={b.readOnly} onClick={() => setConfirm("regenerate")}><RefreshCwIcon /> Regenerate link</Button>
        </section>

        <section className="space-y-2 border-t pt-6">
          <h3 className="text-sm font-medium">Delete form</h3>
          <p className="text-xs text-muted-foreground">The items it already created stay on the board.</p>
          <Button size="sm" variant="outline" disabled={b.readOnly} onClick={() => setConfirm("delete")}><Trash2Icon /> Delete form</Button>
        </section>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={(open) => { if (!open) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "delete" ? DELETE_FORM_TITLE : "Make a new link?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === "delete"
                ? DELETE_FORM_BODY
                : "The old link stops working at once. Anyone you sent it to will need the new one."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant={confirm === "delete" ? "destructive" : "default"} onClick={() => void (confirm === "delete" ? b.remove() : b.regenerate())}>
              {confirm === "delete" ? "Delete form" : "Make a new link"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
