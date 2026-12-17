"use client";

import { useSortable } from "@dnd-kit/react/sortable";
import { type FormQuestion, NAME_QUESTION, type PublicQuestion } from "@tuesday/core/form-text";
import { GripVerticalIcon, MoreHorizontalIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { AddQuestionMenu } from "./add-question-menu";
import { useBuilder } from "./builder-context";
import { moveQuestion, questionError, questionWarning, removeQuestion } from "./draft";
import { FormFields } from "./form-fields";
import { FORM_CARD } from "./form-shell";

interface ItemProps { question: FormQuestion; index: number; last: number; preview: PublicQuestion | null }

const plusLabel = (index: number, last: number) => (index === last ? "Add a question at the end" : `Add a question after question ${index + 1}`);

/** One question on the canvas, with its "+" below. The name question stays first; the others drag by their handle. */
export function QuestionItem(props: ItemProps) {
  return props.question.columnId === NAME_QUESTION ? <FixedItem {...props} /> : <SortableItem {...props} />;
}

function FixedItem(props: ItemProps) {
  return (
    <li>
      <Card {...props} />
      <AddQuestionMenu position={props.index + 1} label={plusLabel(props.index, props.last)} />
    </li>
  );
}

function SortableItem(props: ItemProps) {
  const b = useBuilder();
  // The name question isn't sortable, so sortable indexes start at the second question.
  const { ref, handleRef, isDragging } = useSortable({ id: props.question.columnId, index: props.index - 1, disabled: b.readOnly });
  return (
    <li ref={ref} className={cn(isDragging && "opacity-60")}>
      <Card {...props} handleRef={handleRef} />
      <AddQuestionMenu position={props.index + 1} label={plusLabel(props.index, props.last)} />
    </li>
  );
}

function Card({ question, index, last, preview, handleRef }: ItemProps & { handleRef?: (element: Element | null) => void }) {
  const b = useBuilder();
  const n = index + 1;
  const isName = question.columnId === NAME_QUESTION;
  const label = question.label.trim() || "Untitled question";
  const selected = b.selected === question.columnId;
  const error = questionError(b.errors, index);
  // Shown once: on the card, or in the settings panel while the question is selected.
  const warning = error || selected ? null : questionWarning(b.content, b.columns, index);
  const select = () => b.select(question.columnId);
  return (
    <div
      className={cn("rounded-xl p-4", FORM_CARD, selected && "ring-2 ring-[var(--form-accent)]", error && "border-destructive")}
      onClick={(e) => { e.stopPropagation(); select(); }}
    >
      <div className="flex items-start gap-2">
        {handleRef && !b.readOnly ? (
          <button ref={handleRef} type="button" aria-label={`Drag question ${n}`} className="mt-0.5 cursor-grab text-muted-foreground">
            <GripVerticalIcon className="size-4" />
          </button>
        ) : null}
        <button type="button" aria-pressed={selected} aria-label={`Edit question ${n}: ${label}`} className="min-w-0 flex-1 text-left" onClick={(e) => { e.stopPropagation(); select(); }}>
          <span className="block text-sm font-medium">
            {label}{question.required || isName ? <span aria-hidden className="text-destructive"> *</span> : null}
          </span>
          {question.help ? <span className="block text-xs text-muted-foreground">{question.help}</span> : null}
        </button>
        {!isName && !b.readOnly ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label={`Question ${n} actions`} onClick={(e) => e.stopPropagation()}><MoreHorizontalIcon /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem disabled={index <= 1} onSelect={() => b.edit(moveQuestion(b.content, index, -1))}>Move up</DropdownMenuItem>
              <DropdownMenuItem disabled={index === last} onSelect={() => b.edit(moveQuestion(b.content, index, 1))}>Move down</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { b.edit(removeQuestion(b.content, index)); if (selected) b.select(null); }}>Remove from form</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      {/* A sample of the input exactly as respondents see it; inert keeps it out of the tab order and the accessibility tree. */}
      <div inert className="mt-3">
        {question.hidden ? (
          <span className="inline-block rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">Hidden</span>
        ) : preview ? (
          <FormFields questions={[{ ...preview, label: "", help: null, required: false }]} idPrefix="sample" />
        ) : (
          <p className="text-xs text-muted-foreground">This column can't be on a form. Remove the question.</p>
        )}
      </div>
      {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
      {warning ? <p className="mt-2 text-xs font-medium">{warning}</p> : null}
    </div>
  );
}
