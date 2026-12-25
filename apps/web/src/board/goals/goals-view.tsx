"use client";

import { PlusIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { BoardArt } from "@/components/empty-art";
import { EmptyState } from "@/components/empty-state";
import { InlineEdit } from "@/components/inline-edit";
import { Button } from "@/components/ui/button";
import { goalKey } from "@/columns/goal/value";
import { accentColor, solidColor } from "@/columns/shared/label-colors";
import { chipClass } from "@/my-work/add-row";
import type { Column, Group, Item } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useBoardApi } from "../board-context";
import { cardFields } from "../kanban/card-fields";
import { GroupMenu } from "../table/group-menu";
import type { Section } from "../view/group-by";
import { EMPTY_VIEW } from "../view/types";
import { useView } from "../view/view-context";
import { GoalCard } from "./goal-card";
import { goalValueOf } from "./goal-parts";
import { GOAL_COLUMN } from "./use-target-column";
import { chipKey, goalChips, type ChipKey, type SummaryGoal } from "./summary";

/**
 * The Goals view: status chips that filter, then one card per top-level item, under its group's title when the board
 * has more than one group. A group's title is where the group is renamed, recoloured, moved and deleted (a goals board
 * has no table to do it in), and has its own New goal; an empty group shows too, unless the view is searched or
 * filtered. `sections` are the board's groups (Group by doesn't apply), `subitems` the targets by goal, `columns` the
 * visible item columns (the first People column gives the owners, the first Date column the due date). `onNewGoal`
 * opens the goal dialog for a group.
 */
