"use client";

import { MoreHorizontalIcon } from "lucide-react";
import { useRef, useState } from "react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { solidColor } from "@/columns/shared/label-colors";
import { GROUP_COLORS } from "@/columns/shared/labels";
import type { Group } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { deleteGroupDescription, groupItemCounts, type GroupCounts } from "./group-delete";

/** steps: Move up and Move down, whether each can go and the move (past the neighbouring group). */
export function GroupMenu({ group, steps, onRename }: {
  group: Group; steps: { up: boolean; down: boolean; run(step: -1 | 1): void }; onRename(): void;
}) {
  const api = useBoardApi();
  const skipFocus = useRef(false);
  // The item count is taken when the confirm opens, from every item on the board (filters don't change it).
  const [counts, setCounts] = useState<GroupCounts>({ items: 0, subitems: 0 });
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={`${group.name} group menu`} className="text-muted-foreground">
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          onCloseAutoFocus={(e) => {
            if (skipFocus.current) {
              e.preventDefault();
              skipFocus.current = false;
            }
          }}
        >
          <DropdownMenuItem onSelect={() => { skipFocus.current = true; onRename(); }}>Rename group</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Color</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {GROUP_COLORS.map((color) => (
                <DropdownMenuItem key={color} onSelect={() => void api.updateGroup(group.id, { color })}>
                  <span className="size-3 rounded-sm" style={{ backgroundColor: solidColor(color) }} />
                  <span className="capitalize">{color}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!steps.up} onSelect={() => steps.run(-1)}>Move up</DropdownMenuItem>
          <DropdownMenuItem disabled={!steps.down} onSelect={() => steps.run(1)}>Move down</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void api.createGroup("New group")}>Add group</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              setCounts(groupItemCounts(api.items, group.id));
              setConfirming(true);
            }}
          >
            Delete group
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete the “{group.name}” group?</AlertDialogTitle>
            <AlertDialogDescription>{deleteGroupDescription(counts)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void api.deleteGroup(group.id)}>Delete group</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
