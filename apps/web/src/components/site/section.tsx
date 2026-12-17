import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** The page's one measure: 16px gutters on phones, a 76rem column on wide screens. */
export function Container({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[76rem] px-4 sm:px-6 lg:px-10", className)}>{children}</div>;
}

/** Section headings share one size so the scale stays strict: display (h1), this (h2), 18px (h3), 17px body. */
export const h2Class = "text-balance text-[length:var(--site-title)] leading-[1.08] font-bold tracking-[-0.025em]";
export const h3Class = "text-lg leading-snug font-semibold tracking-[-0.01em]";
export const bodyClass = "text-pretty text-[1.0625rem] leading-[1.65]";
export const ledeClass = "text-pretty text-[length:var(--site-lede)] leading-[1.45]";
