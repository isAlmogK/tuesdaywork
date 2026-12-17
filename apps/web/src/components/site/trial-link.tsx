"use client";

import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SIGN_UP } from "./content";
import { track } from "./track";

/** "Start your free trial", everywhere the site offers it. `source` says which one was clicked (analytics only). */
export function TrialLink({ source, variant, className, onNavigate }: {
  source: string; variant?: "outline"; className?: string; onNavigate?(): void;
}) {
  return (
    <Link
      href={SIGN_UP.href}
      className={cn(buttonVariants({ variant }), "h-11 px-5 text-base", className)}
      onClick={() => { track("trial_start", { source }); onNavigate?.(); }}
    >{SIGN_UP.cta}</Link>
  );
}
