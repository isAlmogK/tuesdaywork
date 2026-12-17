"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";

export function ActivateTeam({ organizationId, name, next }: { organizationId: string; name: string; next: string | null }) {
  const router = useRouter();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void authClient.organization.setActive({ organizationId }).then(({ error }) => {
      if (error) {
        toast.error(error.message ?? "We couldn't open your team.");
        return;
      }
      router.replace(next ?? "/");
      router.refresh();
    });
  }, [organizationId, router, next]);

  return <p className="text-sm text-muted-foreground">Opening {name}…</p>;
}
