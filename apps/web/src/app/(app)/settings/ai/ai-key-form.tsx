"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uiCall } from "@/server/ui-call";
import { ConfirmButton } from "../connect/connections-list";
import { type SavedKey, keyRow } from "./key-row";

function KeyField({ busy, onSave, onCancel }: { busy: boolean; onSave(key: string): void; onCancel?: () => void }) {
  const [key, setKey] = useState("");
  return (
    <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (key.trim()) onSave(key.trim()); }}>
      <Input type="password" aria-label="Anthropic API key" placeholder="sk-ant-…" autoComplete="off" className="basis-full sm:flex-1 sm:basis-0" autoFocus={Boolean(onCancel)} value={key} onChange={(e) => setKey(e.target.value)} />
      <Button type="submit" disabled={busy || !key.trim()}>Save and test</Button>
      {onCancel ? <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button> : null}
    </form>
  );
}

export function AiKeyForm({ initialKey }: { initialKey: SavedKey | null }) {
  const [saved, setSaved] = useState(initialKey);
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(next: string | null) {
    setBusy(true);
    const res = await uiCall("settings.setAiKey", { key: next });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    setSaved(res.data.key);
    setReplacing(false);
    toast.success(res.data.aiKeySet ? "Key checked and saved" : "Key removed. AI is off for this team");
  }

  if (!saved) {
    return (
      <div className="space-y-3">
        <p className="text-sm">No key is saved.</p>
        <KeyField busy={busy} onSave={(key) => void save(key)} />
      </div>
    );
  }
  const row = keyRow(saved);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm">
        <div className="min-w-0 break-words max-sm:basis-full">
          <p>
            <span className="font-medium">Anthropic</span>
            {row.ending ? <> · ends in <code>{row.ending}</code></> : null}
          </p>
          {row.ending ? null : <p className="text-xs text-muted-foreground">This key can't be read. Add it again.</p>}
          {row.added ? <p className="text-xs text-muted-foreground">{row.added}</p> : null}
        </div>
        <div className="flex shrink-0 gap-1 max-sm:-ml-2">
          <Button size="xs" variant="ghost" disabled={busy || replacing} onClick={() => setReplacing(true)}>Replace</Button>
          <ConfirmButton
            label="Remove"
            title="Remove the Anthropic key?"
            body="Tuesday stops reading email replies and planning with AI. You can add a key again at any time."
            onConfirm={() => save(null)}
          />
        </div>
      </div>
      {replacing ? <KeyField busy={busy} onSave={(key) => void save(key)} onCancel={() => setReplacing(false)} /> : null}
    </div>
  );
}
