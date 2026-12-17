import { FORM_CLOSED } from "@tuesday/core/form-text";
import { FormShell } from "@/forms/form-shell";

// Unknown links and closed forms: one friendly page, with a 404.
export default function FormNotFound() {
  return (
    <FormShell>
      <h1 className="text-xl font-semibold">{FORM_CLOSED}</h1>
      <p className="text-sm text-muted-foreground">The link may be old, or the form was closed. Ask whoever sent it for a new one.</p>
    </FormShell>
  );
}
