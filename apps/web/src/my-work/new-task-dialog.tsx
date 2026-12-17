"use client";

import { ChevronDownIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { firstMyWorkDateColumn } from "@/columns/date/my-work-rank";
import { uiFor } from "@/columns/registry";
import type { CellContext } from "@/columns/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { columnIcon } from "@/forms/column-icons";
import { solidColor } from "@/columns/shared/label-colors";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Column, Group, Item } from "@/lib/types";
import { uiCallAs } from "@/server/ui-call";
import type { BoardOption } from "./board-picker";
import { BoardPicker } from "./board-picker-field";
import { assignMeFrom, fieldValues, notAssignedNote, peopleDefault, settableColumns, visibleFields } from "./new-task-fields";

/** What the add row's More… opens with: a date picked on its chip goes in the date field; the section's own date is
 *  only a default, which the words or a filled date field beat. values: the Status and Priority chips' picks, by
 *  column id, filled into the board's fields. */
export interface NewTaskInitial { text: string; boardId: string; date: string | null; defaultDate: string | null; values: Record<string, unknown> }

/** The picked board's groups and columns, loaded as its team. */
interface BoardShape { boardId: string; groups: Group[]; columns: Column[] }

/** New task, in monday's layout: the name first, then the board (from any team) and its group, then the board's own
 *  fields as rows (five, then "N more fields"). I start in the board's first People column; taking me out there
 *  leaves me unassigned. The board's first Date column is the due date. The calls run as the board's team.
 *  Create another keeps the dialog open, on the same board and group, for the next task. */
