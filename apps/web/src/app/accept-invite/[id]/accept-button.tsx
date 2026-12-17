"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { acceptError } from "@/lib/plan-text";
import { cn } from "@/lib/utils";

/** team: the team's name, for the refusal when its plan has no room. */
export function AcceptButton({ invitationId, team, label = "Accept invitation", ariaLabel, redirectTo = "/", className }: {
  invitationId: string; team: string; label?: string; ariaLabel?: string; redirectTo?: string; className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function accept() {
    setBusy(true);
    // Accepting also makes the joined team the active one.
    const { error } = await authClient.organization.acceptInvitation({ invitationId });
    if (error) {
      setBusy(false);
      return void toast.error(acceptError(error, team));
    }
    router.replace(redirectTo);
    router.refresh();
  }

  return (
    <Button className={cn("w-full", className)} aria-label={ariaLabel} disabled={busy} onClick={() => void accept()}>
      {busy ? "Joining…" : label}
    </Button>
  );
}
