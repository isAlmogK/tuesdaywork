"use client";

import { DragDropProvider } from "@dnd-kit/react";
import { isSortableOperation } from "@dnd-kit/react/sortable";
import { solidLabelStyle } from "@/columns/shared/label-colors";
import { accentVars } from "./accent";
import { useBuilder } from "./builder-context";
import { moveQuestionTo, previewQuestions } from "./draft";
import { NotOnForm } from "./not-on-form";
import { FORM_CARD } from "./form-shell";
import { QuestionItem } from "./question-card";

const FIELD = "w-full rounded-md bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** The Edit tab's canvas: the form as respondents will see it, about 640px wide. Title and intro edit in place. */
export function FormCanvas() {
  const b = useBuilder();
  const { content } = b;
  const shown = new Map(previewQuestions(content, b.columns).map((q) => [q.columnId, q]));
  const last = content.questions.length - 1;
  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-8" style={accentVars(content.design.accent)}>
      <div className={`overflow-hidden rounded-xl ${FORM_CARD}`} onClick={(e) => e.stopPropagation()}>
        {content.design.band ? <div aria-hidden className="h-2" style={solidLabelStyle(content.design.accent)} /> : null}
        <div className="space-y-2 p-6">
          <input
            aria-label="Form title" value={content.title} placeholder="Untitled form" maxLength={200} disabled={b.readOnly}
            className={`${FIELD} text-xl font-semibold`} onChange={(e) => b.edit({ ...content, title: e.target.value })} onBlur={b.flush}
          />
          {b.errors.title ? <p role="alert" className="text-xs text-destructive">{b.errors.title}</p> : null}
          <textarea
            aria-label="Form intro" value={content.intro} placeholder="Add an intro (optional). Markdown works." rows={2} maxLength={10_000} disabled={b.readOnly}
            className={`${FIELD} resize-none text-sm text-muted-foreground`} onChange={(e) => b.edit({ ...content, intro: e.target.value })} onBlur={b.flush}
          />
        </div>
      </div>
      <DragDropProvider
        onDragEnd={(event) => {
          if (event.canceled || !isSortableOperation(event.operation) || !event.operation.source) return;
          const { initialIndex, index } = event.operation.source;
          // Sortable indexes skip the name question (see question-card.tsx).
          if (initialIndex !== index) b.edit(moveQuestionTo(b.content, initialIndex + 1, index + 1));
        }}
      >
        <ol aria-label="Questions" className="mt-3">
          {content.questions.map((q, i) => (
            <QuestionItem key={q.columnId} question={q} index={i} last={last} preview={shown.get(q.columnId) ?? null} />
          ))}
        </ol>
      </DragDropProvider>
      <NotOnForm />
    </div>
  );
}
