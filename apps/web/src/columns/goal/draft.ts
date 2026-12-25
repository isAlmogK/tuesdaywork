import type { GoalKind, GoalOverride, GoalProgress, GoalValue, GoalWhere } from "@tuesday/core";
import type { Failure } from "@/lib/result";
import { parseNumber } from "../numbers/value";
import { goalCellText } from "./value";

/** The Goal editor's form, as typed: numbers stay text until Save. Empty ids mean "Any group", "All items", none yet. */
export interface GoalDraft {
  kind: GoalKind;
  boardId: string;
  groupId: string;
  whereColumnId: string;
  /** How the chosen Narrow by column matches: its labels or options, or a Checkbox being checked. */
  whereType: "" | "labels" | "checkbox";
  whereValues: string[];
  sumColumnId: string;
  itemId: string;
  /** For a goal that counts only new ones (fromNow): how many new ones to reach, not the saved target. */
  target: string;
  /**
   * A number sent in: its starting number. With fromNow: the saved number it counts from, "" until it is saved. A count
   * or a sum without fromNow has one only when it was saved with a target below its start; it is kept as saved.
   */
  start: string;
  /** A count or a sum: count only what comes after today's number ("New from today"). */
  fromNow: boolean;
  current: string;
  unit: string;
  unitPosition: "left" | "right";
  /** "" is Automatic. */
  status: "" | GoalOverride;
}

export type GoalField = "measure" | "board" | "group" | "where" | "sumColumn" | "item" | "target" | "from" | "start" | "current" | "unit" | "form";
export type GoalErrors = Partial<Record<GoalField, string>>;

/** The fields each way of measuring shows, in the editor's order (Status is always there). */
export const GOAL_FIELDS: Record<GoalKind, GoalField[]> = {
  board_done: ["board", "group"],
  count: ["board", "group", "where", "target", "from"],
  sum: ["board", "group", "where", "sumColumn", "target", "from"],
  item: ["board", "item", "where"],
  subitems: [],
  targets: [],
  manual: ["current", "target", "unit", "start"],
};

const text = (n: number | undefined) => (n === undefined ? "" : String(n));
/** A difference of two typed numbers without float dust (0.3 - 0.1). */
const tidy = (n: number) => Math.round(n * 1e6) / 1e6;

/** The form for a saved goal, or an empty one for `kind`. */
export function draftFromValue(value: GoalValue | undefined, kind: GoalKind = value?.measure.kind ?? "board_done"): GoalDraft {
  const m = value?.measure;
  const where = m && (m.kind === "count" || m.kind === "sum" || m.kind === "item") ? m.where : undefined;
  // A count or a sum saved with a start below its target counts only what came after it: the form shows how many new
  // ones to reach. A target below the start (a number to bring down) opens as it was saved.
  const fromNow = !!value && !!value.start && GOAL_FIELDS[kind].includes("from") && (value.target === undefined || value.target > value.start);
  return {
    kind,
    boardId: m && "boardId" in m ? m.boardId : "",
    groupId: m && "groupId" in m ? (m.groupId ?? "") : "",
    whereColumnId: where?.columnId ?? "",
    whereType: where ? (where.checked ? "checkbox" : "labels") : "",
    whereValues: where?.values ?? [],
    sumColumnId: m?.kind === "sum" ? m.columnId : "",
    itemId: m?.kind === "item" ? m.itemId : "",
    target: text(fromNow && value?.target !== undefined ? tidy(value.target - value.start!) : value?.target),
    start: text(value?.start),
    fromNow,
    current: m?.kind === "manual" ? String(m.current) : "",
    unit: value?.unit ?? "",
    unitPosition: value?.unitPosition ?? "right",
    status: value?.status ?? "",
  };
}

/**
 * The value to save, or what to fix first, per field. `live` is the source's number right now (goals.preview): a goal
 * that counts only new ones and has no saved start yet starts there.
 */
