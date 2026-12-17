"use client";

import { FORM_ACCENTS, type FormDesign } from "@tuesday/core/form-text";
import { CheckIcon } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { useBuilder } from "./builder-context";
import { previewForm } from "./draft";
import { FORM_PAGE, FormCard } from "./form-shell";
import { PublicFormView } from "./public-form";

const title = (color: string) => color.charAt(0).toUpperCase() + color.slice(1);

/** The accent colour and the header band, with a live preview of the form (no selection). */
export function DesignTab() {
  const b = useBuilder();
  const { design } = b.content;
  const setDesign = (patch: Partial<FormDesign>) => b.edit({ ...b.content, design: { ...design, ...patch } });
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <aside aria-label="Design" className="shrink-0 space-y-6 border-b p-4 lg:w-80 lg:border-r lg:border-b-0">
        <fieldset>
          <legend className="text-sm font-medium">Accent colour</legend>
          <div className="mt-2 grid w-fit grid-cols-6 gap-2">
            {FORM_ACCENTS.map((color) => (
              <label
                key={color}
                className="flex size-8 cursor-pointer items-center justify-center rounded-full has-[:checked]:ring-2 has-[:checked]:ring-foreground has-[:checked]:ring-offset-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4"
                style={{ backgroundColor: `var(--label-${color}-solid)` }}
              >
                <input type="radio" name="form-accent" aria-label={title(color)} className="sr-only" checked={design.accent === color} disabled={b.readOnly} onChange={() => setDesign({ accent: color })} />
                {design.accent === color ? <CheckIcon aria-hidden className="size-4" style={{ color: `var(--label-${color}-on)` }} /> : null}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex items-center justify-between text-sm">
          <span>Header band</span>
          <Switch aria-label="Header band" checked={design.band} disabled={b.readOnly} onCheckedChange={(on) => setDesign({ band: on })} />
        </div>
        <p className="text-xs text-muted-foreground">The accent colours the band, the Submit button and focused inputs.</p>
      </aside>
      <div className={`flex min-w-0 flex-1 items-start justify-center overflow-y-auto px-4 py-8 ${FORM_PAGE}`}>
        <FormCard>
          <PublicFormView form={previewForm(b.content, b.columns)} started="" turnstileSiteKey={null} preview={b.content.afterSubmit} idPrefix="design" />
        </FormCard>
      </div>
    </div>
  );
}
