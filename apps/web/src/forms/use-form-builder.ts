"use client";

import type { FormContent, NewQuestionType } from "@tuesday/core/form-text";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { fieldErrorsOf } from "@/automations/draft";
import { useBoardApi } from "@/board/board-context";
import { setBoardUrl } from "@/board/url-actions";
import { addLabel, type Label, moveLabelTo, nextLabelColor, removeLabel, updateLabel } from "@/columns/shared/labels";
import type { Result } from "@/lib/result";
import type { Form } from "@/lib/types";
import { uiCall } from "@/server/ui-call";
import { FormSaver, type FormSaveState, warnOnLeave } from "./autosave";
import type { FormBuilderApi } from "./builder-context";
import { choiceKey, editChoices } from "./choices";
import { columnShapes, insertQuestion, pickForm, syncedTitles } from "./draft";

export interface FormBuilderState { forms: Form[] | null; create(): Promise<void>; api: FormBuilderApi | null }

const sameOrder = (a: FormContent, b: FormContent) => a.questions.map((q) => q.columnId).join() === b.questions.map((q) => q.columnId).join();

/**
 * The Form tab's state: the board's forms, the open form's draft, and its autosave (FormSaver in autosave.ts: per form,
 * one save in flight that sends the latest draft, another if the draft moved on; server errors and network failures
 * retry with back-off, other failures stop and show their message; leaving a form or the view sends what isn't saved).
 * The draft takes the last write: when the window regains focus with nothing unsaved, the builder reloads it.
 */
