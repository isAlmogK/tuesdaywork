"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { teamSlug } from "@/lib/auth-helpers";

/** Onboarding's form, also in the team menu's "Create another team" dialog (which passes onCreated). */
export function CreateTeamForm({ next, onCreated }: { next: string | null; onCreated?: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    // organization.create also makes the new team the active one.
    const { error } = await authClient.organization.create({ name: trimmed, slug: teamSlug(trimmed) });
    if (error) {
      setBusy(false);
      toast.error(error.message ?? "We couldn't create the team.");
      return;
    }
    if (onCreated) return onCreated();
    router.replace(next ?? "/");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="team-name">Team name</Label>
        <Input id="team-name" required autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Marketing" />
      </div>
      <Button type="submit" className="w-full" disabled={busy}>{busy ? "Creating…" : "Create team"}</Button>
    </form>
  );
}