export function GoalsView({ sections, subitems, columns, onNewGoal }: {
  sections: Section[];
  subitems: ReadonlyMap<string, Item[]>;
  columns: Column[];
  onNewGoal(groupId: string): void;
}) {
  const api = useBoardApi();
  const { view, setView } = useView();
  const many = api.board.groups.length > 1;
  // A goal's value is in the first item Goal column by position; a target's in the first subitem one.
  const column = api.itemColumns.find((c) => c.type === "goal");
  const targetColumn = api.subitemColumns.find((c) => c.type === "goal");
  const { people, date } = cardFields(columns);
  // The chosen chip, with how many goals there were then: a goal added since shows whatever its status.
  const [chip, setChip] = useState<{ key: ChipKey; goals: number } | null>(null);

  const goals = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  // Each goal as the chips count it.
  const counted = useMemo(() => new Map<string, SummaryGoal>(goals.map((item) => {
    const progress = column ? api.cellContext.goals.get(goalKey(item.id, column.id)) : undefined;
    return [item.id, { connected: goalValueOf(item, column) !== undefined, status: progress?.status ?? null, due: !!progress?.due }];
  })), [goals, column, api.cellContext.goals]);
  const chips = useMemo(() => goalChips([...counted.values()]), [counted]);
  // A chip whose last goal moved on (its status changed) stops filtering, and so does one chosen before a goal was added.
  const active = chip !== null && goals.length <= chip.goals && chips.some((c) => c.key === chip.key) ? chip.key : null;

  if (!column) {
    return (
      <EmptyState art={<BoardArt />} message="This board has no Goal column." hint="A Goal column says how each goal is measured.">
        <Button variant="outline" onClick={() => void api.createColumn({ scope: "item", ...GOAL_COLUMN })}>Add a Goal column</Button>
      </EmptyState>
    );
  }
  if (goals.length === 0) {
    if (api.items.some((i) => i.parentId === null)) {
      return (
        <EmptyState message="No items match this view.">
          <Button size="sm" variant="outline" onClick={() => setView(EMPTY_VIEW)}>Clear view</Button>
        </EmptyState>
      );
    }
    if (api.board.groups.length === 0) {
      return (
        <EmptyState art={<BoardArt />} message="This board has no groups yet." hint="Groups hold the board's items, like weeks or stages.">
          <Button variant="outline" onClick={() => void api.createGroup("New group")}>New group</Button>
        </EmptyState>
      );
    }
    // The action is the toolbar's New goal, right above: the one primary button stays the only one. With several
    // groups, the groups show instead, each with its own New goal.
    if (!many) return <EmptyState art={<BoardArt />} message="No goals yet." hint="Add one with New goal." />;
  }

  const narrowed = view.search !== "" || view.people.length > 0 || view.filters.length > 0 || active !== null;
  const inChip = (item: Item) => active === null || (counted.has(item.id) && chipKey(counted.get(item.id)!) === active);
  const filtered = active === null ? sections : sections.map((s) => ({ ...s, items: s.items.filter(inChip) }));
  const shown = many && narrowed ? filtered.filter((s) => s.items.length > 0) : filtered;
  const order = api.board.groups.map((g) => g.id);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-8">
      <div className="flex flex-col gap-6">
        {goals.length === 0 ? null : (
          <div role="group" aria-label="Filter goals by status" className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:overflow-visible md:px-0">
            {chips.map((c) => {
              const on = c.key === "all" ? active === null : active === c.key;
              return (
                <button key={c.key} type="button" aria-pressed={on} className={cn(chipClass(on), "shrink-0 whitespace-nowrap", on && "font-medium")} onClick={() => setChip(c.key === "all" ? null : { key: c.key, goals: goals.length })}>
                  {c.key === "all" ? null : (
                    <span aria-hidden className={cn("size-2 shrink-0 rounded-full", !c.color && "border border-muted-foreground")} style={c.color ? { backgroundColor: solidColor(c.color) } : undefined} />
                  )}
                  {c.label}
                  <span className={cn("tabular-nums", on ? "text-muted-foreground" : undefined)}>{c.count}</span>
                </button>
              );
            })}
          </div>
        )}
        {shown.map((section) => (
          <section key={section.group.id} aria-label={many ? section.group.name : undefined} className="flex flex-col gap-3">
            {many ? <GroupTitle group={section.group} order={order} onNewGoal={() => onNewGoal(section.group.id)} /> : null}
            {many && section.items.length === 0 ? <p className="text-sm text-muted-foreground">No goals in this group yet.</p> : null}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {section.items.map((item) => (
                <GoalCard
                  key={item.id}
                  item={item}
                  column={column}
                  targetColumn={targetColumn}
                  targets={subitems.get(item.id) ?? []}
                  people={people}
                  date={date}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

/**
 * A group's title on a goals board: its name (double-click, or the menu's Rename), the table's group menu (Color, Move
 * up and down past the neighbouring group, Add group, Delete) and New goal, which adds a goal to this group.
 */
function GroupTitle({ group, order, onNewGoal }: { group: Group; order: string[]; onNewGoal(): void }) {
  const api = useBoardApi();
  const [renaming, setRenaming] = useState(false);
  const at = order.indexOf(group.id);
  const steps = {
    up: at > 0,
    down: at >= 0 && at < order.length - 1,
    run: (step: -1 | 1) => {
      const neighbour = order[at + step];
      if (neighbour) void api.moveGroup(group.id, { id: neighbour, side: step === -1 ? "before" : "after" });
    },
  };
  return (
    <div className="flex items-center gap-1.5" style={{ color: accentColor(group.color) }}>
      <h2 className="min-w-0 text-sm font-medium">
        <InlineEdit
          value={group.name}
          label="Group name"
          editing={renaming}
          onEditingChange={setRenaming}
          onSave={(name) => void api.updateGroup(group.id, { name })}
          className="text-sm font-medium"
        />
      </h2>
      <GroupMenu group={group} steps={steps} onRename={() => setRenaming(true)} />
      <Button size="xs" variant="ghost" className="text-muted-foreground" aria-label={`New goal in ${group.name}`} onClick={onNewGoal}>
        <PlusIcon /> New goal
      </Button>
    </div>
  );
}
