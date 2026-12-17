"use client";

import { CircleHelpIcon, ExternalLinkIcon, KeyboardIcon, LifeBuoyIcon, PlugIcon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { openPageShortcuts, pageHasShortcuts } from "./palette-commands";
import { fallbackHref, OPEN_SUPPORT, type SupportInfo } from "./support-info";

const ROW = "pointer-coarse:min-h-11";

/**
 * Help, at the foot of the sidebar (`row`) and on the hidden sidebar's rail (`rail`): Contact support, Keyboard shortcuts
 * (where the page has them) and Connect an AI app. Contact support opens the support dialog (SupportDialog, mounted once
 * in the layout); with no support form it links to the contact email (Tuesday Cloud) or GitHub issues (self-hosted).
 * Rows marked data-closes-sidebar close the narrow screen's sidebar sheet.
 */
export function HelpMenu({ info, variant, triggerClassName }: { info: SupportInfo; variant: "row" | "rail"; triggerClassName?: string }) {
  const [shortcuts, setShortcuts] = useState(false);
  /** Run once the menu has closed and focus is back on Help (the shortcuts list closes if focus moves after it opens). */
  const pending = useRef<(() => void) | null>(null);

  const trigger = variant === "row" ? (
    <DropdownMenuTrigger className={triggerClassName}>
      <CircleHelpIcon />
      <span className="flex-1 truncate text-left">Help</span>
    </DropdownMenuTrigger>
  ) : (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger aria-label="Help" className={triggerClassName}>
          <CircleHelpIcon />
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <TooltipContent side="right">Help</TooltipContent>
    </Tooltip>
  );

  return (
    <DropdownMenu modal={false} onOpenChange={(open) => { if (open) setShortcuts(pageHasShortcuts()); }}>
      {trigger}
      <DropdownMenuContent
        side={variant === "row" ? "top" : "right"}
        align={variant === "row" ? "start" : "end"}
        className="min-w-56"
        onCloseAutoFocus={() => {
          const run = pending.current;
          pending.current = null;
          if (run) setTimeout(run, 0);
        }}
      >
        <SupportItem info={info} />
        {shortcuts ? (
          <DropdownMenuItem className={ROW} onSelect={() => { pending.current = openPageShortcuts; }}>
            <KeyboardIcon />
            Keyboard shortcuts
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem asChild className={ROW}>
          <Link href="/settings/connect" data-closes-sidebar=""><PlugIcon />Connect an AI app</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SupportItem({ info }: { info: SupportInfo }) {
  if (info.available) {
    return (
      <DropdownMenuItem className={ROW} data-closes-sidebar="" onSelect={() => window.dispatchEvent(new Event(OPEN_SUPPORT))}>
        <LifeBuoyIcon />
        Contact support
      </DropdownMenuItem>
    );
  }
  const fallback = info.fallback;
  if (!fallback) return null;
  return (
    <DropdownMenuItem asChild className={ROW}>
      {fallback.kind === "email" ? (
        <a href={fallbackHref(fallback)} data-closes-sidebar=""><LifeBuoyIcon />Contact support</a>
      ) : (
        <a href={fallback.url} target="_blank" rel="noreferrer" data-closes-sidebar="">
          <LifeBuoyIcon />
          <span className="flex-1">Report an issue</span>
          <ExternalLinkIcon className="text-muted-foreground" />
        </a>
      )}
    </DropdownMenuItem>
  );
}
