import { and, eq } from "drizzle-orm";
import { forms } from "../db/schema/forms.ts";
import { type FormContent, toFormContent } from "../form-text.ts";
import type { ActionContext } from "../runtime/types.ts";

type FormRow = typeof forms.$inferSelect;

/** The live columns as content, in the draft's canonical shape (sameContent compares the two). */
export function liveContent(row: FormRow): FormContent {
  return toFormContent({
    title: row.title, intro: row.intro, questions: row.questions, design: row.design, groupId: row.groupId, afterSubmit: row.afterSubmit, access: row.access,
  });
}

/** Content as the live column values: what forms.create and forms.publish write. */
export function liveFields(c: FormContent) {
  return { title: c.title, intro: c.intro, questions: c.questions, design: c.design, groupId: c.groupId, afterSubmit: c.afterSubmit, access: c.access };
}

/** Rewrites the drafts of a board's forms; change returns null to leave a draft alone. Live columns aren't touched. */
async function rewriteDrafts(ctx: ActionContext, boardId: string, change: (draft: FormContent) => FormContent | null): Promise<void> {
  const rows = await ctx.tx.select({ id: forms.id, draft: forms.draft }).from(forms).where(and(ctx.own(forms), eq(forms.boardId, boardId)));
  for (const row of rows) {
    const next = change(toFormContent(row.draft));
    if (next) await ctx.tx.update(forms).set({ draft: next }).where(and(ctx.own(forms), eq(forms.id, row.id)));
  }
}

/** columns.delete: the column's questions leave every draft at once. Live forms keep them ("Needs fixing") until the next publish. */
export function dropColumnFromDrafts(ctx: ActionContext, boardId: string, columnId: string): Promise<void> {
  return rewriteDrafts(ctx, boardId, (d) => (d.questions.some((q) => q.columnId === columnId)
    ? { ...d, questions: d.questions.filter((q) => q.columnId !== columnId) }
    : null));
}

/** A column was renamed: draft questions with syncTitle on take the new title as their label. */
export function syncLabelsFromColumn(ctx: ActionContext, boardId: string, columnId: string, title: string): Promise<void> {
  return rewriteDrafts(ctx, boardId, (d) => (d.questions.some((q) => q.columnId === columnId && q.syncTitle && q.label !== title)
    ? { ...d, questions: d.questions.map((q) => (q.columnId === columnId && q.syncTitle ? { ...q, label: title } : q)) }
    : null));
}