export function buildGoal(d: GoalDraft, live: number | null = null): { ok: true; value: GoalValue } | { ok: false; errors: GoalErrors } {
  const errors: GoalErrors = {};
  const needs = new Set(GOAL_FIELDS[d.kind]);
  const number = (field: GoalField, raw: string, missing?: string): number | undefined => {
    const parsed = parseNumber(raw);
    if (!parsed.ok) errors[field] = "Enter a number.";
    else if (parsed.value === null && missing) errors[field] = missing;
    return parsed.ok ? (parsed.value ?? undefined) : undefined;
  };

  // One item's goal stores only the item: its board just narrows the search.
  if (needs.has("board") && d.kind !== "item" && !d.boardId) errors.board = "Choose a board.";
  if (needs.has("item") && !d.itemId) errors.item = "Choose an item.";
  if (needs.has("sumColumn") && !d.sumColumnId) errors.sumColumn = "Choose a number column.";
  let where: GoalWhere | undefined;
  if (needs.has("where") && d.whereColumnId) {
    if (d.whereType === "checkbox") where = { columnId: d.whereColumnId, checked: true };
    else if (d.whereValues.length === 0) errors.where = "Choose at least one label.";
    else where = { columnId: d.whereColumnId, values: d.whereValues };
  }
  let target = needs.has("target") ? number("target", d.target, "Enter a target.") : undefined;
  // A count or a sum keeps a saved start only while it isn't counting new ones (see GoalDraft.start).
  let start = needs.has("start") || (needs.has("from") && !d.fromNow && d.start.trim() !== "") ? number("start", d.start) : undefined;
  if (needs.has("from") && d.fromNow && target !== undefined) {
    const base = d.start === "" ? live : Number(d.start);
    if (target <= 0) errors.target = "Enter a number above 0.";
    else if (base === null || !Number.isFinite(base)) errors.form = "Still reading the board. Try again in a moment.";
    else {
      // From 0 there is nothing to leave out: it saves as a plain goal.
      start = base === 0 ? undefined : base;
      target = tidy(base + target);
    }
  }
  const current = needs.has("current") ? number("current", d.current, "Enter the current number.") : undefined;
  if (target !== undefined && target === (start ?? 0) && !errors.target) errors.target = "The target can't be the same as the start.";
  const unit = needs.has("unit") ? d.unit.trim() : "";
  if (unit.length > 12) errors.unit = "Keep the unit to 12 characters or fewer.";
  if (Object.keys(errors).length) return { ok: false, errors };

  const group = d.groupId ? { groupId: d.groupId } : {};
  const narrow = where ? { where } : {};
  const measure: GoalValue["measure"] =
    d.kind === "board_done" ? { kind: "board_done", boardId: d.boardId, ...group }
      : d.kind === "count" ? { kind: "count", boardId: d.boardId, ...group, ...narrow }
        : d.kind === "sum" ? { kind: "sum", boardId: d.boardId, ...group, columnId: d.sumColumnId, ...narrow }
          : d.kind === "item" ? { kind: "item", itemId: d.itemId, ...narrow }
            : d.kind === "subitems" ? { kind: "subitems" }
              : d.kind === "targets" ? { kind: "targets" }
                : { kind: "manual", current: current! };
  return {
    ok: true,
    value: {
      measure,
      ...(target !== undefined ? { target } : {}),
      ...(start !== undefined ? { start } : {}),
      ...(unit ? { unit, ...(d.unitPosition === "left" ? { unitPosition: "left" as const } : {}) } : {}),
      ...(d.status ? { status: d.status } : {}),
    },
  };
}

/** What goals.preview answers: the source's numbers as goals.progress would read them. */
export type GoalPreview = Pick<GoalProgress, "current" | "target" | "start" | "ratio" | "done" | "unit" | "unitPosition" | "source" | "problem">;

/** The kinds goals.preview can read before a save (subitems and targets need the saved goal, manual has no source). */
export const PREVIEW_KINDS: ReadonlySet<GoalKind> = new Set(["board_done", "count", "sum", "item"]);

/**
 * The draft goals.preview is asked about. A count or a sum is read plain, from 0 and against a stand-in target of 1,
 * so the form can say how many there are right now and typing a target asks nothing new: draftReading works out the
 * rest.
 */
export function previewDraft(d: GoalDraft): GoalDraft | null {
  if (!PREVIEW_KINDS.has(d.kind)) return null;
  if (!GOAL_FIELDS[d.kind].includes("from")) return d;
  return { ...d, fromNow: false, start: "", target: "1" };
}

