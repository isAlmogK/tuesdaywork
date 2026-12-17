"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { oauthQuery, postOAuthStep } from "@/lib/oauth-consent";

export function TeamPicker({ teams }: { teams: { id: string; name: string }[] }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function choose(organizationId: string) {
    setBusy(organizationId);
    // The grant is bound to the active team at consent (core's consentReferenceId).
    const { error } = await authClient.organization.setActive({ organizationId });
    if (error) {
      setBusy(null);
      return void toast.error(error.message ?? "We couldn't switch teams.");
    }
    const next = await postOAuthStep("/api/auth/oauth2/continue", { postLogin: true, oauth_query: oauthQuery(window.location.search) });
    if (!next.ok) {
      setBusy(null);
      return void toast.error(next.message);
    }
    window.location.assign(next.url); // the consent page
  }

  return (
    <ul aria-label="Teams" className="space-y-2">
      {teams.map((team) => (
        <li key={team.id}>
          <Button className="w-full justify-start" variant="outline" disabled={busy !== null} onClick={() => void choose(team.id)}>
            {busy === team.id ? "Switching…" : team.name}
          </Button>
        </li>
      ))}
    </ul>
  );
}
