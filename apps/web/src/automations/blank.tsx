"use client";

import { Combobox } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import type { BlankOption } from "./options";

const BASE = "mx-0.5 max-w-80 rounded-sm border-0 border-b-2 bg-transparent px-1 py-0 align-baseline text-[length:inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50";
const look = (missing?: boolean, error?: string) =>
  cn(missing ? "border-primary text-primary" : "border-transparent font-medium", error && "border-destructive text-destructive");

/** A blank in the rule's sentence: a searchable picker, underlined in the accent colour until it is filled. */
export function Blank({ label, value, options, placeholder, missing, error, disabled, custom, searchPlaceholder, onChange }: {
  label: string; value: string; options: BlankOption[]; placeholder?: string; missing?: boolean; error?: string; disabled?: boolean;
  /** Typed entry, such as an email address: a valid query becomes the first row. */
  custom?: { label(query: string): string; valid(query: string): boolean }; searchPlaceholder?: string;
  onChange(value: string): void;
}) {
  return (
    <span className="inline-flex flex-col">
      <Combobox
        label={label} value={value} options={options} placeholder={placeholder ?? ""} invalid={!!error} disabled={disabled} custom={custom}
        searchPlaceholder={searchPlaceholder} onChange={onChange}
        triggerClassName={cn(BASE, "hover:bg-muted/60 data-[state=open]:bg-muted/60", look(missing, error))}
      />
      {error ? <span role="alert" className="text-xs leading-4 text-destructive">{error}</span> : null}
    </span>
  );
}

/** A typed blank: a name, a message, a URL, a date or a time. */
export function TextBlank({ label, value, placeholder, type = "text", wide, missing, error, onChange }: {
  label: string; value: string; placeholder?: string; type?: "text" | "url" | "date" | "time" | "number"; wide?: boolean;
  missing?: boolean; error?: string; onChange(value: string): void;
}) {
  return (
    <span className="inline-flex flex-col">
      <input
        aria-label={label} aria-invalid={error ? true : undefined} title={error} type={type} value={value} placeholder={placeholder}
        className={cn(BASE, "inline-block", wide ? "w-80" : "w-44", look(missing, error))} onChange={(e) => onChange(e.target.value)}
      />
      {error ? <span role="alert" className="text-xs leading-4 text-destructive">{error}</span> : null}
    </span>
  );
}
