"use client";

import type { FormColumnShape, FormContent, NewQuestionType } from "@tuesday/core/form-text";
import { createContext, useContext } from "react";
import type { Form } from "@/lib/types";
import type { FormSaveState } from "./autosave";

export type FormTab = "edit" | "design" | "settings";

/** What the builder's pieces share. use-form-builder.ts makes it; FormView provides it. */
export interface FormBuilderApi {
  groups: { id: string; name: string }[];
  /** The board's columns as form-text shapes. */
  columns: FormColumnShape[];
  forms: Form[];
  /** The open form as last saved (live fields, hasUnpublishedChanges…). */
  form: Form;
  /** The draft being edited: newer than form.draft while a save is pending. */
  content: FormContent;
  /** Not the form's creator or an admin: nothing can change. */
  readOnly: boolean;
  save: FormSaveState;
  /** Why the last save failed, when retrying can't fix it (save is "failed"). */
  saveError: string | null;
  /** Problems from the last Publish, keyed like core's details.fields. */
  errors: Record<string, string>;
  /** The selected question's column id ("name" for the name question). */
  selected: string | null;
  select(columnId: string | null): void;
  /** True right after a new question is added: the panel focuses its label, then calls labelFocused. */
  focusLabel: boolean;
  labelFocused(): void;
  /** Applies an edit and autosaves it after a pause. */
  edit(next: FormContent): void;
  /** Saves now if an edit is waiting (title and intro on blur). */
  flush(): void;
  addNewQuestion(type: NewQuestionType, position: number): Promise<void>;
  /** Adds a label (Status, Priority) or an option (Dropdown) to the board column. */
  addChoice(columnId: string, name: string): Promise<void>;
  /** Renames a label or option on the board column (at once: choices aren't drafted). */
  renameChoice(columnId: string, choiceId: string, name: string): Promise<void>;
  /** Removes a label or option from the board column; items that had it are left without it. */
  removeChoice(columnId: string, choiceId: string): Promise<void>;
  /** Moves a label or option to another place in the board column, which is its place on the form too. */
  moveChoice(columnId: string, from: number, to: number): Promise<void>;
  /** Saves, then publishes; false when it didn't (errors then holds the problems). */
  publish(): Promise<boolean>;
  choose(formId: string): void;
  create(): Promise<void>;
  setEnabled(on: boolean): Promise<void>;
  regenerate(): Promise<void>;
  remove(): Promise<void>;
  /** Back to the board's table. */
  showBoard(): void;
}

export const FormBuilderContext = createContext<FormBuilderApi | null>(null);

export function useBuilder(): FormBuilderApi {
  const api = useContext(FormBuilderContext);
  if (!api) throw new Error("useBuilder needs FormBuilderContext");
  return api;
}
