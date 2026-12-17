"use client";

import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/sign-out";

/** Onboarding, Tuesday Cloud: someone signed in with a personal address is nudged to a work one. It never blocks. */
export function WorkEmailNudge({ email }: { email: string }) {
  return (
    <section aria-label="Work email" className="mb-6 space-y-3 border-b pb-6 text-sm">
      <p className="text-muted-foreground">You&apos;re signed in as {email}. A work address makes it easier for your team to find you.</p>
      <Button variant="outline" className="pointer-coarse:h-11" onClick={() => void signOut()}>Use a work email</Button>
    </section>
  );
}
