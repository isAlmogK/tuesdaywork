"use client";

import type { GoalKind, GoalValue } from "@tuesday/core";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUiCall } from "@/lib/call-context";
import type { Column, GoalProgress, Group } from "@/lib/types";
import { cn } from "@/lib/utils";
import type { BoardOption } from "@/my-work/board-picker";
import { BoardPicker } from "@/my-work/board-picker-field";
import { formatNumber } from "../numbers/value";
import { buildGoal, draftFromValue, draftReading, GOAL_FIELDS, type DraftReading, type GoalDraft, type GoalErrors, type GoalField } from "./draft";
import { ANY, Field, ItemField, StatusField, UnitField, WhereField } from "./goal-fields";
import { loadBoards } from "./load-boards";
import { isBoardKind, MeasureRows, MEASURES } from "./measure-rows";
import { useGoalPreview } from "./use-goal-preview";
import { goalSourceText } from "./value";

const WHERE_TYPES = new Set(["status", "priority", "dropdown", "checkbox"]);
const SUM_TYPES = new Set(["numbers", "rating"]);
const FIELD_OF: Record<string, GoalField> = { boardId: "board", groupId: "group", whereColumnId: "where", whereValues: "where", sumColumnId: "sumColumn", itemId: "item", fromNow: "from" };
/** A change to any of these changes what is counted, so a saved start no longer means anything: it starts again. */
const SOURCE_KEYS = new Set(["boardId", "groupId", "whereColumnId", "whereValues", "sumColumnId"]);
const NO_SOURCE: GoalProgress["source"] = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };
const ALL_KINDS = MEASURES.map((m) => m.kind);
/** A target has no targets or steps of its own. */
const TARGET_KINDS = ALL_KINDS.filter((k) => k !== "targets" && k !== "subitems");

/** What the form knows as it is filled in, for a preview beside it. */
export interface GoalFormState {
  /** null until a way to measure is chosen. */
  kind: GoalKind | null;
  reading: DraftReading;
  /** Where the number comes from, as the card's link chip will say it; "" while unknown. */
  source: string;
}

/**
 * How a goal is measured, as one form: the ways to measure as a list, the chosen one open with its own fields (the
 * board and what counts on it, the target, the live number), and the status by hand under More. `before` and `after`
 * are the caller's own fields around it (the goal dialog's name, due date and owner) and `aside` a preview beside it,
 * from 640px. `target` is a goal's target (a subitem's cell). `check` validates the caller's fields on submit;
 * `onSave` gets the built value and whether it differs from `value`, and answers with errors to show, or null.
 */