/** What the form and the preview card show for a draft: its numbers as the card will read, and the ring's share. */
export interface DraftReading {
  /** "12 / 100", "Done", "No targets yet"; "–" while the draft is incomplete or the number is on its way. */
  text: string;
  /** 0 to 1 and beyond; null when there is nothing to draw yet. */
  ratio: number | null;
  done: boolean;
  /** The source's number right now, for "44 right now"; null when unknown or not a count or a sum. */
  live: number | null;
}

const NO_SOURCE: GoalProgress["source"] = { boardId: null, boardName: null, groupName: null, columnTitle: null, itemName: null, whereText: null };
const EMPTY: DraftReading = { text: "–", ratio: null, done: false, live: null };

/**
 * The draft's reading. `preview` is goals.preview's answer for previewDraft(d), or null while it is on its way. A
 * number sent in reads from the form alone; its own targets and steps have nothing to read before they are saved.
 */
export function draftReading(d: GoalDraft, preview: GoalPreview | null): DraftReading {
  if (d.kind === "targets") return { ...EMPTY, text: "No targets yet" };
  if (d.kind === "subitems") return { ...EMPTY, text: "No steps yet" };
  const live = GOAL_FIELDS[d.kind].includes("from") ? (preview?.current ?? null) : null;
  const built = buildGoal(d, live);
  if (d.kind === "manual") {
    if (!built.ok || built.value.measure.kind !== "manual") return EMPTY;
    const { target = null, start = 0, unit = null, unitPosition = "right" } = built.value;
    const current = built.value.measure.current;
    const ratio = target === null || target === start ? null : Math.max(0, (current - start) / (target - start));
    return { text: goalCellText({ kind: "manual", current, target, done: false, unit, unitPosition, source: NO_SOURCE, problem: null }), ratio, done: ratio !== null && ratio >= 1, live: null };
  }
  if (!preview) return EMPTY;
  if (preview.problem) return { text: goalCellText({ ...preview, kind: d.kind }), ratio: null, done: false, live: null };
  if (live === null) return { text: goalCellText({ ...preview, kind: d.kind }), ratio: preview.ratio, done: preview.done, live: null };
  // A count or a sum: the live number against the target as typed, less the start when it counts only new ones.
  if (!built.ok || built.value.target === undefined) return { ...EMPTY, live };
  const { target, start = 0 } = built.value;
  const ratio = target === start ? null : Math.max(0, (live - start) / (target - start));
  return { text: goalCellText({ ...preview, kind: d.kind, current: live, target, start }), ratio, done: ratio !== null && ratio >= 1, live };
}

/**
 * A refusal as plain words under the field it is about; anything else under the buttons. `prefix` is what the field
 * keys start with: the column id for a save (items.update), "value" for goals.preview.
 */
export function goalErrors(failure: Failure, prefix: string): GoalErrors {
  if (failure.code === "not_found") {
    const what = failure.message.split(" ")[0];
    if (what === "Board") return { board: "That board was deleted. Choose another." };
    if (what === "Item") return { item: "That item was deleted. Choose another." };
    if (what === "Group") return { group: "That group was deleted. Choose another." };
    return { form: "A column this goal uses was deleted. Choose again." };
  }
  const fields = (failure.details as { fields?: Record<string, string> } | undefined)?.fields;
  if (failure.code !== "invalid" || !fields) return { form: failure.message };
  const errors: GoalErrors = {};
  for (const key of Object.keys(fields)) {
    const path = key.startsWith(`${prefix}.`) ? key.slice(prefix.length + 1) : key;
    if (path === "measure.groupId") errors.group = "That group isn't on this board. Choose another.";
    else if (path === "measure.columnId") errors.sumColumn = "Choose a Numbers or Rating column.";
    else if (path === "measure.where.columnId") errors.where = "Narrow by a Status, Priority, Dropdown or Checkbox column.";
    else if (path.startsWith("measure.where.")) errors.where = "Some of those labels are gone. Choose again.";
    else errors.form = fields[key];
  }
  return errors;
}
