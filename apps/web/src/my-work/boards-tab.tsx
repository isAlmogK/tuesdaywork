"use client";

import { CalendarClockIcon, ChevronDownIcon, ChevronRightIcon, EyeOffIcon, MoreHorizontalIcon } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { solidColor } from "@/columns/shared/label-colors";
import { EmptyState } from "@/components/empty-state";
import { useHideFromMyWork } from "@/components/hide-from-my-work";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { UiCaller } from "@/lib/call-context";
import { uiCallAs } from "@/server/ui-call";
import type { MyWorkBoard } from "./board-picker";
import { HIDDEN_BOARDS_KEY } from "./collapsed";
import type { BoardSection } from "./grouping";
import { MyWorkDatesDialog } from "./my-work-dates-dialog";
import { openAsTeam } from "./my-work-row";
import { MyWorkColumns, MyWorkSection } from "./my-work-section";
import type { MyWorkItem } from "./types";

const Square = ({ color }: { color: string }) => (
  <span aria-hidden className="size-3.5 shrink-0 rounded-[4px]" style={{ backgroundColor: solidColor(color) }} />
);

/** Hides or shows a board as its own team; the toast and Undo come from useHideFromMyWork. */
function useSetHidden(board: MyWorkBoard, onHidden: (boardId: string, hidden: boolean) => void) {
  const call = ((name, input) => uiCallAs(board.teamId, name, input)) as UiCaller;
  const setHidden = useHideFromMyWork(call);
  return async (hidden: boolean) => {
    onHidden(board.id, hidden); // at once
    if (!(await setHidden(board.id, hidden))) onHidden(board.id, !hidden); // a refused save (it toasts) puts it back
  };
}

function BoardActions({ board, activeTeamId, onHidden, onDatesChanged }: {
  board: MyWorkBoard; activeTeamId: string; onHidden(boardId: string, hidden: boolean): void; onDatesChanged(): void;
}) {
  const hide = useSetHidden(board, onHidden);
  const [datesOpen, setDatesOpen] = useState(false);
  return (
    <>
      {/* A plain link opens in the active team, so another team's board switches team first, like a row's link. */}
      <Link href={`/boards/${board.id}`} className="text-xs text-primary hover:underline"
        onClick={board.teamId === activeTeamId ? undefined : (e) => void openAsTeam(e, board, `/boards/${board.id}`)}>Open board</Link>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={`${board.name} board menu`}><MoreHorizontalIcon /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDatesOpen(true)}><CalendarClockIcon />Dates for My Work…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void hide(true)}><EyeOffIcon />Hide from my My Work</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MyWorkDatesDialog board={board} open={datesOpen} onOpenChange={setDatesOpen} onSaved={onDatesChanged} />
    </>
  );
}

function HiddenRow({ board, onHidden }: { board: MyWorkBoard; onHidden(boardId: string, hidden: boolean): void }) {
  const show = useSetHidden(board, onHidden);
  return (
    <li className="flex h-10 items-center gap-2 border-b border-grid-line pl-4 pr-1 text-sm">
      <Square color={board.color} />
      <span className="min-w-0 truncate text-muted-foreground">{board.workspaceName ? `${board.workspaceName} / ` : ""}{board.name}</span>
      <Button size="xs" variant="outline" className="ml-auto" onClick={() => void show(false)}>Show</Button>
    </li>
  );
}

/** My Work's Boards tab: a section per board holding your items (sidebar order), then the boards you hid, with Show. */
export function BoardsTab({ sections, hidden, activeTeamId, renderItem, isClosed, onToggle, onHidden, onDatesChanged, footerFor }: {
  sections: BoardSection[]; hidden: MyWorkBoard[]; activeTeamId: string;
  renderItem(sectionKey: string, item: MyWorkItem): ReactNode;
  isClosed(key: string): boolean; onToggle(key: string): void; onHidden(boardId: string, hidden: boolean): void;
  onDatesChanged(): void;
  footerFor(sectionKey: string, label: string): ReactNode;
}) {
  const hiddenClosed = isClosed(HIDDEN_BOARDS_KEY);
  return (
    <>
      {sections.length === 0
        ? <EmptyState message="Nothing assigned to you yet." hint="Boards with items assigned to you show up here." />
        : <MyWorkColumns boardColumn={false} />}
      {sections.map((s) => (
        <MyWorkSection key={s.key} label={s.board.name} items={s.items} color={s.board.color}
          lead={<><Square color={s.board.color} />{s.board.workspaceName ? <span className="truncate text-sm font-normal text-muted-foreground">{s.board.workspaceName} /</span> : null}</>}
          actions={<BoardActions board={s.board} activeTeamId={activeTeamId} onHidden={onHidden} onDatesChanged={onDatesChanged} />}
          renderItem={(i) => renderItem(s.key, i)}
          footer={footerFor(s.key, s.board.name)}
          collapsed={isClosed(s.key)} onToggle={() => onToggle(s.key)} />
      ))}
      {hidden.length > 0 ? (
        <section aria-label="Hidden from your My Work" className="mt-8">
          <button type="button" aria-expanded={!hiddenClosed} onClick={() => onToggle(HIDDEN_BOARDS_KEY)}
            className="flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {hiddenClosed ? <ChevronRightIcon className="size-4" /> : <ChevronDownIcon className="size-4" />}
            Hidden from your My Work <span className="tabular-nums text-xs">{hidden.length}</span>
          </button>
          {hiddenClosed ? null : <ul className="mt-1 border-t border-grid-line">{hidden.map((b) => <HiddenRow key={b.id} board={b} onHidden={onHidden} />)}</ul>}
        </section>
      ) : null}
    </>
  );
}
