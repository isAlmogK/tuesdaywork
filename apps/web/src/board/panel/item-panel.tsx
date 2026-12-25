"use client";

import type { ReactNode } from "react";
import { InlineEdit } from "@/components/inline-edit";
import { Maximize2Icon, Minimize2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Item } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { isTempId } from "../items-store";
import { closeItem, openItem, useBoardUrl } from "../url-actions";
import { Activity } from "./activity";
import { Comments, useItemComments } from "./comments";
import { emailCount, initialTab, showEmailsTab, tabName } from "./email-format";
import { EmailThreads } from "./email-threads";
import { useItemEmails } from "./emails";
import { CopyForAiButton } from "./copy-for-ai-button";
import { DeleteItemButton } from "./delete-item-button";
import { ItemFields } from "./item-fields";
import { ItemFiles } from "./item-files";
import { PanelExpandedProvider, usePanelExpanded } from "./panel-expand";
import { PanelSubitems } from "./panel-subitems";

export function ItemPanel({ onOpenBoard, actions }: {
  onOpenBoard?: () => void;
  /** More header buttons, first in the row (My Work's Snooze). */
  actions?(itemId: string): ReactNode;
} = {}) {
  const api = useBoardApi();
  const { item: itemId } = useBoardUrl();
  const item = itemId ? api.itemsById[itemId] : undefined;
  const [expanded, toggleExpanded] = usePanelExpanded();
  return (
    <Sheet open={item !== undefined} onOpenChange={(open) => { if (!open) closeItem(); }}>
      {/* Opening focuses the panel, not its first button: a focused header icon would show its tooltip, and the first
          Escape would close that instead of the panel. Full width on a phone (the sheet's own w-3/4 from sm up).
          Expanded: up to 56rem, leaving at least a 3rem strip of the page (the width classes need the sheet's own
          data-[side=right] variants to win over them). */}
      <SheetContent side="right" showCloseButton={false}
        className={expanded
          ? "gap-0 p-0 data-[side=right]:w-full sm:max-w-4xl sm:data-[side=right]:w-[calc(100%-3rem)]"
          : "gap-0 p-0 data-[side=right]:w-full sm:max-w-xl sm:data-[side=right]:w-3/4"}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement | null)?.focus();
        }}>
        <PanelExpandedProvider value={expanded}>
          {item ? <ItemPanelBody key={item.id} item={item} onOpenBoard={onOpenBoard} actions={actions} expanded={expanded} onToggleExpanded={toggleExpanded} /> : null}
        </PanelExpandedProvider>
      </SheetContent>
    </Sheet>
  );
}

