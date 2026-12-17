"use client";

import { ChevronsUpDownIcon, LogOutIcon, SlidersHorizontalIcon } from "lucide-react";
import Link from "next/link";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOut } from "@/lib/sign-out";

/** The name row at the foot of the sidebar: who is signed in, Preferences and Sign out. */
export function AccountMenu({ userName, userEmail }: { userName: string; userEmail: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-8 pointer-coarse:h-11 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-md px-2 text-left text-xs text-muted-foreground transition-colors duration-100 outline-none hover:bg-sidebar-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-sidebar-active data-[state=open]:text-foreground"
        aria-label={`Account menu, ${userName || userEmail}`}
        title={userEmail}
      >
        {/* The person's name, or their email when they haven't set one. */}
        <span className="min-w-0 flex-1 truncate">{userName || userEmail}</span>
        <ChevronsUpDownIcon className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top">
        <DropdownMenuLabel className="font-normal">
          {userName ? <div className="truncate text-sm font-medium text-foreground">{userName}</div> : null}
          <div className="truncate text-xs text-muted-foreground">{userEmail}</div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild><Link href="/settings/preferences"><SlidersHorizontalIcon />Preferences</Link></DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void signOut()}><LogOutIcon />Sign out</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