export function GoalForm({ value, target, progress, before, after, aside, submitLabel, check, onSave, onClear, onCancel }: {
  value: GoalValue | undefined;
  target: boolean;
  progress: GoalProgress | undefined;
  before?: ReactNode;
  after?: ReactNode;
  aside?(state: GoalFormState): ReactNode;
  submitLabel: string;
  check?(): boolean;
  onSave(next: GoalValue, changed: boolean): Promise<GoalErrors | null>;
  onClear?(): void;
  onCancel?(): void;
}) {
  const { call, otherTeam } = useUiCall();
  const id = useId();
  const savedItemId = value?.measure.kind === "item" ? value.measure.itemId : null;
  // One item's goal stores only the item; its board (for the search) comes from the progress, or items.get below.
  const [draft, setDraft] = useState<GoalDraft | null>(() => (value
    ? { ...draftFromValue(value), ...(savedItemId && progress?.source.boardId ? { boardId: progress.source.boardId } : {}) }
    : null));
  const [errors, setErrors] = useState<GoalErrors>({});
  const [saving, setSaving] = useState(false);
  const [more, setMore] = useState(() => !!draft && draft.status !== "");
  const [oneGroup, setOneGroup] = useState(() => !!draft && draft.groupId !== "");
  const [boards, setBoards] = useState<BoardOption[] | null>(null);
  const [shape, setShape] = useState<{ boardId: string; groups: Group[]; columns: Column[] } | null>(null);
  // subitem is null until known: a saved item is read once (items.get) to learn whether it is a subitem.
  const [picked, setPicked] = useState<{ id: string; name: string | null; subitem: boolean | null } | null>(() =>
    (savedItemId ? { id: savedItemId, name: progress?.source.itemName ?? null, subitem: null } : null));
  const preview = useGoalPreview(draft);
  const reading: DraftReading = draft ? draftReading(draft, preview.data) : { text: "–", ratio: null, done: false, live: null };

  const fields = draft ? GOAL_FIELDS[draft.kind] : [];
  const has = (f: GoalField) => fields.includes(f);
  const boardKind = draft !== null && isBoardKind(draft.kind);
  const boardId = draft?.boardId ?? "";

  useEffect(() => {
    if (!boardKind || boards) return;
    let live = true;
    void loadBoards(call, otherTeam).then((list) => {
      if (!live) return;
      setBoards(list ?? []);
      if (!list) setErrors((e) => ({ ...e, board: "Couldn't load your boards. Close this and try again." }));
    });
    return () => { live = false; };
  }, [boardKind, boards, call, otherTeam]);

  useEffect(() => {
    if (!boardId || shape?.boardId === boardId) return;
    let live = true;
    void call("boards.get", { boardId }).then((res) => {
      if (!live) return;
      if (!res.ok) return setErrors((e) => ({ ...e, board: res.code === "not_found" ? "That board was deleted. Choose another." : res.message }));
      setShape({ boardId, groups: [...res.data.groups].sort((a, b) => a.position - b.position), columns: [...res.data.columns].sort((a, b) => a.position - b.position) });
    });
    return () => { live = false; };
  }, [boardId, shape?.boardId, call]);

  useEffect(() => {
    if (!savedItemId) return;
    let live = true;
    void call("items.get", { itemId: savedItemId }).then((res) => {
      if (!live) return;
      setPicked((p) => (p?.id === savedItemId ? { ...p, name: res.ok ? res.data.name : p.name, subitem: res.ok && res.data.parentId !== null } : p));
      if (res.ok) setDraft((d) => (d?.kind === "item" && d.itemId === savedItemId && !d.boardId ? { ...d, boardId: res.data.boardId } : d));
    });
    return () => { live = false; };
  }, [savedItemId, call]);

  function set(patch: Partial<GoalDraft>) {
    const restart = Object.keys(patch).some((k) => SOURCE_KEYS.has(k));
    setDraft((d) => (d ? { ...d, ...patch, ...(restart ? { start: "" } : {}) } : d));
    setErrors((e) => {
      const next = { ...e };
      delete next.form;
      for (const key of Object.keys(patch)) delete next[FIELD_OF[key] ?? (key as GoalField)];
      return next;
    });
  }
  function choose(kind: GoalKind) {
    // Switching the way to measure keeps the board, the group and the target already typed, where the new way has them.
    // Back to the saved way: as it was saved (arrow keys in the list choose as they move).
    setDraft((d) => {
      if (d?.kind === kind) return d;
      if (value?.measure.kind === kind) {
        const saved = draftFromValue(value);
        return { ...saved, boardId: saved.boardId || (isBoardKind(kind) ? d?.boardId ?? "" : ""), status: d?.status ?? saved.status };
      }
      const next = GOAL_FIELDS[kind];
      return {
        ...draftFromValue(undefined, kind),
        boardId: isBoardKind(kind) ? d?.boardId ?? "" : "",
        groupId: next.includes("group") ? d?.groupId ?? "" : "",
        target: next.includes("target") ? d?.target ?? "" : "",
        status: d?.status ?? "",
      };
    });
    setErrors((e) => (e.board && isBoardKind(kind) ? { board: e.board } : {}));
  }
  function pickBoard(next: string) {
    set({ boardId: next, groupId: "", whereColumnId: "", whereType: "", whereValues: [], sumColumnId: "", itemId: "" });
    setOneGroup(false);
    setPicked(null);
  }
  async function submit() {
    if (saving) return;
    const callerOk = check ? check() : true;
    if (!draft) return setErrors({ measure: "Choose how it's measured." });
    const built = buildGoal(draft, reading.live);
    if (!built.ok) return setErrors(built.errors);
    if (!callerOk) return;
    setSaving(true);
    const failed = await onSave(built.value, JSON.stringify(built.value) !== JSON.stringify(value));
    setSaving(false);
    if (failed) setErrors(failed);
  }

  const err = (f: GoalField) => errors[f] ?? preview.errors[f];
  const shown = shape && shape.boardId === boardId ? shape : null;
  const whereScope = draft?.kind === "item" && picked?.subitem ? "subitem" : "item";
  const whereColumns = shown?.columns.filter((c) => c.scope === whereScope && WHERE_TYPES.has(c.type)) ?? [];
  const sumColumns = shown?.columns.filter((c) => c.scope === "item" && SUM_TYPES.has(c.type)) ?? [];
  const number = (n: number) => formatNumber(n, { unit: preview.data?.unit ?? "", unitPosition: preview.data?.unitPosition ?? "right", decimals: null });

  const where = (d: GoalDraft, label: string, anyLabel: string) => (
    <WhereField id={`${id}-where`} label={label} anyLabel={anyLabel} error={err("where")} columns={whereColumns} draft={d} set={set} />
  );

  /** The board, and under it "Only one group": the group list shows once asked for, or when a group is saved. */
  const boardFields = (d: GoalDraft) => (
    <>
      <Field id={`${id}-board`} label="Board" error={err("board")}>
        {boards === null ? <p className="text-xs text-muted-foreground">Loading boards…</p> : (
          <BoardPicker labelId={`${id}-board-label`} boards={boards} value={boardId} onChange={pickBoard} />
        )}
      </Field>
      {has("group") && shown && shown.groups.length > 1 ? (
        oneGroup || d.groupId || err("group") ? (
          <Field id={`${id}-group`} label="Only this group" error={err("group")}>
            <Select value={d.groupId || ANY} onValueChange={(v) => set({ groupId: v === ANY ? "" : v })}>
              <SelectTrigger id={`${id}-group`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY}>All groups</SelectItem>
                {shown.groups.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        ) : (
          <Button type="button" size="xs" variant="ghost" className="-mt-2 -ml-2 w-fit text-muted-foreground" onClick={() => setOneGroup(true)}>
            Only one group
          </Button>
        )
      ) : null}
    </>
  );

  /** A count or a sum: everything so far, or only what comes after today; then the target, with the live number. */
  const countFields = (d: GoalDraft) => {
    const sum = d.kind === "sum";
    const live = reading.live;
    const from = d.fromNow && d.start !== "" ? Number(d.start) : live;
    const typed = d.fromNow && d.target.trim() !== "" ? Number(d.target.replace(/,/g, "")) : NaN;
    let targetHint: string | undefined;
    if (live !== null && !d.fromNow) targetHint = `${number(live)} right now.`;
    else if (from !== null && d.fromNow) {
      targetHint = Number.isFinite(typed) && typed !== 0
        ? `${number(from)} ${d.start !== "" ? "when this started" : "right now"}, so the goal is reached at ${number(from + typed)}.`
        : `${number(from)} ${d.start !== "" ? "when this started" : "right now"}.`;
    }
    return (
      <>
        <div className="grid min-w-0 gap-1.5" data-goal-field>
          <span id={`${id}-from-label`} className="text-sm leading-none font-medium">Count</span>
          <div role="group" aria-labelledby={`${id}-from-label`} className="grid gap-1 sm:grid-cols-2">
            <Choice on={!d.fromNow} onClick={() => { if (d.fromNow) set({ fromNow: false, start: "" }); }}>{sum ? "The whole total" : "Everything so far"}</Choice>
            <Choice on={d.fromNow} onClick={() => set({ fromNow: true })}>{sum ? "Added from today" : "New from today"}</Choice>
          </div>
        </div>
        <Field id={`${id}-target`} label={d.fromNow ? (sum ? "Amount to add" : "New ones to reach") : "Target"} hint={targetHint} error={err("target")}>
          <Input id={`${id}-target`} inputMode="decimal" className="tabular-nums" value={d.target} onChange={(e) => set({ target: e.target.value })} />
        </Field>
      </>
    );
  };

  /** The fields under the chosen way to measure. */
  const rowFields = (d: GoalDraft) => {
    if (d.kind === "targets" || d.kind === "subitems") return null;
    if (d.kind === "manual") {
      return (
        <>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field id={`${id}-current`} label="Number now" error={err("current")}>
              <Input id={`${id}-current`} inputMode="decimal" className="tabular-nums" value={d.current} onChange={(e) => set({ current: e.target.value })} />
            </Field>
            <Field id={`${id}-target`} label="Target" error={err("target")}>
              <Input id={`${id}-target`} inputMode="decimal" className="tabular-nums" value={d.target} onChange={(e) => set({ target: e.target.value })} />
            </Field>
          </div>
          <UnitField id={`${id}-unit`} error={err("unit")} draft={d} set={set} />
          <Field id={`${id}-start`} label="Starting number" hint="Where the number began, if not 0. Progress is measured from there." error={err("start")}>
            <Input id={`${id}-start`} inputMode="decimal" className="tabular-nums" placeholder="0" value={d.start} onChange={(e) => set({ start: e.target.value })} />
          </Field>
        </>
      );
    }
    const rightNow = preview.data && !has("from") ? <p className="text-xs text-muted-foreground tabular-nums">Right now: {reading.text}</p> : null;
    if (d.kind === "item") {
      return (
        <>
          {boardFields(d)}
          <ItemField id={`${id}-item`} error={err("item")} boardId={boardId} itemId={d.itemId} pickedName={picked?.name ?? null}
            onPick={(r) => {
              set({ itemId: r.id, ...(r.boardId !== d.boardId ? { boardId: r.boardId, whereColumnId: "", whereType: "", whereValues: [] } : {}) });
              setPicked({ id: r.id, name: r.name, subitem: r.parentId !== null });
            }}
            onChange={() => { set({ itemId: "", whereColumnId: "", whereType: "", whereValues: [] }); setPicked(null); }} />
          {d.itemId && shown && picked?.subitem != null ? where(d, "Done when", "Its status is done") : null}
          {rightNow}
        </>
      );
    }
    if (!shown) return boardFields(d);
    return (
      <>
        {boardFields(d)}
        {d.kind === "sum" ? (
          <Field id={`${id}-sum`} label="Number column" error={err("sumColumn")}>
            {sumColumns.length === 0 ? <p className="text-xs text-muted-foreground">This board has no Numbers or Rating column.</p> : (
              <Select value={d.sumColumnId || undefined} onValueChange={(v) => set({ sumColumnId: v })}>
                <SelectTrigger id={`${id}-sum`}><SelectValue placeholder="Choose a column" /></SelectTrigger>
                <SelectContent>{sumColumns.map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}</SelectContent>
              </Select>
            )}
          </Field>
        ) : null}
        {d.kind === "count" ? where(d, "Items where", "Any item") : null}
        {d.kind === "sum" ? where(d, "Only items where", "Any item") : null}
        {has("from") ? countFields(d) : null}
        {rightNow}
      </>
    );
  };

  const state: GoalFormState = {
    kind: draft?.kind ?? null,
    reading,
    source: draft ? goalSourceText({ kind: draft.kind, source: preview.data?.source ?? NO_SOURCE }) : "",
  };
  const moreOpen = more || (draft?.status ?? "") !== "";
  return (
    <form className="grid min-w-0 gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className={cn("grid min-w-0 gap-4", aside && "sm:grid-cols-[minmax(0,1fr)_15rem]")}>
        <div className="grid min-w-0 content-start gap-4">
          {before}
          <MeasureRows kind={draft?.kind ?? null} kinds={target ? TARGET_KINDS : ALL_KINDS} onChoose={choose} error={err("measure")}>
            {draft ? rowFields(draft) : null}
          </MeasureRows>
          {after}
          {draft ? (
            <div className="grid gap-2">
              <Button type="button" size="xs" variant="ghost" className="-ml-2 w-fit text-muted-foreground" aria-expanded={moreOpen} onClick={() => setMore(!moreOpen)}>
                {moreOpen ? <ChevronDownIcon aria-hidden /> : <ChevronRightIcon aria-hidden />}More
              </Button>
              {moreOpen ? <StatusField id={`${id}-status`} status={draft.status} set={set} /> : null}
            </div>
          ) : null}
        </div>
        {aside ? aside(state) : null}
      </div>
      {err("form") ? <p role="alert" className="text-xs text-destructive">{err("form")}</p> : null}
      <div className="flex items-center gap-2">
        {value && onClear ? <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={onClear}>Disconnect</Button> : null}
        <span className="flex-1" />
        {onCancel ? <Button type="button" size="sm" variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button> : null}
        <Button type="submit" size="sm" disabled={saving}>{saving ? "Saving…" : submitLabel}</Button>
      </div>
    </form>
  );
}

/** One of two choices side by side: the chosen one is outlined in the primary colour, with a dot. */
function Choice({ on, onClick, children }: { on: boolean; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button" aria-pressed={on} onClick={onClick}
      className={cn(
        "flex min-h-8 min-w-0 items-center gap-2 rounded-md border bg-background px-2.5 py-1 text-left text-sm outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring",
        on ? "border-primary font-medium" : "text-muted-foreground hover:text-foreground",
      )}
    >
      <span aria-hidden className={cn("flex size-3.5 shrink-0 items-center justify-center rounded-full border", on ? "border-primary" : "border-muted-foreground/60")}>
        {on ? <span className="size-1.5 rounded-full bg-primary" /> : null}
      </span>
      <span className="min-w-0">{children}</span>
    </button>
  );
}
