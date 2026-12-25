import type { ComponentType } from "react";
import type { Failure } from "@/lib/result";
import type { Column, DocSummary, FileInfo, GoalProgress, Item, Member } from "@/lib/types";
import type { SortKey } from "./shared/compare";

/** What cells and editors may read or change beyond their own value. */
export interface CellContext {
  members: Member[];
  subitemsOf(itemId: string): Item[];
  subitemColumns: Column[];
  /** The board's item columns (Formula cells read the item's own columns). */
  itemColumns: Column[];
  /** Whether an item counts as done (first status column of its scope, see columns/shared/done.ts). */
  isDone(item: Item): boolean;
  /** Optimistic; resolves false (after a toast) when the server refuses. */
  updateColumnSettings(columnId: string, settings: Record<string, unknown>): Promise<boolean>;
  /** Details of the files in this board's Files cells, by id. */
  files: Record<string, FileInfo>;
  /** Uploads to an item's Files cell (one request per file); toasts on failure. */
  uploadFiles(item: Item, column: Column, files: File[]): Promise<void>;
  /** files.delete, with an Undo toast. */
  removeFile(fileId: string): Promise<void>;
  /** Docs in this board's Doc cells (and docs just picked or created), by id. */
  docs: Record<string, DocSummary>;
  /** Shows a picked or new doc's title before the board reloads. */
  rememberDoc(doc: DocSummary): void;
  /** docs.create in the board's workspace, titled after the item; null (after a toast) when refused. */
  createDoc(item: Item): Promise<DocSummary | null>;
  /** Progress of this board's Goal cells (goals.progress), keyed by goalKey(itemId, columnId). Empty off a board. */
  goals: Map<string, GoalProgress>;
  /**
   * Saves one cell through the board's item update path (shown at once, ⌘Z undoes it) and hands back the refusal
   * instead of toasting it, for editors that show errors under their fields (Goal). null when saved.
   */
  saveValue(item: Item, columnId: string, next: unknown): Promise<Failure | null>;
  /** The colour of the item's group (a label colour name); "gray" when unknown. Board views only. */
  groupColor?(item: Item): string;
}

export interface CellProps<V> { value: V | undefined; column: Column; item: Item; ctx: CellContext }

export interface EditorProps<V> extends CellProps<V> {
  /** null clears the value. */
  onCommit(next: V | null): void;
  onCancel(): void;
}

export interface ColumnUi<V> {
  Cell: ComponentType<CellProps<V>>;
  /** Missing for read-only and toggle types. */
  Editor?: ComponentType<EditorProps<V>>;
  /** For types that change on activation instead of opening an editor (checkbox). */
  toggle?(value: V | undefined): V;
  sortValue(value: V | undefined, column: Column, item: Item, ctx: CellContext): SortKey;
}
