"use client";

import type { ActionInput, ColumnType } from "@tuesday/core";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { isReadOnlyColumn } from "@/columns/meta";
import { isItemDone } from "@/columns/shared/done";
import { nextGroupColor } from "@/columns/shared/labels";
import type { AppearancePatch } from "@/components/appearance/use-appearance";
import { goalKey } from "@/columns/goal/value";
import type { CellContext } from "@/columns/types";
import { uploadFile } from "@/files/upload";
import type { Failure, Result } from "@/lib/result";
import type { BoardDetail, BoardGoal, Column, Comment, DocSummary, FileInfo, GoalProgress, Item, Member } from "@/lib/types";
import { undoLatest, undoToast } from "@/lib/undo";
import { undoStack } from "@/lib/undo-stack";
import { useUiCall } from "@/lib/call-context";
import { editLabel } from "./edit-label";
import { TEMP_PREFIX, duplicateName, initItems, isTempId, itemsReducer, positionAfter, viewItems, type Op } from "./items-store";
import { createPlace } from "./new-item";
import { settingsPatch } from "./settings-patch";
import { reorderPosition, type DropAnchor, type Reorder } from "./table/reorder";
import { changesOrder } from "./table/row-drag";
import { itemsLabel } from "./table/selection";

export interface BoardData {
  board: BoardDetail; items: Item[]; members: Member[]; me: string; files: FileInfo[]; docs: DocSummary[];
  /** goals.progress, loaded with the board page when it has a Goal column. Missing (the item sheet): fetched here. */
  goals?: GoalProgress[];
  /** goals.forBoard, loaded with the board page: the goals on other boards that count this one. */
  countedBy?: BoardGoal[];
}

export interface BoardApi {
  board: BoardDetail;
  items: Item[];
  itemsById: Record<string, Item>;
  members: Member[];
  me: string;
  itemColumns: Column[];
  subitemColumns: Column[];
  cellContext: CellContext;
  pendingCount: number;
  /** Changes the server refused since the board opened (the header's save state). */
  refusedCount: number;
  updateItem(itemId: string, patch: { name?: string; values?: Record<string, unknown> }): void;
  /** Shows the item at once; resolves to the saved item's id, or null when the server refused it. */
  createItem(input: { groupId: string; name: string; parentId?: string; values?: Record<string, unknown> }): Promise<string | null>;
  deleteItem(itemId: string): Promise<boolean>;
  moveItem(itemId: string, groupId: string): void;
  /** The same values on many items (items.bulkUpdate): shown at once, one ⌘Z entry; false when refused (toasted). */
  bulkUpdate(itemIds: string[], values: Record<string, unknown>): Promise<boolean>;
  /** Many items to a group, after its last item in the order given (items.bulkMove); one ⌘Z entry. */
  bulkMove(itemIds: string[], groupId: string): Promise<boolean>;
  /**
   * Items to a group at these positions (a row drag, Move up, Move down): shown at once, then one items.move each in
   * order, stopping at the first refusal (the rest go back, toasted). One ⌘Z entry. A move that changes nothing calls
   * nothing. False when anything was refused.
   */
  moveItemsTo(itemIds: string[], groupId: string, positions: number[]): Promise<boolean>;
  /**
   * Items to another board of the team (items.moveToBoard, one call each in the order given): they leave this board at
   * once, and from the first refusal on the rest come back (toasted). No ⌘Z: activity.undo doesn't cover a board move.
   * Resolves to how many moved.
   */
  moveToBoard(itemIds: string[], boardId: string, groupId?: string): Promise<number>;
  /** Deletes many items and their subitems (items.bulkDelete), then an Undo toast for the lot. */
  bulkDelete(itemIds: string[]): Promise<boolean>;
  /** Copies the item's name and values (not its subitems or updates) into a new item directly under it; its id, or null. */
  duplicateItem(itemId: string): Promise<string | null>;
  /** Posts an update and adds 1 to the item's comment count at once; resolves to the comment, or null when refused (toasted). */
  postComment(input: ActionInput<"comments.create">): Promise<Comment | null>;
  updateColumn(columnId: string, patch: { title?: string; settings?: Record<string, unknown> }): Promise<boolean>;
  /** Adds a column at the end of its scope; resolves to it, or null when refused (toasted). */
  createColumn(input: { scope: "item" | "subitem"; type: ColumnType; title: string }): Promise<Column | null>;
  /** Shows a column that core made or renamed elsewhere (forms.addQuestion, a synced form label). */
  adoptColumn(column: Column): void;
  deleteColumn(columnId: string): Promise<boolean>;
  /** Turns a Status column into a Priority column (columns.convertToPriority); labels and values stay. */
  convertToPriority(columnId: string): Promise<boolean>;
  updateGroup(groupId: string, patch: { name?: string; color?: string }): Promise<boolean>;
  createGroup(name: string): Promise<void>;
  /** Moves a group before or after another one. */
  moveGroup(groupId: string, anchor: DropAnchor): Promise<boolean>;
  /** Deletes the group and its items for good (groups.delete with deleteItems), then reloads the board. */
  deleteGroup(groupId: string): Promise<boolean>;
  /** Moves a column before or after another of the same scope (Item stays first). */
  moveColumn(columnId: string, anchor: DropAnchor): Promise<boolean>;
  renameBoard(name: string): Promise<void>;
  setBoardAppearance(patch: AppearancePatch): Promise<boolean>;
  /** Saves the board's added views (Add view, Remove view): shown at once, put back with a toast if refused. */
  setBoardViews(views: BoardDetail["views"]): Promise<boolean>;
  /** Changes a column's settings on screen only (while dragging a width); updateColumn saves. */
  previewColumnSettings(columnId: string, settings: Record<string, unknown>): void;
  /** The goals on other boards that count this one (goals.forBoard), for the header's chip. */
  countedBy: BoardGoal[];
}

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

