"use client";

import { type ComponentProps, type ReactNode, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Toolbar dropdowns grow with their value up to 12rem, then the value ends in an ellipsis. */
export const SELECT_CLASS = "h-7 w-auto min-w-28 max-w-48";

const WIDE = "(min-width: 80rem)";
const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
/** True from 1280px (`xl`), where the label is visible; false on the server. */
const useWide = () => useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false);

/**
 * A toolbar trigger; a count (active rules) shows as a badge and makes the button stand out. Below 1280px (`xl`) it
 * shows only its icon and count, and a tooltip gives the label; the accessible name is the same at every width.
 * Props (and the ref) from a Radix `asChild` trigger pass through to the Button.
 */
export function ToolbarButton({ icon, label, count = 0, ...props }: ComponentProps<typeof Button> & { icon: ReactNode; label: string; count?: number }) {
  const name = count > 0 ? `${label}, ${count} active` : label;
  const wide = useWide();
  const button = (
    <Button size="sm" variant={count > 0 ? "secondary" : "ghost"} aria-label={name} {...props}>
      {icon}
      <span className="hidden xl:inline">{label}</span>
      {count > 0 ? <span className="rounded-sm bg-background px-1.5 text-xs tabular-nums">{count}</span> : null}
    </Button>
  );
  // With the label showing, a tooltip would only repeat the name (and screen readers would hear it twice).
  if (wide) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}
