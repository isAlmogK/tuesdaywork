"use client";

import type { GoalValue } from "@tuesday/core";
import { PencilIcon } from "lucide-react";
import { cloneElement, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateValue, type DateValue } from "@/columns/date/value";
import { goalErrors, type GoalErrors } from "@/columns/goal/draft";
import { Field } from "@/columns/goal/goal-fields";
import { GoalForm, type GoalFormState } from "@/columns/goal/goal-form";
import { goalKey } from "@/columns/goal/value";
import { PersonAvatar } from "@/columns/people/avatars";
import { displayName } from "@/columns/people/value";
import type { Column, Item, Member } from "@/lib/types";
import { useBoardApi } from "../board-context";
import { DuePick } from "./due-pick";
import { goalValueOf } from "./goal-parts";
import { GoalBar } from "./goal-bar";
import { splitNumber } from "./goal-text";

// Radix Select items can't have an empty value.
const NO_OWNER = "__none";

/** The goal the dialog is for: a new one in a group, or one that exists (a goal, or a target of one) and its Goal column. */
export type GoalDialogFor = { groupId: string } | { item: Item; column: Column };

/**
 * The goal dialog: makes a goal, or edits one. Its name, how it is measured (GoalForm), its due date and owner on the
 * left; a preview of its card on the right, from 640px. The due date and owner are the board's first Date and People
 * columns (the subitem ones for a target), and are left out on a board without them.
 */