export function useFormBuilder(formIdInUrl: string | null): FormBuilderState {
  const board = useBoardApi();
  const boardId = board.board.id;
  const [forms, setForms] = useState<Form[] | null>(null);
  const [content, setContent] = useState<FormContent | null>(null);
  const [save, setSaveState] = useState<FormSaveState>("saved");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [focusLabel, setFocusLabel] = useState(false);

  // Refs, so callbacks always see the latest values.
  const contentFor = useRef<string | null>(null); // the form the content belongs to
  const contentRef = useRef<FormContent | null>(null);
  const stateRef = useRef<FormSaveState>("saved");
  const boardRef = useRef(board);
  boardRef.current = board;

  const replaceForm = useCallback((form: Form) => setForms((list) => list?.map((f) => (f.id === form.id ? form : f)) ?? list), []);
  const saverRef = useRef<FormSaver<FormContent, Result<Form>> | null>(null);
  saverRef.current ??= new FormSaver<FormContent, Result<Form>>({
    send: (formId, sent) => uiCall("forms.update", { formId, ...sent }),
    onState: (state, error) => {
      stateRef.current = state;
      setSaveState(state);
      setSaveError(error);
    },
    onSaved: (_formId, sent, res) => {
      if (!res.ok) return;
      replaceForm(res.data);
      const { board: current, adoptColumn } = boardRef.current;
      for (const { columnId, title } of syncedTitles(sent, columnShapes(current.columns))) {
        const column = current.columns.find((c) => c.id === columnId);
        if (column) adoptColumn({ ...column, title });
      }
    },
    onFailure: (message, retrying) =>
      toast.error(message, { description: retrying ? "Your changes are kept here. Saving will retry." : "Your changes are kept here." }),
  });
  const saver = saverRef.current;

  const reload = useCallback(async (): Promise<Form[] | null> => {
    const res = await uiCall("forms.list", { boardId });
    if (!res.ok) {
      toast.error(res.message);
      return null;
    }
    setForms(res.data.forms);
    return res.data.forms;
  }, [boardId]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const form = useMemo(() => (forms ? pickForm(forms, formIdInUrl) : null), [forms, formIdInUrl]);
  const readOnly = form ? !form.canEdit : true;

  const flush = useCallback(() => saver.flush(), [saver]);
  const flushAndWait = useCallback(() => saver.flushAndWait(), [saver]);

  // Open the picked form. Unsaved edits of the form being left get one last save, after its save in flight.
  useEffect(() => {
    if (!form || contentFor.current === form.id) return;
    const shown = saver.open(form.id, form.draft);
    contentFor.current = form.id;
    contentRef.current = shown;
    setContent(shown);
    setErrors({});
    setSelected(null);
  }, [form, saver]);

  const edit = useCallback((next: FormContent) => {
    if (readOnly || !contentRef.current) return;
    if (!sameOrder(contentRef.current, next)) setErrors({}); // publish problems point at question indexes
    contentRef.current = next;
    setContent(next);
    saver.edit(next);
  }, [readOnly, saver]);

  // Warn before leaving with unsaved changes; when the view unmounts, save what is pending.
  useEffect(() => {
    saver.attach(); // Strict Mode runs this effect twice
    const warn = (e: BeforeUnloadEvent) => {
      if (warnOnLeave(stateRef.current)) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      saver.detach();
    };
  }, [saver]);

  // Another tab or person may have changed the draft: reload it on focus when nothing here is unsaved.
  useEffect(() => {
    const onFocus = () => {
      if (stateRef.current !== "saved" || saver.busy()) return;
      void reload().then((list) => {
        const fresh = list?.find((f) => f.id === contentFor.current);
        if (!fresh || stateRef.current !== "saved" || saver.busy()) return;
        saver.replace(fresh.draft);
        contentRef.current = fresh.draft;
        setContent(fresh.draft);
      });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload, saver]);

  const create = useCallback(async () => {
    const res = await uiCall("forms.create", { boardId });
    if (!res.ok) return void toast.error(res.message);
    setForms((list) => [...(list ?? []), res.data]);
    setBoardUrl({ view: "form", form: res.data.id }, "push");
  }, [boardId]);

  const publish = useCallback(async () => {
    const formId = contentFor.current;
    if (!formId) return false;
    await flushAndWait();
    if (stateRef.current !== "saved") {
      toast.error("Your latest changes aren't saved yet. Try again in a moment.");
      return false;
    }
    const res = await uiCall("forms.publish", { formId });
    if (!res.ok) {
      const fields = fieldErrorsOf(res.details);
      setErrors(fields);
      if (Object.keys(fields).length === 0) toast.error(res.message);
      return false;
    }
    setErrors({});
    replaceForm(res.data);
    return true;
  }, [flushAndWait, replaceForm]);

  const addNewQuestion = useCallback(async (type: NewQuestionType, position: number) => {
    const formId = contentFor.current;
    if (!formId || readOnly) return;
    const res = await uiCall("forms.addQuestion", { formId, type, position });
    if (!res.ok) return void toast.error(res.message);
    if (formId !== contentFor.current) return;
    const { form: saved, column } = res.data;
    boardRef.current.adoptColumn(column);
    replaceForm(saved);
    // Core added the question to the saved draft; add it to the one here too, which may have moved on meanwhile.
    const question = saved.draft.questions.find((q) => q.columnId === column.id);
    if (question && contentRef.current) edit(insertQuestion(contentRef.current, question, position));
    setSelected(column.id);
    setFocusLabel(true);
  }, [readOnly, replaceForm, edit]);

  /** Saves an edit to a choice question's labels or options on the board column, with the column's other settings. */
  const editColumnChoices = useCallback(async (columnId: string, edit: (choices: Label[]) => Label[]) => {
    const { board: current, updateColumn } = boardRef.current;
    const column = current.columns.find((c) => c.id === columnId);
    if (!column) return;
    const settings = editChoices(column, edit);
    if (settings[choiceKey(column.type)] === column.settings[choiceKey(column.type)]) return;
    await updateColumn(columnId, { settings });
  }, []);

  const addChoice = useCallback((columnId: string, name: string) =>
    editColumnChoices(columnId, (choices) => addLabel(choices, name, nextLabelColor(choices))), [editColumnChoices]);

  const renameChoice = useCallback((columnId: string, choiceId: string, name: string) =>
    editColumnChoices(columnId, (choices) => (choices.find((c) => c.id === choiceId)?.name === name ? choices : updateLabel(choices, choiceId, { name }))),
  [editColumnChoices]);

  const removeChoice = useCallback((columnId: string, choiceId: string) =>
    editColumnChoices(columnId, (choices) => removeLabel(choices, choiceId)), [editColumnChoices]);

  const moveChoice = useCallback((columnId: string, from: number, to: number) =>
    editColumnChoices(columnId, (choices) => moveLabelTo(choices, from, to)), [editColumnChoices]);

  const setEnabled = useCallback(async (on: boolean) => {
    const formId = contentFor.current;
    if (!formId) return;
    const res = await uiCall("forms.update", { formId, enabled: on });
    if (!res.ok) return void toast.error(res.message);
    replaceForm(res.data);
  }, [replaceForm]);

  const regenerate = useCallback(async () => {
    const formId = contentFor.current;
    if (!formId) return;
    const res = await uiCall("forms.regenerateToken", { formId });
    if (!res.ok) return void toast.error(res.message);
    replaceForm(res.data);
    toast.success("New link made. The old one no longer works.");
  }, [replaceForm]);

  const remove = useCallback(async () => {
    const formId = contentFor.current;
    if (!formId) return;
    const res = await uiCall("forms.delete", { formId });
    if (!res.ok) return void toast.error(res.message);
    saver.forget(formId);
    contentFor.current = null;
    contentRef.current = null;
    setForms((list) => list?.filter((f) => f.id !== formId) ?? list);
    // Back to the board's Table view; the view tabs then show Form only if another form is left.
    setBoardUrl({ view: null, form: null });
    toast.success("Form deleted");
  }, [saver]);

  const labelFocused = useCallback(() => setFocusLabel(false), []);
  const choose = useCallback((formId: string) => setBoardUrl({ form: formId }, "push"), []);
  const showBoard = useCallback(() => setBoardUrl({ view: null, form: null }, "push"), []);
  const columns = useMemo(() => columnShapes(board.board.columns), [board.board.columns]);

  const api: FormBuilderApi | null = form && content && contentFor.current === form.id
    ? {
        groups: board.board.groups, columns, forms: forms ?? [], form, content, readOnly, save, saveError, errors, selected, select: setSelected,
        focusLabel, labelFocused, edit, flush, addNewQuestion, addChoice, renameChoice, removeChoice, moveChoice, publish, choose, create, setEnabled, regenerate, remove, showBoard,
      }
    : null;
  return { forms, create, api };
}
