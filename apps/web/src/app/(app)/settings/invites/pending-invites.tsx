"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";

export interface PendingInvite { id: string; email: string; role: string; expiresAt: string }

export function PendingInvites({ invitations }: { invitations: PendingInvite[] }) {
  const router = useRouter();
  if (invitations.length === 0) return null;

  async function cancel(invitationId: string) {
    const { error } = await authClient.organization.cancelInvitation({ invitationId });
    if (error) return void toast.error(error.message ?? "We couldn't cancel the invitation.");
    router.refresh();
  }

  return (
    <ul aria-label="Pending invitations" className="divide-y rounded-lg border text-sm">
      {invitations.map((inv) => (
        <li key={inv.id} className="flex items-center justify-between gap-3 px-3 py-2">
          <span>
            {inv.email} <span className="text-muted-foreground">· {inv.role} · expires {new Date(inv.expiresAt).toLocaleDateString()}</span>
          </span>
          <Button size="xs" variant="ghost" onClick={() => void cancel(inv.id)}>Cancel</Button>
        </li>
      ))}
    </ul>
  );
}
