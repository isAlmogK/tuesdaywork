"use client";

import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";

/** Every team's My Work failed to load: say so and offer a retry. */
export function MyWorkLoadFailed() {
  const router = useRouter();
  return (
    <EmptyState message="Couldn't load My Work.">
      <Button variant="outline" onClick={() => router.refresh()}>Retry</Button>
    </EmptyState>
  );
}
