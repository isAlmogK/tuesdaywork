"use client";

import { CHOICE_DISPLAYS, isChoiceType, NAME_QUESTION } from "@tuesday/core/form-text";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortableOperation, useSortable } from "@dnd-kit/react/sortable";
import { GripVerticalIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { COLUMN_META, isKnownColumnType } from "@/columns/meta";
import { labelStyle } from "@/columns/shared/label-colors";
import { type Label, readLabels } from "@/columns/shared/labels";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useBuilder } from "./builder-context";
import { columnIcon } from "./column-icons";
import {
  answersLabel, type QuestionPatch, questionError, questionWarning, removeQuestion, setChoiceVisible, setHidden, updateQuestion,
} from "./draft";

const DISPLAY_LABEL = { dropdown: "Dropdown", buttons: "Buttons" } as const;
const DEFAULT_PARAM = "source";

/** The right panel: the selected question's settings, or the form's summary. */
export function QuestionPanel() {
  const b = useBuilder();
  const index = b.content.questions.findIndex((q) => q.columnId === b.selected);
  if (index < 0) return <FormSummary />;
  return <QuestionSettings key={b.content.questions[index]!.columnId} index={index} />;
}

function FormSummary() {
  const b = useBuilder();
  const group = b.groups.find((g) => g.id === b.content.groupId)?.name ?? "The board's first group";
  return (
    <div className="space-y-4 text-sm">
      <p className="text-muted-foreground">Select a question to edit it</p>
      <dl className="space-y-2">
        <div><dt className="text-xs text-muted-foreground">Questions</dt><dd>{b.content.questions.length}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Answers so far</dt><dd>{answersLabel(b.form.submissions)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">New items go to</dt><dd>{group}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Who can answer</dt><dd>{b.content.access === "public" ? "Anyone with the link" : "Signed-in team members"}</dd></div>
      </dl>
    </div>
  );
}

function QuestionSettings({ index }: { index: number }) {
  const b = useBuilder();
  const q = b.content.questions[index]!;
  const isName = q.columnId === NAME_QUESTION;
  const column = b.columns.find((c) => c.id === q.columnId);
  const choices = column && isChoiceType(column.type) ? readLabels(column.settings, column.type === "dropdown" ? "options" : "labels") : null;
  const hidden = new Set(q.hiddenChoices ?? []);
  const isHidden = q.hidden === true;
  const [newChoice, setNewChoice] = useState("");
  const labelRef = useRef<HTMLInputElement>(null);
  const { focusLabel, labelFocused } = b;
  useEffect(() => {
    if (!focusLabel) return;
    labelRef.current?.focus();
    labelRef.current?.select();
    labelFocused();
  }, [focusLabel, labelFocused]);
  const set = (patch: QuestionPatch) => b.edit(updateQuestion(b.content, index, patch));
  const error = questionError(b.errors, index);
  const warning = questionWarning(b.content, b.columns, index);
  const Icon = columnIcon(column?.type ?? "name");
  return (
    <div className="space-y-6">
      <section aria-label="Question" className="space-y-3">
        <h3 className="text-sm font-semibold">Question</h3>
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Label</span>
          <Input ref={labelRef} value={q.label} maxLength={200} disabled={b.readOnly} aria-invalid={error ? true : undefined} onChange={(e) => set({ label: e.target.value })} onBlur={b.flush} />
        </label>
        {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
        <label className="block space-y-1 text-sm">
          <span className="font-medium">Help text</span>
          <Textarea rows={2} maxLength={500} value={q.help ?? ""} disabled={b.readOnly} onChange={(e) => set({ help: e.target.value })} onBlur={b.flush} />
        </label>
        <div className="flex items-center justify-between text-sm">
          <span>Required</span>
          <Switch aria-label="Required" checked={isName || q.required} disabled={isName || isHidden || b.readOnly} onCheckedChange={(on) => set({ required: on })} />
        </div>
        {column?.type === "text" ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Hidden</span>
              <Switch
                aria-label="Hidden" aria-describedby={`hidden-help-${q.columnId}`} checked={isHidden} disabled={b.readOnly}
                onCheckedChange={(on) => b.edit(setHidden(b.content, index, on ? (q.hiddenValue?.fromParam || DEFAULT_PARAM) : null))}
              />
            </div>
            <p id={`hidden-help-${q.columnId}`} className="text-xs text-muted-foreground">Not shown. Filled from the link, for example ?source=newsletter.</p>
            {isHidden ? (
              <>
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">URL parameter</span>
                  <Input
                    value={q.hiddenValue?.fromParam ?? ""} maxLength={30} spellCheck={false} autoCapitalize="none" disabled={b.readOnly}
                    onChange={(e) => b.edit(setHidden(b.content, index, e.target.value))} onBlur={b.flush}
                  />
                </label>
                <label className="block space-y-1 text-sm">
                  <span className="font-medium">If missing</span>
                  <Input
                    value={q.hiddenValue?.fallback ?? ""} maxLength={100} disabled={b.readOnly}
                    onChange={(e) => set({ hiddenValue: { fromParam: q.hiddenValue?.fromParam ?? "", ...(e.target.value ? { fallback: e.target.value } : {}) } })}
                    onBlur={b.flush}
                  />
                </label>
              </>
            ) : null}
          </div>
        ) : null}
        {choices ? (
          <>
            <fieldset className="space-y-1 text-sm">
              <legend className="font-medium">Show as</legend>
              <div className="flex gap-4">
                {CHOICE_DISPLAYS.map((d) => (
                  <label key={d} className="flex items-center gap-1.5">
                    <input type="radio" name={`display-${q.columnId}`} checked={(q.display ?? "dropdown") === d} disabled={b.readOnly} onChange={() => set({ display: d })} />
                    {DISPLAY_LABEL[d]}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset aria-describedby={`choices-help-${q.columnId}`} className="space-y-1.5 text-sm">
              <legend className="font-medium">Choices</legend>
              <p id={`choices-help-${q.columnId}`} className="text-xs text-muted-foreground">
                Checked choices show on the form. Renaming, removing or reordering a choice changes it on the board too.
              </p>
              <DragDropProvider
                onDragEnd={(event) => {
                  if (event.canceled || !isSortableOperation(event.operation) || !event.operation.source || !column) return;
                  const { initialIndex, index: to } = event.operation.source;
                  if (initialIndex !== to) void b.moveChoice(column.id, initialIndex, to);
                }}
              >
                <ul className="space-y-1">
                  {choices.map((c, i) => (
                    <ChoiceRow
                      key={c.id} choice={c} index={i} shown={!hidden.has(c.id)} disabled={b.readOnly}
                      onShow={(on) => b.edit(setChoiceVisible(b.content, index, c.id, on))}
                      onRename={(name) => void b.renameChoice(column!.id, c.id, name)}
                      onRemove={() => {
                        // A hidden choice that's gone needs no hiding: drop it from the draft too.
                        if (hidden.has(c.id)) b.edit(setChoiceVisible(b.content, index, c.id, true));
                        void b.removeChoice(column!.id, c.id);
                      }}
                    />
                  ))}
                </ul>
              </DragDropProvider>
              {warning ? <p className="text-xs font-medium">{warning}</p> : null}
            </fieldset>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const name = newChoice.trim();
                if (!name || !column) return;
                setNewChoice("");
                void b.addChoice(column.id, name);
              }}
            >
              <Input aria-label="New choice" placeholder="New choice" maxLength={60} value={newChoice} disabled={b.readOnly} onChange={(e) => setNewChoice(e.target.value)} />
              <Button type="submit" size="sm" variant="outline" disabled={b.readOnly || !newChoice.trim()}>Add choice</Button>
            </form>
          </>
        ) : null}
      </section>
      {column ? (
        <section aria-label="Column" className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-semibold">Column</h3>
          <dl className="space-y-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Board column</dt>
              <dd className="flex items-center gap-2"><Icon className="size-4 shrink-0 text-muted-foreground" /><span className="min-w-0 truncate">{column.title}</span></dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Type</dt>
              <dd>{isKnownColumnType(column.type) ? COLUMN_META[column.type].label : column.type}</dd>
            </div>
          </dl>
          <Button size="xs" variant="link" className="px-0" onClick={b.showBoard}>Show on the board</Button>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>Use this label as the column title</span>
            <Switch aria-label="Use this label as the column title" checked={q.syncTitle === true} disabled={b.readOnly} onCheckedChange={(on) => set({ syncTitle: on })} />
          </div>
          <Button size="sm" variant="outline" disabled={b.readOnly} onClick={() => { b.edit(removeQuestion(b.content, index)); b.select(null); }}>Remove from form</Button>
          <p className="text-xs text-muted-foreground">The column and its data stay on the board.</p>
        </section>
      ) : isName ? (
        <p className="border-t pt-4 text-xs text-muted-foreground">Answers become the item's name. This question is always first and always required.</p>
      ) : null}
    </div>
  );
}

/** A choice's name in its label colour, editable in place: Enter or leaving the field renames it, Escape puts it back. */
/**
 * One choice in the panel: drag it by its handle to reorder (keyboard: focus the handle, Space, arrows, Space), check it
 * to show it on the form, click its name to rename it, or remove it from the board column.
 */
function ChoiceRow({ choice, index, shown, disabled, onShow, onRename, onRemove }: {
  choice: Label; index: number; shown: boolean; disabled: boolean; onShow(on: boolean): void; onRename(name: string): void; onRemove(): void;
}) {
  const { ref, handleRef, isDragging } = useSortable({ id: choice.id, index, disabled });
  return (
    <li ref={ref} className={cn("flex items-center gap-2", isDragging && "opacity-60")}>
      <button
        ref={handleRef} type="button" aria-label={`Reorder ${choice.name}`} title="Drag to reorder" disabled={disabled}
        className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 pointer-coarse:size-11"
      >
        <GripVerticalIcon className="size-4" />
      </button>
      <input type="checkbox" aria-label={`Show ${choice.name} on the form`} checked={shown} disabled={disabled} onChange={(e) => onShow(e.target.checked)} />
      <ChoiceName choice={choice} disabled={disabled} onRename={onRename} />
      <Button type="button" size="icon-xs" variant="ghost" className="ml-auto shrink-0" aria-label={`Remove ${choice.name}`} title="Remove" disabled={disabled} onClick={onRemove}>
        <XIcon />
      </Button>
    </li>
  );
}

function ChoiceName({ choice, disabled, onRename }: { choice: Label; disabled: boolean; onRename(name: string): void }) {
  const [name, setName] = useState(choice.name);
  useEffect(() => setName(choice.name), [choice.name]);
  const commit = () => {
    const next = name.trim();
    if (!next) return setName(choice.name);
    if (next !== choice.name) onRename(next);
  };
  return (
    <input
      aria-label={`Rename choice ${choice.name}`} value={name} maxLength={60} disabled={disabled}
      className="field-sizing-content min-w-8 max-w-full cursor-text rounded px-1.5 outline-none hover:ring-1 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring/50"
      style={labelStyle(choice.color)} onChange={(e) => setName(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setName(choice.name);
          e.stopPropagation();
        }
      }}
    />
  );
}