export function useBoard(initial: BoardData): BoardApi {
  const router = useRouter();
  const { call, otherTeam } = useUiCall();
  const [state, dispatch] = useReducer(itemsReducer, initial.items, initItems);
  const [board, setBoard] = useState(initial.board);
  const toFileMap = (list: FileInfo[]) => Object.fromEntries(list.map((f) => [f.id, f]));
  const [files, setFiles] = useState<Record<string, FileInfo>>(() => toFileMap(initial.files));
  useEffect(() => {
    setFiles(toFileMap(initial.files));
  }, [initial.files]);
  const toDocMap = (list: DocSummary[]) => Object.fromEntries(list.map((d) => [d.id, d]));
  const [docs, setDocs] = useState<Record<string, DocSummary>>(() => toDocMap(initial.docs));
  useEffect(() => {
    setDocs(toDocMap(initial.docs));
  }, [initial.docs]);
  const boardRef = useRef(board);
  boardRef.current = board;

  // Goal cells read goals.progress; it is fetched again after every saved item change while the board has a Goal column.
  const toGoalMap = (list: GoalProgress[]) => new Map(list.map((g) => [goalKey(g.itemId, g.columnId), g]));
  const [goals, setGoals] = useState<Map<string, GoalProgress>>(() => toGoalMap(initial.goals ?? []));
  useEffect(() => {
    if (initial.goals) setGoals(toGoalMap(initial.goals));
  }, [initial.goals]);
  // Either scope: a goal's targets (subitems) have Goal cells too.
  const hasGoals = board.columns.some((c) => c.type === "goal");
  const hasGoalsRef = useRef(hasGoals);
  hasGoalsRef.current = hasGoals;
  const goalsRun = useRef(0);
  const refreshGoals = useCallback(() => {
    if (!hasGoalsRef.current) return;
    const run = ++goalsRun.current;
    void call("goals.progress", { boardId: boardRef.current.id }).then((res) => {
      // Only the latest answer counts; a failed refresh keeps what the cells show.
      if (res.ok && run === goalsRun.current) setGoals(toGoalMap(res.data.goals));
    });
  }, [call]);
  // The goals on other boards that count this one (the header's chip): read again a moment after a saved item change,
  // and only while there are any.
  const [countedBy, setCountedBy] = useState<BoardGoal[]>(initial.countedBy ?? []);
  useEffect(() => {
    if (initial.countedBy) setCountedBy(initial.countedBy);
  }, [initial.countedBy]);
  const countedRef = useRef(countedBy);
  countedRef.current = countedBy;
  const countedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countedRun = useRef(0);
  const refreshCountedBy = useCallback(() => {
    if (countedRef.current.length === 0) return;
    if (countedTimer.current) clearTimeout(countedTimer.current);
    countedTimer.current = setTimeout(() => {
      // Only the latest read lands: an older answer that arrives late is dropped.
      const run = ++countedRun.current;
      void call("goals.forBoard", { boardId: boardRef.current.id }).then((res) => {
        if (res.ok && run === countedRun.current) setCountedBy(res.data.goals);
      });
    }, 1500);
  }, [call]);
  useEffect(() => () => {
    if (countedTimer.current) clearTimeout(countedTimer.current);
  }, []);
  const refreshGoalsRef = useRef(() => {});
  refreshGoalsRef.current = () => {
    refreshGoals();
    refreshCountedBy();
  };
  const loadGoals = initial.goals === undefined && hasGoals;
  useEffect(() => {
    if (loadGoals) refreshGoals();
  }, [loadGoals, refreshGoals]);

  // router.refresh() sends new props: adopt them and keep pending edits on top.
  useEffect(() => {
    dispatch({ type: "reset", items: initial.items });
  }, [initial.items]);
  useEffect(() => {
    setBoard(initial.board);
  }, [initial.board]);

  const itemsById = useMemo(() => viewItems(state), [state]);
  const items = useMemo(() => Object.values(itemsById), [itemsById]);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const subitemsByParent = useMemo(() => {
    const map = new Map<string, Item[]>();
    for (const item of items) {
      if (!item.parentId) continue;
      const list = map.get(item.parentId);
      if (list) list.push(item);
      else map.set(item.parentId, [item]);
    }
    for (const list of map.values()) list.sort(byPosition);
    return map;
  }, [items]);

  const itemColumns = useMemo(() => board.columns.filter((c) => c.scope === "item").sort(byPosition), [board.columns]);
  const subitemColumns = useMemo(() => board.columns.filter((c) => c.scope === "subitem").sort(byPosition), [board.columns]);

  // Item edits: show at once (pending op), then commit with the server's item or roll back with a toast.
  // quiet: the caller shows the refusal itself (an editor's field errors), so no toast.
  const runOp = useCallback(async (op: Op, request: () => Promise<Result<Item> | Result<{ deleted: true }> | Result<{ posted: true }> | Result<{ items: Item[] }> | Result<{ deleted: number }>>, quiet = false) => {
    const opId = crypto.randomUUID();
    dispatch({ type: "begin", opId, op });
    const res = await request();
    if (res.ok) {
      const data = res.data;
      dispatch({ type: "commit", opId, item: "id" in data ? data : undefined, items: "items" in data ? data.items : undefined });
      if (op.kind !== "comment") refreshGoalsRef.current();
    } else {
      dispatch({ type: "rollback", opId });
      if (!quiet) toast.error(res.message);
    }
    return res.ok;
  }, []);

  // Board structure edits (columns, groups, name) are rare: apply, and restore the snapshot on failure.
  const structural = useCallback(async <T>(change: (b: BoardDetail) => BoardDetail, request: () => Promise<Result<T>>): Promise<Result<T>> => {
    const before = boardRef.current;
    // Applied to the latest board, not `before`: a change made a moment ago (a column just created, then the view
    // that needs it) may not have rendered into the ref yet, and must not be written over.
    setBoard(change);
    const res = await request();
    if (!res.ok) {
      setBoard(before);
      toast.error(res.message);
    }
    return res;
  }, []);

  // A saved edit goes on the undo stack for ⌘Z, which undoes it from the activity log and reloads the board.
  const pushUndo = useCallback((itemId: string, action: "items.update" | "items.move", label: string) => {
    undoStack.push({
      label,
      undo: () => undoLatest(itemId, action, call).then((r) => {
        if (r.ok) router.refresh();
        return r;
      }),
    });
  }, [router, call]);

  const updateItem = useCallback((itemId: string, patch: { name?: string; values?: Record<string, unknown> }) => {
    if (isTempId(itemId)) return;
    const item = itemsRef.current.find((i) => i.id === itemId);
    const keys = Object.keys(patch.values ?? {});
    const columnTitle = keys.length === 1 ? boardRef.current.columns.find((c) => c.id === keys[0])?.title : undefined;
    const label = item ? editLabel(item, patch, columnTitle) : null;
    void runOp({ kind: "update", itemId, ...patch }, () => call("items.update", { itemId, ...patch })).then((ok) => {
      if (ok && label) pushUndo(itemId, "items.update", label);
    });
  }, [runOp, call, pushUndo]);

  const saveValue = useCallback(async (item: Item, columnId: string, next: unknown): Promise<Failure | null> => {
    if (isTempId(item.id)) return { ok: false, code: "invalid", message: "Wait until the item is saved, then try again." };
    const patch = { values: { [columnId]: next } };
    const label = editLabel(item, patch, boardRef.current.columns.find((c) => c.id === columnId)?.title);
    let failure: Failure | null = null;
    const ok = await runOp({ kind: "update", itemId: item.id, ...patch }, async () => {
      const res = await call("items.update", { itemId: item.id, ...patch });
      if (!res.ok) failure = res;
      return res;
    }, true);
    if (ok && label) pushUndo(item.id, "items.update", label);
    return failure;
  }, [runOp, call, pushUndo]);

  const createItem = useCallback(async (input: { groupId: string; name: string; parentId?: string; values?: Record<string, unknown> }): Promise<string | null> => {
    const siblings = itemsRef.current.filter((i) => (input.parentId ? i.parentId === input.parentId : i.groupId === input.groupId && !i.parentId));
    const now = new Date().toISOString();
    const item: Item = {
      id: `${TEMP_PREFIX}${crypto.randomUUID()}`, boardId: boardRef.current.id, groupId: input.groupId,
      parentId: input.parentId ?? null, name: input.name, position: Math.max(0, ...siblings.map((i) => i.position)) + 1,
      values: input.values ?? {}, createdAt: now, updatedAt: now, createdBy: null, commentCount: 0,
    };
    let createdId: string | null = null;
    await runOp({ kind: "create", item }, async () => {
      const res = await call("items.create", { boardId: item.boardId, name: input.name, ...createPlace(input) });
      if (res.ok) createdId = res.data.id;
      return res;
    });
    return createdId;
  }, [runOp, call]);

  const deleteItem = useCallback((itemId: string) => runOp({ kind: "delete", itemId }, () => call("items.delete", { itemId })), [runOp, call]);

  const moveItem = useCallback((itemId: string, groupId: string) => {
    if (isTempId(itemId)) return;
    const item = itemsRef.current.find((i) => i.id === itemId);
    const label = item ? editLabel(item, { groupId }) : null;
    void runOp({ kind: "move", itemId, groupId }, () => call("items.move", { itemId, groupId })).then((ok) => {
      if (ok && label) pushUndo(itemId, "items.move", label);
    });
  }, [runOp, call, pushUndo]);

  // A bulk change is one ⌘Z entry: undo each item's latest such change in turn, reload, and report the first failure.
  const undoEach = useCallback(async (itemIds: string[], action: "items.update" | "items.move" | "items.delete"): Promise<Result<unknown>> => {
    let failure: Result<unknown> | null = null;
    for (const id of itemIds) {
      const res = await undoLatest(id, action, call);
      if (!res.ok && !failure) failure = res;
    }
    router.refresh();
    return failure ?? { ok: true, data: { undone: true } };
  }, [router, call]);

  /** "3 subitems": a selection is one kind, so its first row names it. */
  const countLabel = useCallback(
    (ids: string[]) => itemsLabel(ids.length, itemsRef.current.find((i) => i.id === ids[0])?.parentId ? "subitem" : "item"), []);

  const bulkUpdate = useCallback(async (itemIds: string[], values: Record<string, unknown>) => {
    const ids = itemIds.filter((id) => !isTempId(id));
    if (ids.length === 0) return false;
    const keys = Object.keys(values);
    const title = keys.length === 1 ? boardRef.current.columns.find((c) => c.id === keys[0])?.title : undefined;
    const ok = await runOp({ kind: "bulkUpdate", itemIds: ids, values }, () => call("items.bulkUpdate", { itemIds: ids, values }));
    if (ok) undoStack.push({ label: `changed ${title ?? "values"} on ${countLabel(ids)}`, undo: () => undoEach(ids, "items.update") });
    return ok;
  }, [runOp, call, undoEach, countLabel]);

  const bulkMove = useCallback(async (itemIds: string[], groupId: string) => {
    const ids = itemIds.filter((id) => !isTempId(id));
    if (ids.length === 0) return false;
    const ok = await runOp({ kind: "bulkMove", itemIds: ids, groupId }, () => call("items.bulkMove", { itemIds: ids, groupId }));
    if (ok) undoStack.push({ label: `moved ${itemsLabel(ids.length)}`, undo: () => undoEach(ids, "items.move") });
    return ok;
  }, [runOp, call, undoEach]);

  const moveItemsTo = useCallback(async (itemIds: string[], groupId: string, positions: number[]) => {
    const moves = itemIds.map((itemId, i) => ({ itemId, position: positions[i]! })).filter((m) => !isTempId(m.itemId) && m.position !== undefined);
    const ids = moves.map((m) => m.itemId);
    if (!changesOrder(itemsRef.current, ids, groupId, moves.map((m) => m.position))) return true;
    const first = itemsRef.current.find((i) => i.id === ids[0]);
    // Every row shows where it lands at once; each move then saves in turn.
    const pending = moves.map((m) => ({ ...m, opId: crypto.randomUUID() }));
    for (const { opId, itemId, position } of pending) dispatch({ type: "begin", opId, op: { kind: "move", itemId, groupId, position } });
    const moved: string[] = [];
    for (const [n, { opId, itemId, position }] of pending.entries()) {
      const res = await call("items.move", { itemId, groupId, position });
      if (res.ok) {
        dispatch({ type: "commit", opId, item: res.data });
        moved.push(itemId);
        continue;
      }
      for (const rest of pending.slice(n)) dispatch({ type: "rollback", opId: rest.opId });
      toast.error(res.message);
      break;
    }
    if (moved.length > 0) {
      const label = moved.length === 1 && first ? editLabel(first, { groupId }) : `moved ${itemsLabel(moved.length)}`;
      undoStack.push({ label, undo: () => undoEach(moved, "items.move") });
    }
    return moved.length === moves.length;
  }, [call, undoEach]);

  const moveToBoard = useCallback(async (itemIds: string[], boardId: string, groupId?: string) => {
    const pending = itemIds.filter((id) => !isTempId(id)).map((itemId) => ({ itemId, opId: crypto.randomUUID() }));
    for (const { opId, itemId } of pending) dispatch({ type: "begin", opId, op: { kind: "leave", itemId } });
    let moved = 0;
    for (const [n, { opId, itemId }] of pending.entries()) {
      const res = await call("items.moveToBoard", { itemId, boardId, ...(groupId ? { groupId } : {}) });
      if (res.ok) {
        dispatch({ type: "commit", opId });
        moved += 1;
        continue;
      }
      for (const rest of pending.slice(n)) dispatch({ type: "rollback", opId: rest.opId });
      toast.error(res.message);
      break;
    }
    return moved;
  }, [call]);

  const bulkDelete = useCallback(async (itemIds: string[]) => {
    const ids = itemIds.filter((id) => !isTempId(id));
    if (ids.length === 0) return false;
    const label = countLabel(ids); // read before they go
    const ok = await runOp({ kind: "bulkDelete", itemIds: ids }, () => call("items.bulkDelete", { itemIds: ids }));
    // undoToast puts the entry on the undo stack itself: the toast's Undo and ⌘Z share it.
    if (ok) undoToast(`Deleted ${label}`, () => undoEach(ids, "items.delete"), "plain", `deleted ${label}`);
    return ok;
  }, [runOp, call, undoEach, countLabel]);

  const duplicateItem = useCallback(async (itemId: string): Promise<string | null> => {
    const original = itemsRef.current.find((i) => i.id === itemId);
    if (!original || isTempId(itemId)) return null;
    const siblings = itemsRef.current.filter((i) => (original.parentId ? i.parentId === original.parentId : i.groupId === original.groupId && !i.parentId));
    // Only values a new item can take: not computed or read-only columns, not files (they belong to the original).
    const columns = original.parentId ? subitemColumns : itemColumns;
    const values = Object.fromEntries(Object.entries(original.values).filter(([id]) => {
      const column = columns.find((c) => c.id === id);
      return column !== undefined && column.type !== "files" && !isReadOnlyColumn(column);
    }));
    const id = await createItem({
      groupId: original.groupId, name: duplicateName(original.name), ...(original.parentId ? { parentId: original.parentId } : {}),
      ...(Object.keys(values).length ? { values } : {}),
    });
    if (!id) return null;
    const position = positionAfter(original, siblings);
    if (position !== null) {
      await runOp({ kind: "move", itemId: id, groupId: original.groupId, position }, () => call("items.move", { itemId: id, position }));
    }
    return id;
  }, [itemColumns, subitemColumns, createItem, runOp, call]);

  const postComment = useCallback(async (input: ActionInput<"comments.create">) => {
    let posted: Comment | null = null;
    await runOp({ kind: "comment", itemId: input.itemId }, async () => {
      const res = await call("comments.create", input);
      if (!res.ok) return res;
      posted = res.data;
      return { ok: true, data: { posted: true } };
    });
    return posted;
  }, [runOp, call]);

  const updateColumn = useCallback(async (columnId: string, patch: { title?: string; settings?: Record<string, unknown> }) => {
    const before = boardRef.current.columns.find((c) => c.id === columnId)?.settings;
    const sent = patch.settings ? { ...patch, settings: settingsPatch(before, patch.settings) } : patch;
    const res = await structural(
      (b) => ({ ...b, columns: b.columns.map((c) => (c.id === columnId ? { ...c, ...patch } : c)) }),
      () => call("columns.update", { columnId, ...sent }),
    );
    return res.ok;
  }, [structural, call]);

  const previewColumnSettings = useCallback((columnId: string, settings: Record<string, unknown>) => {
    setBoard((b) => ({ ...b, columns: b.columns.map((c) => (c.id === columnId ? { ...c, settings } : c)) }));
  }, []);

  const createColumn = useCallback(async (input: { scope: "item" | "subitem"; type: ColumnType; title: string }): Promise<Column | null> => {
    const res = await call("columns.create", { boardId: boardRef.current.id, ...input });
    if (!res.ok) {
      toast.error(res.message);
      return null;
    }
    setBoard((b) => ({ ...b, columns: [...b.columns, res.data] }));
    return res.data;
  }, [call]);

  const adoptColumn = useCallback((column: Column) => {
    setBoard((b) => ({
      ...b,
      columns: b.columns.some((c) => c.id === column.id) ? b.columns.map((c) => (c.id === column.id ? column : c)) : [...b.columns, column],
    }));
  }, []);

  const deleteColumn = useCallback(async (columnId: string) => {
    const res = await structural((b) => ({ ...b, columns: b.columns.filter((c) => c.id !== columnId) }), () => call("columns.delete", { columnId }));
    return res.ok;
  }, [structural, call]);

  const convertToPriority = useCallback(async (columnId: string) => {
    const res = await call("columns.convertToPriority", { columnId });
    if (!res.ok) {
      toast.error(res.message);
      return false;
    }
    adoptColumn(res.data);
    return true;
  }, [call, adoptColumn]);

  const updateGroup = useCallback(async (groupId: string, patch: { name?: string; color?: string }) => {
    const res = await structural(
      (b) => ({ ...b, groups: b.groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)) }),
      () => call("groups.update", { groupId, ...patch }),
    );
    return res.ok;
  }, [structural, call]);

  const createGroup = useCallback(async (name: string) => {
    const current = boardRef.current;
    const res = await call("groups.create", { boardId: current.id, name, color: nextGroupColor(current.groups) });
    if (!res.ok) return void toast.error(res.message);
    setBoard((b) => ({ ...b, groups: [...b.groups, res.data] }));
  }, [call]);

  const deleteGroup = useCallback(async (groupId: string) => {
    const res = await structural(
      (b) => ({ ...b, groups: b.groups.filter((g) => g.id !== groupId) }),
      () => call("groups.delete", { groupId, deleteItems: true }),
    );
    if (res.ok) router.refresh(); // its items leave every view
    return res.ok;
  }, [structural, router, call]);

  // A moved column or group: shown at once, then one update. place puts new positions on the board; save sends one.
  const saveOrder = useCallback(async (
    id: string, reorder: Reorder | null, place: (b: BoardDetail, next: ReadonlyMap<string, number>) => BoardDetail,
    save: (id: string, position: number) => Promise<Result<unknown>>,
  ) => {
    if (!reorder) return true;
    if ("position" in reorder) {
      const { position } = reorder;
      return (await structural((b) => place(b, new Map([[id, position]])), () => save(id, position))).ok;
    }
    // Rare: no room between the neighbours, so all of them are renumbered 1, 2, 3, one update each.
    const next = new Map(reorder.renumber.map((r) => [r.id, r.position]));
    setBoard((b) => place(b, next));
    for (const r of reorder.renumber) {
      const res = await save(r.id, r.position);
      if (!res.ok) {
        toast.error(res.message);
        router.refresh();
        return false;
      }
    }
    return true;
  }, [structural, router]);

  const moveColumn = useCallback((columnId: string, anchor: DropAnchor) => {
    const all = boardRef.current.columns;
    const scope = all.find((c) => c.id === columnId)?.scope;
    return saveOrder(
      columnId, reorderPosition(all.filter((c) => c.scope === scope).sort(byPosition), columnId, anchor),
      (b, next) => ({ ...b, columns: b.columns.map((c) => ({ ...c, position: next.get(c.id) ?? c.position })) }),
      (id, position) => call("columns.update", { columnId: id, position }),
    );
  }, [saveOrder, call]);

  const moveGroup = useCallback((groupId: string, anchor: DropAnchor) => saveOrder(
    groupId, reorderPosition([...boardRef.current.groups].sort(byPosition), groupId, anchor),
    (b, next) => ({ ...b, groups: b.groups.map((g) => ({ ...g, position: next.get(g.id) ?? g.position })).sort(byPosition) }),
    (id, position) => call("groups.update", { groupId: id, position }),
  ), [saveOrder, call]);

  const renameBoard = useCallback(async (name: string) => {
    const res = await structural((b) => ({ ...b, name }), () => call("boards.update", { boardId: boardRef.current.id, name }));
    if (res.ok) router.refresh(); // the sidebar shows the new name
  }, [structural, router, call]);

  const setBoardAppearance = useCallback(async (patch: AppearancePatch) => {
    const res = await structural((b) => ({ ...b, ...patch }), () => call("boards.update", { boardId: boardRef.current.id, ...patch }));
    if (res.ok) router.refresh(); // the sidebar shows the same square
    return res.ok;
  }, [structural, router, call]);

  const setBoardViews = useCallback(async (views: BoardDetail["views"]) => {
    const res = await structural((b) => ({ ...b, views }), () => call("boards.update", { boardId: boardRef.current.id, views }));
    return res.ok;
  }, [structural, call]);

  const uploadFiles = useCallback(async (item: Item, column: Column, list: File[]) => {
    if (otherTeam) return void toast.error(`Open this item on its board in ${otherTeam} to add files.`);
    if (isTempId(item.id)) return void toast.error("Wait until the item is saved, then add files.");
    for (const file of list) {
      const res = await uploadFile(file, { itemId: item.id, columnId: column.id });
      if (!res.ok) {
        toast.error(res.message);
        continue;
      }
      setFiles((f) => ({ ...f, [res.data.file.id]: res.data.file }));
      if (res.data.item) dispatch({ type: "adopt", item: res.data.item });
    }
  }, [otherTeam]);

  const removeFile = useCallback(async (fileId: string) => {
    const res = await call("files.delete", { fileId });
    if (!res.ok) return void toast.error(res.message);
    if (res.data.item) dispatch({ type: "adopt", item: res.data.item });
    undoToast("File removed", () => undoLatest(fileId, "files.delete").then((r) => {
      if (r.ok) router.refresh();
      return r;
    }));
  }, [router, call]);

  const rememberDoc = useCallback((doc: DocSummary) => setDocs((d) => ({ ...d, [doc.id]: doc })), []);

  const createDoc = useCallback(async (item: Item): Promise<DocSummary | null> => {
    const title = item.name.trim().slice(0, 200) || "Untitled";
    const res = await call("docs.create", { workspaceId: boardRef.current.workspaceId, title });
    if (!res.ok) {
      toast.error(res.message);
      return null;
    }
    return res.data;
  }, [call]);

  const cellContext = useMemo<CellContext>(() => ({
    members: initial.members,
    subitemsOf: (itemId) => subitemsByParent.get(itemId) ?? [],
    subitemColumns,
    itemColumns,
    isDone: (item) => isItemDone(item, item.parentId ? subitemColumns : itemColumns),
    updateColumnSettings: (columnId, settings) => updateColumn(columnId, { settings }),
    files,
    uploadFiles,
    removeFile,
    docs,
    rememberDoc,
    createDoc,
    goals,
    saveValue,
    groupColor: (item) => board.groups.find((g) => g.id === item.groupId)?.color ?? "gray",
  }), [initial.members, subitemsByParent, subitemColumns, itemColumns, updateColumn, files, uploadFiles, removeFile, docs, rememberDoc, createDoc, goals, saveValue, board.groups]);

  return {
    board, items, itemsById, members: initial.members, me: initial.me, itemColumns, subitemColumns, cellContext,
    pendingCount: state.pending.length, refusedCount: state.refused, updateItem, createItem, deleteItem, moveItem, bulkUpdate, bulkMove, moveItemsTo, moveToBoard, bulkDelete, duplicateItem, postComment, updateColumn, createColumn,
    adoptColumn, deleteColumn, convertToPriority, updateGroup, createGroup, deleteGroup, moveColumn, moveGroup, renameBoard, setBoardAppearance, setBoardViews, previewColumnSettings, countedBy,
  };
}
