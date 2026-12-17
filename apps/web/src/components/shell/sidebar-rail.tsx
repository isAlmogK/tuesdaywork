"use client";

import { HomeIcon, InboxIcon, SettingsIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import { AppearanceSquare } from "@/components/appearance/appearance-square";
import { countsOf } from "@/components/delete-workspace";
import { DeleteWorkspaceDialog, useDeleteWorkspace } from "@/components/delete-workspace-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SidebarWorkspace } from "@/lib/types";
import { cn } from "@/lib/utils";
import { uiCall } from "@/server/ui-call";
import { HelpMenu } from "./help-menu";
import { InboxBadge } from "./inbox-badge";
import { railActive, railTree, type RailNode } from "./sidebar-order";
import type { SupportInfo } from "./support-info";

const RAIL_BUTTON =
  "relative flex size-8 shrink-0 items-center justify-center rounded-md transition-colors duration-100 hover:bg-sidebar-active pointer-coarse:size-11 [&_svg]:size-4";
const ACTIVE = "bg-sidebar-active text-foreground";

/** One icon link on the hidden sidebar's strip, named by its tooltip and its accessible name. */
function RailLink({ href, label, active, children }: { href: string; label: string; active: boolean; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          href={href}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          className={cn(RAIL_BUTTON, active ? ACTIVE : "[&>svg]:text-muted-foreground")}
        >
          {children}
        </Link>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

const ROW = "pointer-coarse:min-h-11";
// Long lists scroll inside the menu rather than running off the screen.
const LIST = "max-h-(--radix-dropdown-menu-content-available-height) min-w-48 max-w-72 overflow-y-auto";

/** A workspace's folders and boards as menu rows: a board opens it, a folder opens a sub-menu of its own. */
function RailItems({ nodes, pathname, onOpen }: { nodes: RailNode[]; pathname: string; onOpen(): void }) {
  return nodes.map((n) => {
    if (n.kind === "board") {
      const href = `/boards/${n.board.id}`;
      const current = pathname === href || pathname.startsWith(`${href}/`);
      return (
        <DropdownMenuItem key={`b:${n.board.id}`} asChild onSelect={onOpen} className={cn(ROW, current && "font-medium")}>
          <Link href={href} aria-current={current ? "page" : undefined}>
            <AppearanceSquare icon={n.board.icon} color={n.board.color} />
            <span className="truncate">{n.board.name}</span>
          </Link>
        </DropdownMenuItem>
      );
    }
    return (
      <DropdownMenuSub key={`f:${n.folder.id}`}>
        <DropdownMenuSubTrigger className={cn(ROW, railActive(n.children, pathname) && "font-medium")}>
          <AppearanceSquare icon={n.folder.icon} color={n.folder.color} />
          <span className="truncate">{n.folder.name}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuPortal>
          <DropdownMenuSubContent className={LIST}>
            <RailItems nodes={n.children} pathname={pathname} onOpen={onOpen} />
          </DropdownMenuSubContent>
        </DropdownMenuPortal>
      </DropdownMenuSub>
    );
  });
}

/** A workspace's icon on the rail; it opens a menu of the workspace's folders and boards to its right. */
function RailWorkspace({ ws, pathname, canDelete }: { ws: SidebarWorkspace; pathname: string; canDelete: boolean }) {
  const nodes = railTree(ws);
  const deleteWorkspace = useDeleteWorkspace(uiCall);
  const [confirming, setConfirming] = useState(false);
  const href = `/workspaces/${ws.id}`;
  // Opening a board moves on to its page, so focus doesn't go back to the icon (that would reopen its tooltip).
  const opened = useRef(false);
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={ws.name}
                className={cn(RAIL_BUTTON, "outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-active", (railActive(nodes, pathname) || pathname === href) && ACTIVE)}
              >
                <AppearanceSquare icon={ws.icon} color={ws.color} />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{ws.name}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          side="right"
          align="start"
          className={cn("w-auto", LIST)}
          onCloseAutoFocus={(e) => {
            if (opened.current) e.preventDefault();
            opened.current = false;
          }}
        >
          <DropdownMenuItem asChild onSelect={() => { opened.current = true; }} className={cn(ROW, "font-medium")}>
            <Link href={href} aria-current={pathname === href ? "page" : undefined}>
              <span className="truncate">{ws.name}</span>
            </Link>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {nodes.length
            ? <RailItems nodes={nodes} pathname={pathname} onOpen={() => { opened.current = true; }} />
            : <DropdownMenuItem disabled className={cn(ROW, "text-muted-foreground data-disabled:opacity-100")}>No boards yet.</DropdownMenuItem>}
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" className={ROW} onSelect={() => setConfirming(true)}>
                <Trash2Icon />
                Delete workspace
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {/* Outside the menu, so it stays open once the menu closes. */}
      <DeleteWorkspaceDialog
        name={ws.name}
        counts={countsOf(ws)}
        open={confirming}
        onOpenChange={setConfirming}
        onConfirm={() => {
          setConfirming(false);
          void deleteWorkspace(ws);
        }}
      />
    </>
  );
}

/** The hidden sidebar's icons: My Work, Inbox, one per workspace (each opening a menu of its boards), Help, Settings. */
export function SidebarRail({ workspaces, pathname, canDelete, support, children }: {
  workspaces: SidebarWorkspace[]; pathname: string; support: SupportInfo;
  /** Admins see Delete workspace in each workspace's menu. */
  canDelete: boolean;
  /** The strip's empty part, which slides the full sidebar out on hover. */
  children: ReactNode;
}) {
  return (
    <>
      <div className="flex shrink-0 flex-col items-center gap-0.5">
        <RailLink href="/my-work" label="My Work" active={pathname === "/my-work"}><HomeIcon /></RailLink>
        <RailLink href="/inbox" label="Inbox" active={pathname === "/inbox"}><InboxIcon /><InboxBadge dot /></RailLink>
      </div>
      {workspaces.length ? <hr aria-hidden className="my-1 w-5 shrink-0 border-border" /> : null}
      <div aria-label="Workspaces" role="group" className="flex min-h-0 shrink flex-col items-center gap-0.5 overflow-y-auto [scrollbar-width:none]">
        {workspaces.map((ws) => <RailWorkspace key={ws.id} ws={ws} pathname={pathname} canDelete={canDelete} />)}
      </div>
      {children}
      <div className="flex shrink-0 flex-col items-center gap-0.5 pt-1">
        <HelpMenu
          info={support}
          variant="rail"
          triggerClassName={cn(RAIL_BUTTON, "cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-active [&>svg]:text-muted-foreground")}
        />
        <RailLink href="/settings" label="Settings" active={pathname.startsWith("/settings")}><SettingsIcon /></RailLink>
      </div>
    </>
  );
}
