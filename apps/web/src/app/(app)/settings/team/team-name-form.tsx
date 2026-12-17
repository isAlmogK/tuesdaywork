"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uiCall } from "@/server/ui-call";

export function TeamNameForm({ initial }: { initial: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const trimmed = name.trim();

  async function save() {
    setBusy(true);
    const res = await uiCall("team.rename", { name: trimmed });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    setSaved(res.data.name);
    setName(res.data.name);
    toast.success("Saved");
    router.refresh(); // the sidebar's team name
  }

  return (
    <form className="space-y-1 text-sm" onSubmit={(e) => { e.preventDefault(); if (trimmed && trimmed !== saved) void save(); }}>
      <label htmlFor="team-name-setting" className="block font-medium">Team name</label>
      <div className="flex max-w-sm gap-2">
        <Input id="team-name-setting" className="h-9" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" size="lg" disabled={busy || !trimmed || trimmed === saved}>{busy ? "Saving…" : "Save"}</Button>
      </div>
      <span className="block text-muted-foreground">Shown in the sidebar, invitation emails and when you connect an app.</span>
    </form>
  );
}
