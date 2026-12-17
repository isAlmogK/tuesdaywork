import { LABEL_COLORS, type LabelColor } from "./label-colors";

export interface Label { id: string; name: string; color: string }

function isLabel(x: unknown): x is Label {
  if (typeof x !== "object" || x === null) return false;
  const l = x as Record<string, unknown>;
  return typeof l.id === "string" && typeof l.name === "string" && typeof l.color === "string";
}

/** Status and priority keep labels under "labels"; dropdown keeps options under "options". */
export function readLabels(settings: Record<string, unknown>, key: "labels" | "options" = "labels"): Label[] {
  const raw = settings[key];
  return Array.isArray(raw) ? raw.filter(isLabel) : [];
}

export function addLabel(labels: Label[], name: string, color: string, id: string = crypto.randomUUID()): Label[] {
  return [...labels, { id, name: name.trim(), color }];
}

export function updateLabel(labels: Label[], id: string, patch: Partial<Omit<Label, "id">>): Label[] {
  return labels.map((l) => (l.id === id ? { ...l, ...patch } : l));
}

export function removeLabel(labels: Label[], id: string): Label[] {
  return labels.filter((l) => l.id !== id);
}

export function nextLabelColor(used: { color: string }[]): LabelColor {
  const taken = new Set(used.map((u) => u.color));
  return LABEL_COLORS.find((c) => !taken.has(c)) ?? "gray";
}

/** Green, orange and red mean Done, In Progress and Stuck, so groups never take them by default. */
export const GROUP_COLORS = ["blue", "purple", "teal", "indigo", "pink", "gray"] as const satisfies readonly LabelColor[];

/** The colour for a new group: the first group colour no group uses, then round the list again by count. */
export function nextGroupColor(groups: { color: string }[]): LabelColor {
  const taken = new Set(groups.map((g) => g.color));
  return GROUP_COLORS.find((c) => !taken.has(c)) ?? GROUP_COLORS[groups.length % GROUP_COLORS.length]!;
}

export function labelRank(labels: Label[], id: unknown): number | null {
  const index = labels.findIndex((l) => l.id === id);
  return index < 0 ? null : index;
}

export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
}

/** True when both lists hold the same ids, in any order. People and Dropdown pickers save nothing when they match. */
export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const ids = new Set(a);
  return b.every((id) => ids.has(id));
}

/** Moves the label at `from` to index `to` (a drag in the settings list); `to` past the end means last. */
export function moveLabelTo(labels: Label[], from: number, to: number): Label[] {
  const target = Math.min(Math.max(to, 0), labels.length - 1);
  if (from < 0 || from >= labels.length || target === from) return labels;
  const next = [...labels];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved!);
  return next;
}

/** New settings with these labels (or options). Drops a doneLabelId, doneLabelIds or holdLabelIds entry whose label
 *  is gone: core refuses dangling ones. */
export function withLabels(settings: Record<string, unknown>, labels: Label[], key: "labels" | "options" = "labels"): Record<string, unknown> {
  const next: Record<string, unknown> = { ...settings, [key]: labels };
  const ids = new Set(labels.map((l) => l.id));
  if (typeof next.doneLabelId === "string" && !ids.has(next.doneLabelId)) delete next.doneLabelId;
  if (Array.isArray(next.doneLabelIds)) next.doneLabelIds = next.doneLabelIds.filter((id) => ids.has(id));
  if (Array.isArray(next.holdLabelIds)) next.holdLabelIds = next.holdLabelIds.filter((id) => ids.has(id));
  return next;
}

// The default on-hold names, as in core's holdLabelIds (packages/core/src/my-work/assignment.ts).
const HOLD_NAMES = new Set(["on hold", "paused", "blocked", "waiting", "stuck"]);

/** The status labels that count as on hold in My Work: holdLabelIds when set ([] means none), else the labels named
 *  On hold, Paused, Blocked, Waiting or Stuck. */
export function chosenHoldIds(settings: Record<string, unknown>): string[] {
  const labels = readLabels(settings);
  const chosen = settings.holdLabelIds;
  return (Array.isArray(chosen) ? labels.filter((l) => chosen.includes(l.id)) : labels.filter((l) => HOLD_NAMES.has(l.name.trim().toLowerCase())))
    .map((l) => l.id);
}

/** Sets the on-hold labels (an empty list means none), in label order. */
export function withHoldLabels(settings: Record<string, unknown>, ids: string[]): Record<string, unknown> {
  return { ...settings, holdLabelIds: readLabels(settings).filter((l) => ids.includes(l.id)).map((l) => l.id) };
}

/** Sets the done labels (an empty list means none), in label order. Drops the older single doneLabelId, which
 *  settingsPatch then sends as null. */
export function withDoneLabels(settings: Record<string, unknown>, ids: string[]): Record<string, unknown> {
  const { doneLabelId: _previous, ...rest } = settings;
  return { ...rest, doneLabelIds: readLabels(settings).filter((l) => ids.includes(l.id)).map((l) => l.id) };
}
