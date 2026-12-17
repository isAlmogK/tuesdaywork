"use client";

import { LogOutIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/sign-out";

/** The plan screen's Sign out: the sidebar and its Account menu aren't there. */
export function SignOutButton() {
  return (
    <Button variant="ghost" className="pointer-coarse:h-11" aria-label="Sign out" onClick={() => void signOut()}>
      <LogOutIcon />
      <span className="hidden sm:inline">Sign out</span>
    </Button>
  );
}