export function NewTaskDialog({ open, onOpenChange, boards, defaultBoardId, initial, userId, cellContextFor, onAdded }: {
  open: boolean; onOpenChange(open: boolean): void; boards: BoardOption[]; defaultBoardId: string | null;
  initial?: NewTaskInitial | null;
  /** The signed-in user: New task starts with them in the first People column. */
  userId: string;
  /** The cell editors' context for a team (its members for People). */
  cellContextFor(teamId: string): CellContext; onAdded(): void;
}) {
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [boardId, setBoardId] = useState(() => boards.find((b) => b.id === defaultBoardId)?.id ?? boards[0]?.id ?? "");
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [shape, setShape] = useState<BoardShape | null>(null);
  const [groupId, setGroupId] = useState("");
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [showAll, setShowAll] = useState(false);
  // The board whose fields failed to load, and a counter that Retry bumps to load them again.
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pendingDate = useRef<{ boardId: string; date: string } | null>(null);
  const pendingValues = useRef<{ boardId: string; values: Record<string, unknown> } | null>(null);
  const defaultDate = useRef<string | null>(null);
  const board = boards.find((b) => b.id === boardId);
  const teamId = board?.teamId;
  const loaded = shape && shape.boardId === boardId ? shape : null;
  const fields = loaded ? settableColumns(loaded.columns) : [];
  const { shown, more } = visibleFields(fields, showAll);
  const group = loaded?.groups.find((g) => g.id === groupId);
  // Add task waits for the board's groups and fields; if they can't load, it adds without them (the dialog says so).
  const ready = loaded !== null || failed === boardId;
  const loading = !loaded && !!board && failed !== boardId;
  const loadFailed = failed === boardId && !!board;
  const hasFields = !!loaded && fields.length > 0 && !!board;

  // Each task starts blank; the board and Create another stay as last picked. The parent opens the dialog (button or
  // N) by setting `open`, so the reset follows `open` rather than this component's own open handler.
  // The add row's More… opens with its words, board and dates; N and the button open blank.
  useEffect(() => {
    if (!open) { defaultDate.current = null; return; }
    setText(initial?.text ?? "");
    if (initial && boards.some((b) => b.id === initial.boardId)) setBoardId(initial.boardId);
    pendingDate.current = initial?.date ? { boardId: initial.boardId, date: initial.date } : null;
    pendingValues.current = initial ? { boardId: initial.boardId, values: initial.values } : null;
    defaultDate.current = initial?.defaultDate ?? null;
  }, [open]);

  // The board's groups and fields load when it's picked and on each open; picking another board resets them.
  // Closing clears them too, so reopening never shows the last task's fields for a frame.
  useEffect(() => {
    if (!open) { setShape(null); return; }
    if (!boardId || !teamId) return;
    let live = true;
    setShape(null); setFailed(null); setGroupId(""); setDraft({}); setShowAll(false);
    void uiCallAs(teamId, "boards.get", { boardId }).then((res) => {
      if (!live) return;
      if (!res.ok) return void setFailed(boardId);
      setShape({ boardId, groups: res.data.groups, columns: res.data.columns });
      setGroupId(res.data.groups[0]?.id ?? "");
      // The add row's date goes in the first column My Work reads.
      const pending = pendingDate.current;
      const col = pending?.boardId === boardId ? firstMyWorkDateColumn(res.data.columns) : undefined;
      const dateValue = pending && col ? { [col.id]: col.type === "timeline" ? { from: pending.date, to: pending.date } : { date: pending.date } } : {};
      // The add row's Status and Priority picks, on the board they were picked for.
      const picks = pendingValues.current?.boardId === boardId ? pendingValues.current.values : {};
      setDraft({ ...peopleDefault(res.data.columns, userId), ...dateValue, ...picks });
      pendingDate.current = null;
      pendingValues.current = null;
    });
    return () => { live = false; };
  }, [open, boardId, teamId, attempt]);

  const change = (next: boolean) => {
    if (busy) return;
    onOpenChange(next);
  };

  async function submit() {
    const value = text.trim();
    if (!value || busy || !board || !ready) return;
    setBusy(true);
    const values = fieldValues(fields, draft);
    const assignMe = loaded ? assignMeFrom(loaded.columns, draft, userId) : true;
    const res = await uiCallAs(board.teamId, "myWork.quickAdd", {
      text: value, boardId: board.id, assignMe,
      ...(loaded && groupId ? { groupId } : {}), ...(Object.keys(values).length ? { values } : {}),
      // Quick add uses it only when neither the date field nor the words give a date.
      ...(defaultDate.current ? { defaultDate: defaultDate.current } : {}),
    });
    setBusy(false);
    if (!res.ok) return void toast.error(res.message);
    const { parsed, assigned } = res.data;
    toast.success(`Added "${parsed.name}" to ${parsed.boardName}${notAssignedNote({ assignMe, assigned, columns: loaded?.columns ?? null })}`);
    onAdded();
    if (!again) return void onOpenChange(false);
    // Create another: a blank task on the same board and group.
    setText("");
    setDraft(loaded ? peopleDefault(loaded.columns, userId) : {});
    nameRef.current?.focus();
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      {/* Taller with many fields: the fields scroll so the dialog never overflows the viewport. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 p-0 sm:max-w-lg">
        <div className="min-w-0">
          {/* Room on the right for the dialog's close button. */}
          <div className="px-5 pt-4 pr-12">
            <DialogTitle className="text-xs font-medium text-muted-foreground">New task</DialogTitle>
            <DialogDescription className="sr-only">Add a task to one of your boards and fill in its fields.</DialogDescription>
          </div>
          {boards.length === 0 ? (
            <p role="status" className="px-5 pt-2 pb-4 text-sm text-muted-foreground">Create a board first to add tasks here.</p>
          ) : (
            <>
              <input ref={nameRef} aria-label="Task name" placeholder="Task name" autoFocus maxLength={500}
                value={text} readOnly={busy}
                className="w-full bg-transparent px-5 pt-1 text-lg font-semibold outline-none placeholder:text-muted-foreground"
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
                }} />
              <div className="flex min-w-0 items-center gap-1.5 px-5 pt-2 pb-4 text-xs text-muted-foreground">
                <BoardPicker compact label="Board" boards={boards} value={boardId} onChange={setBoardId} disabled={busy} />
                {loaded && loaded.groups.length > 0 ? (
                  <>
                    <span aria-hidden>/</span>
                    <Select value={groupId} onValueChange={setGroupId} disabled={busy}>
                      <SelectTrigger aria-label="Group" className="h-7 w-auto max-w-48 gap-1.5 px-2.5 text-xs text-muted-foreground pointer-coarse:h-11 [&_svg:not([class*='size-'])]:size-3">
                        <SelectValue>
                          {group ? <GroupLabel color={group.color} name={group.name} /> : null}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {loaded.groups.map((g) => (
                          <SelectItem key={g.id} value={g.id} className="pointer-coarse:min-h-11"><GroupLabel color={g.color} name={g.name} /></SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                ) : null}
              </div>
            </>
          )}
        </div>
        {/* A field editor's own form (Date) is portaled but its submit still bubbles here: only this form adds the task. */}
        <form id={`${id}-form`}
          className={loading || loadFailed || hasFields ? "min-h-0 overflow-y-auto border-t border-grid-line py-1.5" : "min-h-0"}
          onSubmit={(e) => { e.preventDefault(); if (e.target === e.currentTarget) void submit(); }}>
          {boards.length > 0 && loading ? <p role="status" className="px-5 py-2 text-sm text-muted-foreground">Loading the board's fields…</p> : null}
          {boards.length > 0 && loadFailed ? (
            <div role="status" className="flex items-center gap-2 px-5 py-1 text-sm text-muted-foreground">
              <span>Couldn't load this board's fields. Create task puts it in the first group.</span>
              <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
            </div>
          ) : null}
          {hasFields && board ? (
            <div role="group" aria-label="Fields">
              {shown.map((column) => (
                <NewTaskField key={column.id} column={column} disabled={busy} ctx={cellContextFor(board.teamId)}
                  item={{ id: "new-task", boardId: board.id, groupId, parentId: null, name: text, position: 0, values: draft, createdAt: "", updatedAt: "", createdBy: null, commentCount: 0 }}
                  onChange={(next) => setDraft((d) => ({ ...d, [column.id]: next }))} />
              ))}
              {more > 0 ? (
                <div className="px-5">
                  <Button type="button" variant="ghost" size="sm" aria-expanded={showAll} className="-ml-2 text-muted-foreground pointer-coarse:h-11"
                    onClick={() => setShowAll((v) => !v)}>
                    <ChevronDownIcon aria-hidden className={showAll ? "rotate-180" : undefined} />
                    {showAll ? "Fewer fields" : `${more} more ${more === 1 ? "field" : "fields"}`}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </form>
        <div className="flex items-center justify-between gap-3 border-t border-grid-line px-5 py-3">
          {boards.length > 0 ? (
            <div className="flex items-center gap-2 pointer-coarse:min-h-11">
              <Checkbox id={`${id}-again`} checked={again} disabled={busy} onCheckedChange={(v) => setAgain(v === true)} />
              <Label htmlFor={`${id}-again`} className="font-normal">Create another</Label>
            </div>
          ) : <span />}
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" disabled={busy} className="pointer-coarse:h-11" onClick={() => change(false)}>Cancel</Button>
            <Button type="submit" form={`${id}-form`} disabled={!text.trim() || busy || !board || !ready} className="pointer-coarse:h-11">Create task</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A group in the Group picker: its colour square and name. */
function GroupLabel({ color, name }: { color: string; name: string }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span aria-hidden className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: solidColor(color) }} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** One field: the column's own cell, opening its own editor (as in the item panel); a checkbox toggles. */
function NewTaskField({ column, item, ctx, disabled, onChange }: {
  column: Column; item: Item; ctx: CellContext; disabled: boolean; onChange(next: unknown): void;
}) {
  const labelId = useId();
  const [editing, setEditing] = useState(false);
  const ui = uiFor(column.type);
  if (!ui) return null;
  const value = item.values[column.id];
  const activate = () => {
    if (disabled || editing) return;
    if (ui.toggle) onChange(ui.toggle(value));
    else setEditing(true);
  };
  const Icon = columnIcon(column.type);
  return (
    <div className="grid h-10 grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-2 px-5 hover:bg-row-hover pointer-coarse:h-12">
      <span id={labelId} className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <Icon aria-hidden className="size-4 shrink-0" />
        <span className="truncate">{column.title}</span>
      </span>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={labelId}
        aria-disabled={disabled || undefined}
        data-column={column.title}
        className="relative flex h-8 min-w-0 items-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:opacity-50 pointer-coarse:h-11"
        onClick={activate}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
          e.preventDefault();
          activate();
        }}
      >
        {/* The fill (Status, Priority) keeps to the rounded box; the editor sits outside it so its errors aren't clipped. */}
        <div className="flex h-full min-w-0 flex-1 items-center overflow-hidden rounded-[inherit]">
          <ui.Cell value={value} column={column} item={item} ctx={ctx} />
        </div>
        {editing && ui.Editor ? (
          <ui.Editor value={value} column={column} item={item} ctx={ctx}
            onCommit={(next) => { setEditing(false); onChange(next); }} onCancel={() => setEditing(false)} />
        ) : null}
      </div>
    </div>
  );
}
