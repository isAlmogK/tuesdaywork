"use client";

import type { PublicQuestion } from "@tuesday/core/form-text";
import { CheckIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { ACCENT_FOCUS, CheckMark, FileDrop, OPTION_ROW, RatingStars } from "./form-controls";
import { FormSelect } from "./form-select";
import { fieldName, type InputKind, inputFor } from "./render";

// Text inputs match the select's height (form-select.tsx), and are 44px tall on touch screens like the Submit button.
const INPUT = cn("h-9 pointer-coarse:h-11", ACCENT_FOCUS);
// A buttons question: each input is hidden inside its label, which shows as a toggle in the form's accent (accent.ts).
const CHOICE_BUTTON =
  "inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-1.5 text-sm transition-colors pointer-coarse:min-h-11 " +
  "has-[:checked]:border-[var(--form-accent,var(--primary))] has-[:checked]:bg-[var(--form-accent,var(--primary))] " +
  "has-[:checked]:text-[var(--form-accent-on,var(--primary-foreground))] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50";

const select = (c: Common) => ({
  id: c.id, name: c.name, invalid: c["aria-invalid"], describedBy: c["aria-describedby"], required: c["aria-required"],
});

interface Common {
  id: string; name: string;
  "aria-invalid"?: true; "aria-describedby"?: string; "aria-required"?: true;
}

/** The questions as inputs: the public page, the builder's previews and (inert) the canvas samples. idPrefix keeps ids unique when two render at once. */
export function FormFields({ questions, errors = {}, idPrefix = "q" }: {
  questions: PublicQuestion[]; errors?: Record<string, string>; idPrefix?: string;
}) {
  return (
    <div className="space-y-5">
      {questions.map((q) => <Field key={q.columnId} q={q} error={errors[q.columnId]} idPrefix={idPrefix} />)}
    </div>
  );
}

function Required({ on }: { on: boolean }) {
  return on ? <span aria-hidden className="text-destructive"> *</span> : null;
}

function Field({ q, error, idPrefix }: { q: PublicQuestion; error?: string; idPrefix: string }) {
  const id = `${idPrefix}-${q.columnId}`;
  const kind = inputFor(q);
  const describedBy = [q.help ? `${id}-help` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  const common: Common = {
    id, name: fieldName(q.columnId),
    ...(error ? { "aria-invalid": true as const } : {}), ...(describedBy ? { "aria-describedby": describedBy } : {}), ...(q.required ? { "aria-required": true as const } : {}),
  };
  const grouped = kind === "choices" || kind === "buttons" || kind === "toggles";
  const legendId = `${id}-label`;
  return (
    <div className="space-y-1.5">
      {grouped ? (
        <fieldset aria-describedby={describedBy} className="space-y-1.5">
          <legend className="text-sm font-medium">{q.label}<Required on={q.required} /></legend>
          {kind === "choices" ? (
            q.options.map((o) => (
              <label key={o.id} className={OPTION_ROW}>
                <CheckMark name={fieldName(q.columnId)} value={o.id} />
                {o.name}
              </label>
            ))
          ) : (
            <div className="flex flex-wrap gap-2">
              {q.options.map((o) => (
                <label key={o.id} className={CHOICE_BUTTON}>
                  <input type={kind === "buttons" ? "radio" : "checkbox"} name={fieldName(q.columnId)} value={o.id} className="peer sr-only" />
                  {kind === "toggles" ? <CheckIcon aria-hidden className="-ml-0.5 hidden size-3.5 peer-checked:block" /> : null}
                  {o.name}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      ) : kind === "checkbox" ? (
        <label className={cn(OPTION_ROW, "font-medium")}>
          <CheckMark {...common} />
          {q.label}<Required on={q.required} />
        </label>
      ) : kind === "rating" ? (
        <>
          <p id={legendId} className="text-sm font-medium">{q.label}<Required on={q.required} /></p>
          <RatingStars name={common.name} max={q.max ?? 5} labelledBy={legendId} describedBy={describedBy} invalid={!!error} />
        </>
      ) : (
        <>
          <label htmlFor={id} className="block text-sm font-medium">{q.label}<Required on={q.required} /></label>
          <Control kind={kind} q={q} common={common} />
        </>
      )}
      {q.help ? <p id={`${id}-help`} className="text-xs text-muted-foreground">{q.help}</p> : null}
      {error ? <p id={`${id}-error`} role="alert" className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}

function Control({ kind, q, common }: { kind: InputKind; q: PublicQuestion; common: Common }) {
  switch (kind) {
    case "textarea":
      return <Textarea rows={4} {...common} className={ACCENT_FOCUS} />;
    case "email":
      return <Input type="email" autoComplete="email" {...common} className={INPUT} />;
    case "tel":
      return <Input type="tel" autoComplete="tel" {...common} className={INPUT} />;
    case "url":
      return <Input type="url" placeholder="https://" {...common} className={INPUT} />;
    case "number":
      return (
        <div className="relative">
          <Input type="text" inputMode="decimal" {...common} className={cn(INPUT, q.unit && "pr-14")} />
          {q.unit ? <span aria-hidden className="pointer-events-none absolute inset-y-0 right-3 flex max-w-12 items-center truncate text-sm text-muted-foreground">{q.unit}</span> : null}
        </div>
      );
    case "date":
      // The browser's date picker, as on the board's date cells; dark mode needs its own colour scheme for the icon.
      return <Input type="date" {...common} className={cn(INPUT, "w-48 dark:[color-scheme:dark]")} />;
    case "select":
      return (
        <FormSelect {...select(common)} options={q.options.map((o) => ({ value: o.id, label: o.name }))} />
      );
    case "tags":
      return <Input placeholder="Separate tags with commas" {...common} className={INPUT} />;
    case "files":
      return <FileDrop {...select(common)} />;
    default:
      return <Input type="text" {...common} className={INPUT} />;
  }
}
