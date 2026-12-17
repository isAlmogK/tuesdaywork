"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { oauthQuery, postOAuthStep } from "@/lib/oauth-consent";

export function ConsentButtons() {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);

  async function answer(accept: boolean) {
    setBusy(accept ? "approve" : "deny");
    // The signed query goes back exactly as received; a same-origin fetch POST carries the Origin header.
    const next = await postOAuthStep("/api/auth/oauth2/consent", { accept, oauth_query: oauthQuery(window.location.search) });
    if (!next.ok) {
      setBusy(null);
      return void toast.error(next.message);
    }
    window.location.assign(next.url); // back to the app, with a code or with error=access_denied
  }

  return (
    <div className="flex gap-2">
      <Button className="flex-1" variant="outline" disabled={busy !== null} onClick={() => void answer(false)}>
        {busy === "deny" ? "Denying…" : "Deny"}
      </Button>
      <Button className="flex-1" disabled={busy !== null} onClick={() => void answer(true)}>
        {busy === "approve" ? "Connecting…" : "Approve"}
      </Button>
    </div>
  );
}
