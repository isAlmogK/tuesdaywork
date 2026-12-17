import type { Step } from "./script";

/** The form tab's story (form-demo.tsx): someone fills in the Request work form, submits it, and it becomes a row. */
export const FORM_LABEL =
  "A Request work form: Jordan Lee fills in name, email and request, submits it, and New landing page appears as a new row on the Requests board.";
export const FORM_FIELDS = [
  { label: "Your name", value: "Jordan Lee" },
  { label: "Email", value: "jordan@northwind.example" },
  { label: "Request", value: "New landing page" },
] as const;
export interface FormDemoState { filled: number; submitted: boolean; added: boolean }
export const FORM_INITIAL: FormDemoState = { filled: 0, submitted: false, added: false };
export const FORM_STEPS: Step<FormDemoState>[] = [
  ...FORM_FIELDS.map((_, i) => ({ at: 500 + i * 700, apply: (s: FormDemoState) => ({ ...s, filled: i + 1 }) })),
  { at: 2800, apply: (s) => ({ ...s, submitted: true }) },
  { at: 3400, apply: (s) => ({ ...s, added: true }) },
];
