"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { uiCall } from "@/server/ui-call";

type EmailPrefs = { mention: boolean; assigned: boolean; comment: boolean };
const ROWS: { kind: keyof EmailPrefs; label: string; hint?: string }[] = [
  { kind: "mention", label: "Someone mentions me" },
  { kind: "assigned", label: "I'm assigned an item" },
  { kind: "comment", label: "Someone comments on my item", hint: "Updates on items you're assigned to" },
];

export function EmailPrefsForm({ initial, enabled, teamName }: { initial: EmailPrefs; enabled: boolean; teamName: string }) {
  const [email, setEmail] = useState(initial);
  async function save(kind: keyof EmailPrefs, on: boolean) {
    setEmail((e) => ({ ...e, [kind]: on }));
    const res = await uiCall("prefs.update", { email: { [kind]: on } });
    if (!res.ok) {
      setEmail((e) => ({ ...e, [kind]: !on }));
      return void toast.error(res.message);
    }
    setEmail(res.data.email);
    toast.success("Saved");
  }
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium">Email me when</legend>
      {ROWS.map((r) => (
        <label key={r.kind} className="flex max-w-sm items-start justify-between gap-4 text-sm">
          <span>
            <span className="block">{r.label}</span>
            {r.hint ? <span className="block text-muted-foreground">{r.hint}</span> : null}
          </span>
          <Switch aria-label={r.label} checked={email[r.kind]} disabled={!enabled} onCheckedChange={(on) => void save(r.kind, on)} />
        </label>
      ))}
      <p className="text-sm text-muted-foreground">{enabled ? `For ${teamName}. Each team has its own settings.` : "Email isn't set up on this server."}</p>
    </fieldset>
  );
}
