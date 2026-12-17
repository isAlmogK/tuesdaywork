"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { uiCall } from "@/server/ui-call";

/** Creates a personal token and hands the plain value up once, for the token guide. */
export function NewTokenForm({ onCreated }: { onCreated(token: string): void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function create(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    const res = await uiCall("tokens.create", { name: trimmed });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    setName("");
    onCreated(res.data.token);
    router.refresh();
  }

  return (
    <form onSubmit={create} className="flex flex-wrap items-end gap-2">
      <div className="min-w-64 flex-1 space-y-1.5">
        <Label htmlFor="token-name">Token name</Label>
        <Input id="token-name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tuesday CLI on my laptop" />
      </div>
      <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create token"}</Button>
    </form>
  );
}