export function GoalDialog({ open, onOpenChange, goal }: { open: boolean; onOpenChange(open: boolean): void; goal: GoalDialogFor }) {
  const editing = "item" in goal;
  const target = editing && goal.item.parentId !== null;
  const title = !editing ? "New goal" : target ? "Edit target" : "Edit goal";
  // The dialog has no trigger of its own, so it hands focus back to whatever opened it.
  const opener = useRef<Element | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto sm:max-w-2xl"
        onOpenAutoFocus={() => { opener.current = document.activeElement; }}
        onCloseAutoFocus={() => { if (opener.current instanceof HTMLElement) opener.current.focus(); }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">Its name, how it is measured, its due date and its owner.</DialogDescription>
        </DialogHeader>
        {open ? <GoalDialogBody goal={goal} target={target} close={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function GoalDialogBody({ goal, target, close }: { goal: GoalDialogFor; target: boolean; close(): void }) {
  const api = useBoardApi();
  const id = useId();
  const item = "item" in goal ? goal.item : null;
  const columns = target ? api.subitemColumns : api.itemColumns;
  const goalColumn = "item" in goal ? goal.column : columns.find((c) => c.type === "goal");
  const dateColumn = columns.find((c) => c.type === "date");
  const peopleColumn = columns.find((c) => c.type === "people");
  const savedDue = item && dateColumn ? (item.values[dateColumn.id] as DateValue | null | undefined)?.date ?? "" : "";
  const savedOwners = item && peopleColumn ? (item.values[peopleColumn.id] as string[] | null | undefined) ?? [] : [];
  const [name, setName] = useState(item?.name ?? "");
  const [nameError, setNameError] = useState<string | null>(null);
  const [due, setDue] = useState(savedDue);
  // A new goal is yours until you say otherwise.
  const [owner, setOwner] = useState(item ? savedOwners[0] ?? "" : api.members.some((m) => m.userId === api.me) ? api.me : "");
  const what = target ? "target" : "goal";

  if (!goalColumn) return <p className="text-sm text-muted-foreground">This board has no Goal column yet. Add one, then make the goal.</p>;

  function check(): boolean {
    if (name.trim()) return true;
    setNameError(`Give the ${what} a name.`);
    return false;
  }

  async function save(next: GoalValue, changed: boolean): Promise<GoalErrors | null> {
    if (!goalColumn) return null;
    if (!item) {
      if (!("groupId" in goal)) return null;
      const values: Record<string, unknown> = { [goalColumn.id]: next };
      if (dateColumn && due) values[dateColumn.id] = { date: due };
      if (peopleColumn && owner) values[peopleColumn.id] = [owner];
      const made = await api.createItem({ groupId: goal.groupId, name: name.trim(), values });
      if (!made) return { form: "The goal wasn't made. Try again." };
      close();
      return null;
    }
    if (changed) {
      const failure = await api.cellContext.saveValue(item, goalColumn.id, next);
      if (failure) return goalErrors(failure, goalColumn.id);
    }
    const values: Record<string, unknown> = {};
    if (dateColumn && due !== savedDue) values[dateColumn.id] = due ? { date: due } : null;
    if (peopleColumn && owner !== (savedOwners[0] ?? "")) {
      // The field is the first owner: the others stay.
      const others = savedOwners.slice(1).filter((u) => u !== owner);
      const owners = owner ? [owner, ...others] : others;
      values[peopleColumn.id] = owners.length > 0 ? owners : null;
    }
    const rename = name.trim() !== item.name;
    if (rename || Object.keys(values).length > 0) {
      api.updateItem(item.id, { ...(rename ? { name: name.trim() } : {}), ...(Object.keys(values).length > 0 ? { values } : {}) });
    }
    close();
    return null;
  }

  const ownerMember = api.members.find((m) => m.userId === owner);
  return (
    <GoalForm
      value={item ? goalValueOf(item, goalColumn) : undefined}
      target={target}
      progress={item ? api.cellContext.goals.get(goalKey(item.id, goalColumn.id)) : undefined}
      submitLabel={item ? "Save" : "Create goal"}
      check={check}
      onSave={save}
      onCancel={close}
      before={(
        <Field id={`${id}-name`} label="Name" error={nameError ?? undefined}>
          <Input
            id={`${id}-name`} value={name} placeholder={target ? "Target name" : "What do you want to reach?"} autoComplete="off"
            onChange={(e) => { setName(e.target.value); setNameError(null); }}
          />
        </Field>
      )}
      after={dateColumn || peopleColumn ? (
        <div className="grid min-w-0 items-start gap-3 sm:grid-cols-2">
          {dateColumn ? (
            <Field id={`${id}-due`} label="Due date" hint={due ? undefined : "With a date, it shows whether it's on track."}>
              <DuePick id={`${id}-due`} aria-labelledby={`${id}-due-label ${id}-due`} value={due} onChange={setDue} className="w-full justify-start font-normal" />
            </Field>
          ) : null}
          {peopleColumn ? (
            <Field id={`${id}-owner`} label="Owner">
              <Select value={owner || NO_OWNER} onValueChange={(v) => setOwner(v === NO_OWNER ? "" : v)}>
                <SelectTrigger id={`${id}-owner`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_OWNER}>No owner</SelectItem>
                  {api.members.map((m) => <SelectItem key={m.userId} value={m.userId}>{displayName(m)}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          ) : null}
        </div>
      ) : null}
      aside={(state) => <Preview name={name} due={due} owner={ownerMember} state={state} />}
    />
  );
}

/** The card the goal will be, as the form is filled in. Hidden below 640px, where the form takes the whole width. */
function Preview({ name, due, owner, state }: { name: string; due: string; owner: Member | undefined; state: GoalFormState }) {
  const { reading, source } = state;
  const { figure, rest } = splitNumber(reading.text);
  return (
    <aside aria-label="Preview" className="flex min-w-0 flex-col gap-2 self-start max-sm:hidden sm:sticky sm:top-0">
      <p className="text-xs text-muted-foreground">Preview</p>
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-4">
        <p className="line-clamp-2 text-sm font-medium break-words">{name.trim() || "Your goal"}</p>
        <div className="flex min-w-0 flex-col gap-2">
          <p className="tabular-nums">
            <span className="text-2xl font-semibold">{figure}</span>
            {rest ? <span className="text-sm text-muted-foreground"> {rest}</span> : null}
          </p>
          <GoalBar label="Progress" ratio={reading.done ? 1 : reading.ratio} color={reading.done ? "green" : null} />
          {source ? <p className="text-xs break-words text-muted-foreground">{source}</p> : null}
        </div>
        {owner || due ? (
          <div className="flex min-w-0 items-center justify-between gap-2 border-t pt-3">
            {owner ? (
              <span className="flex min-w-0 items-center gap-1.5">
                <PersonAvatar member={owner} aria-hidden />
                <span className="truncate text-xs">{displayName(owner)}</span>
              </span>
            ) : <span />}
            {due ? <span className="shrink-0 text-xs text-muted-foreground tabular-nums">Due {formatDateValue({ date: due }, new Date(), false)}</span> : null}
          </div>
        ) : null}
      </div>
      {state.kind === null ? <p className="text-xs text-muted-foreground">Choose how it's measured to see its number here.</p> : null}
    </aside>
  );
}

/**
 * Opens the goal dialog for a goal or a target from its child (a button). Without a column yet (a target before the
 * board has a subitem Goal column), the first click makes one with `createColumn` and the dialog opens once it exists.
 * `openRequest` opens it from outside (a target just added), then `onOpened` clears the request.
 */
export function GoalDialogTrigger({ item, column, createColumn, openRequest = false, onOpened, children }: {
  item: Item; column: Column | undefined; createColumn?(): Promise<Column | null>;
  openRequest?: boolean; onOpened?(): void; children: ReactElement<{ onClick?(): void }>;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!openRequest || !column) return;
    setOpen(true);
    onOpened?.();
  }, [openRequest, column, onOpened]);
  const onClick = column ? () => setOpen(true) : () => void createColumn?.().then((made) => {
    if (made) setOpen(true);
  });
  return (
    <>
      {cloneElement(children, { onClick })}
      {column ? <GoalDialog open={open} onOpenChange={setOpen} goal={{ item, column }} /> : null}
    </>
  );
}

/** The pencil on a goal card or beside a target: opens the goal dialog. */
export function EditGoal({ item, column }: { item: Item; column: Column }) {
  const label = item.parentId ? "Edit target" : "Edit goal";
  return (
    <Tooltip>
      <GoalDialogTrigger item={item} column={column}>
        <TooltipTrigger asChild>
          <Button size="icon-xs" variant="ghost" aria-label={label} className="shrink-0 text-muted-foreground">
            <PencilIcon />
          </Button>
        </TooltipTrigger>
      </GoalDialogTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
