"use client";

import { useRef, useState, type CSSProperties } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// The list opens in a portal outside the form, so it doesn't inherit the form's accent variables (accent.ts): read
// them off the trigger when it opens and set them on the list.
const ACCENT_VARS = ["--form-accent", "--form-accent-on"] as const;

const TRIGGER =
  "h-9 px-3 pointer-coarse:h-11 focus-visible:border-[var(--form-accent,var(--ring))] focus-visible:ring-[color-mix(in_oklab,var(--form-accent,var(--ring))_35%,transparent)]";
// Written out in full: Tailwind only finds whole class names in the source.
const ITEM =
  "py-1.5 pl-2 pointer-coarse:min-h-11 focus:bg-[color-mix(in_oklab,var(--form-accent,var(--primary))_12%,transparent)] focus:text-foreground " +
  "data-[state=checked]:font-medium [&_svg]:text-[var(--form-accent,var(--primary))]";

/**
 * A single-choice question as the app's Select in the form's accent. Inside a form it renders a hidden native select
 * with the same name, so the submission's FormData reads it like any input ("" until something is picked).
 */
export function FormSelect({ id, name, options, invalid, describedBy, required }: {
  id: string; name: string; options: { value: string; label: string }[];
  invalid?: boolean; describedBy?: string; required?: boolean;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [vars, setVars] = useState<CSSProperties>({});
  function onOpenChange(open: boolean) {
    if (!open || !trigger.current) return;
    const style = getComputedStyle(trigger.current);
    setVars(Object.fromEntries(ACCENT_VARS.map((v) => [v, style.getPropertyValue(v)]).filter(([, value]) => value)));
  }
  return (
    <Select name={name} onOpenChange={onOpenChange}>
      <SelectTrigger
        ref={trigger}
        id={id}
        className={TRIGGER}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-required={required || undefined}
      >
        <SelectValue placeholder="Choose…" />
      </SelectTrigger>
      <SelectContent style={vars}>
        {options.map((o) => <SelectItem key={o.value} value={o.value} className={ITEM}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