function ItemPanelBody({ item, onOpenBoard, actions, expanded, onToggleExpanded }: {
  item: Item; onOpenBoard?: () => void; actions?(itemId: string): ReactNode; expanded: boolean; onToggleExpanded: () => void;
}) {
  const api = useBoardApi();
  const parent = item.parentId ? api.itemsById[item.parentId] : undefined;
  const columns = item.parentId ? api.subitemColumns : api.itemColumns;
  const saved = !isTempId(item.id);
  const { tab, thread } = useBoardUrl();
  // Emails live on the item, not on a subitem. An Inbox entry about an email opens the item with ?tab=emails, on its
  // Emails tab. Both load here, for the tabs' counts.
  const emails = useItemEmails(saved && !item.parentId ? item.id : null);
  const updates = useItemComments(saved ? item.id : null);
  const withEmails = !item.parentId && (tab === "emails" || showEmailsTab(emails.data));
  const updateCount = updates.comments?.length ?? 0;
  const mailCount = emails.data ? emailCount(emails.data) : 0;
  const sizeLabel = expanded ? "Collapse panel" : "Expand panel";
  const groupName = api.board.groups.find((g) => g.id === (parent ?? item).groupId)?.name;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="gap-1 border-b p-4 pr-3">
        <SheetDescription className="sr-only">Values, subitems, updates, emails, files and activity for this item</SheetDescription>
        {parent ? (
          <button type="button" className="w-fit text-xs text-muted-foreground hover:underline" onClick={() => openItem(parent.id)}>
            Subitem of {parent.name}
          </button>
        ) : null}
        <div className="flex items-center gap-2">
          <SheetTitle className="min-w-0 flex-1 text-lg">
            <InlineEdit value={item.name} label="Item name" editOn="click" onSave={(name) => api.updateItem(item.id, { name })} />
          </SheetTitle>
          {/* Expand, Copy, Delete and Close share one row, one size and the title's centre line; 44px on a touch screen.
              Below sm the panel is full width already, so Expand hides. */}
          <div className="flex shrink-0 items-center gap-0.5 pointer-coarse:[&_button]:size-11">
            {actions?.(item.id)}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon-sm" variant="ghost" aria-label={sizeLabel} className="max-sm:hidden" onClick={onToggleExpanded}>
                  {expanded ? <Minimize2Icon /> : <Maximize2Icon />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{sizeLabel}</TooltipContent>
            </Tooltip>
            {saved ? <CopyForAiButton item={item} /> : null}
            {saved ? <DeleteItemButton item={item} /> : null}
            <SheetClose asChild>
              <Button size="icon-sm" variant="ghost" aria-label="Close">
                <XIcon />
              </Button>
            </SheetClose>
          </div>
        </div>
        {/* Where the item lives. On My Work the board name goes to the board. */}
        <p className="text-xs text-muted-foreground">
          {onOpenBoard ? (
            <button type="button" className="hover:underline" onClick={onOpenBoard}>{api.board.name}</button>
          ) : (
            api.board.name
          )}
          {groupName ? ` · ${groupName}` : null}
        </p>
      </SheetHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ItemFields item={item} columns={columns} />
        {item.parentId ? null : <PanelSubitems item={item} />}
        {saved ? (
          <Tabs key={item.id} defaultValue={initialTab(tab, Boolean(item.parentId))} className="border-t px-4 py-3">
            <TabsList className="w-full justify-start border-b">
              <TabsTrigger value="updates" aria-label={tabName("Updates", updateCount)}>Updates<TabCount n={updateCount} /></TabsTrigger>
              {/* The Emails tab can appear once the emails load; the tab you are on stays. */}
              {withEmails ? <TabsTrigger value="emails" aria-label={tabName("Emails", mailCount)}>Emails<TabCount n={mailCount} /></TabsTrigger> : null}
              <TabsTrigger value="files">Files</TabsTrigger>
              <TabsTrigger value="activity">Activity</TabsTrigger>
            </TabsList>
            {/* Updates and Emails stay mounted while hidden, so a half-written update or reply survives a change of tab.
                Hidden is display: none: nothing in them can be focused or read. Files and Activity load when opened. */}
            <TabsContent value="updates" forceMount className="data-[state=inactive]:hidden">
              <Comments itemId={item.id} comments={updates.comments} onPosted={updates.add} />
            </TabsContent>
            {withEmails ? (
              <TabsContent value="emails" forceMount className="data-[state=inactive]:hidden">
                <EmailThreads itemId={item.id} data={emails.data} failed={emails.failed} reload={emails.reload} linked={thread} />
              </TabsContent>
            ) : null}
            <TabsContent value="files"><ItemFiles itemId={item.id} /></TabsContent>
            <TabsContent value="activity"><Activity itemId={item.id} /></TabsContent>
          </Tabs>
        ) : (
          <p className="border-t px-4 py-3 text-sm text-muted-foreground">Saving…</p>
        )}
      </div>
    </div>
  );
}

/** A tab's count, muted after its name, when above zero. The trigger's aria-label carries it for screen readers. */
function TabCount({ n }: { n: number }) {
  return n > 0 ? <span className="tabular-nums text-muted-foreground">{n}</span> : null;
}
