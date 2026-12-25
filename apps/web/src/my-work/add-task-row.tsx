"use client";

import { CalendarIcon, CornerDownLeftIcon, PlusIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toIsoDay } from "@/lib/days";
import { uiCallAs } from "@/server/ui-call";
import type { Column } from "@/lib/types";
import { cn } from "@/lib/utils";
import { addedMessage, chipClass, chipColumns, chipDate, chipValues, pickBoard, type SectionDefaults } from "./add-row";
import { useColumnsOf, type BoardColumns } from "./board-columns";
import type { BoardOption } from "./board-picker";
import { BoardPicker } from "./board-picker-field";
import { LabelChip } from "./label-chip";
import type { NewTaskInitial } from "./new-task-dialog";
import { notAssignedNote } from "./new-task-fields";

const fromIso = (iso: string) => new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** A chip's pick, for the column it was made on (another board's pick doesn't carry over). */
type Pick = { columnId: string; value: string | null } | null;
const valueOn = (pick: Pick, column: Column | undefined) => (column && pick?.columnId === column.id ? pick.value : null);

/** "+ Add task" under a My Work section: the words, then Board, Status, Date and Priority chips (a chip with a value is
 *  filled), then Add and More… once there are words. Enter or Add adds as the board's team and keeps the field for the
 *  next task; Esc clears the words, then the picks. */
export function AddTaskRow({ sectionKey, sectionLabel, defaults, boards, defaultBoardId, today, columns, onAdded, onMore }: {
  sectionKey: string; sectionLabel: string; defaults: SectionDefaults; boards: BoardOption[]; defaultBoardId: string | null;
  today: string;
  /** Board columns for the Status and Priority chips; the row's board has none while they load. */
  columns: BoardColumns;
  onAdded(): void; onMore(initial: NewTaskInitial): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [chosenBoard, setChosenBoard] = useState<string | null>(null);
  // undefined: the section's date (the words may override it); a day or null: picked by hand.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const [dateOpen, setDateOpen] = useState(false);
  const [status, setStatus] = useState<Pick>(null);
  const [priority, setPriority] = useState<Pick>(null);
  const fixed = defaults.boardId ? boards.find((b) => b.id === defaults.boardId) : undefined;
  // A board section whose board isn't in the list (shown again before the page refreshed) gets no row, rather than
  // adding to another board.
  const board = defaults.boardId ? fixed : pickBoard(boards, chosenBoard ?? defaultBoardId);
  const cols = useColumnsOf(columns, board);
  if (!board) return null;
  const { status: statusCol, priority: prioCol } = cols ? chipColumns(cols) : {};
  const statusValue = valueOn(status, statusCol);
  const priorityValue = valueOn(priority, prioCol);
  const date = picked === undefined ? defaults.date : picked;
  const typed = text.trim() !== "";
  const values = () => chipValues({
    status: statusCol && { column: statusCol, value: statusValue }, priority: prioCol && { column: prioCol, value: priorityValue },
  });
  const clearPicks = () => { setPicked(undefined); setStatus(null); setPriority(null); };

  async function submit() {
    const value = text.trim();
    if (!value || busy || !board) return;
    setBusy(true);
    const dateInput = picked !== undefined ? (picked ? { date: picked } : {}) : defaults.date ? { defaultDate: defaults.date } : {};
    const picks = values();
    const res = await uiCallAs(board.teamId, "myWork.quickAdd", {
      text: value, boardId: board.id, assignMe: true, ...dateInput, ...(Object.keys(picks).length ? { values: picks } : {}),
    });
    if (!res.ok) { setBusy(false); toast.error(res.message); return; }
    setBusy(false);
    // A board with no People column (or a full one) can't take the user: say so, as the task won't show here.
    const note = notAssignedNote({ assignMe: true, assigned: res.data.assigned, columns: null });
    toast.success(addedMessage({ boardName: res.data.parsed.boardName, date: res.data.parsed.date, today, sectionKey }) + note);
    setText("");
    clearPicks();
    if (!fixed) setChosenBoard(board.id); // quick add made it the default board
    onAdded();
    input.current?.focus();
  }

  const refocus = () => input.current?.focus();
  const chips = typed || dateOpen ? "contents" : "hidden @2xl:contents";
  return (
    // Narrow, one line until there are words; then the chips wrap onto a line under them.
    <form className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b border-grid-line py-1 pl-4 pr-2 pointer-coarse:min-h-11 @2xl:py-0"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="flex min-w-0 flex-1 basis-full items-center gap-2 @2xl:basis-auto">
        <PlusIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input ref={input} value={text} readOnly={busy} maxLength={500} placeholder="Add task" aria-label={`Add task to ${sectionLabel}`}
          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // The Enter that confirms an IME composition must not add the task.
            if (e.key === "Enter" && e.nativeEvent.isComposing) { e.preventDefault(); return; }
            if (e.key !== "Escape") return;
            e.preventDefault();
            if (text) setText("");
            else clearPicks();
          }} />
      </div>
      {fixed ? null : (
        <span className={chips}>
          <BoardPicker compact filled label={`Board for new tasks in ${sectionLabel}`} boards={boards} value={board.id} disabled={busy}
            onChange={(id) => { setChosenBoard(id); setStatus(null); setPriority(null); refocus(); }} />
        </span>
      )}
      {typed && statusCol ? (
        <LabelChip column={statusCol} value={statusValue} placeholder="Status" disabled={busy}
          onChange={(next) => { setStatus({ columnId: statusCol.id, value: next }); refocus(); }} />
      ) : null}
      <span className={chips}>
        <Popover open={dateOpen} onOpenChange={setDateOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label={`Date: ${date ? chipDate(date, today) : "none"}`} disabled={busy} className={cn(chipClass(date !== null), "shrink-0")}>
              <CalendarIcon aria-hidden className="size-3" />{date ? chipDate(date, today) : "No date"}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto p-3">
            <Calendar mode="single" selected={date ? fromIso(date) : undefined} defaultMonth={date ? fromIso(date) : undefined}
              onSelect={(_next, day) => { setPicked(toIsoDay(day)); setDateOpen(false); refocus(); }}
              classNames={{ selected: "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary" }} />
            <div className="mt-2 flex justify-start">
              <Button type="button" size="xs" variant="ghost" onClick={() => { setPicked(null); setDateOpen(false); refocus(); }}>Clear</Button>
            </div>
          </PopoverContent>
        </Popover>
      </span>
      {typed && prioCol ? (
        <LabelChip column={prioCol} value={priorityValue} placeholder="Priority" disabled={busy}
          onChange={(next) => { setPriority({ columnId: prioCol.id, value: next }); refocus(); }} />
      ) : null}
      {typed ? (
        // What Enter does, for the pointer and for touch (the form's submit).
        <Button type="submit" variant="secondary" size="sm" disabled={busy} className="shrink-0 pointer-coarse:h-11">
          <CornerDownLeftIcon aria-hidden />Add
        </Button>
      ) : null}
      {typed ? (
        <Button type="button" variant="link" size="xs" className="shrink-0 px-1 pointer-coarse:h-11"
          onClick={() => {
            // Only a date picked on the chip is the user's; the section's own date stays a default the words can beat.
            onMore({ text: text.trim(), boardId: board.id, date: picked !== undefined ? picked : null, defaultDate: picked === undefined ? defaults.date : null, values: values() });
            setText(""); clearPicks(); // New task holds them now
          }}>More…</Button>
      ) : null}
    </form>
  );
}
