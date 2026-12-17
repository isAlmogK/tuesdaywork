import { HONEYPOT_FIELD } from "@tuesday/core/form-text";

/** The honeypot's label. Like its name, it means nothing to autofill. */
export const HONEYPOT_LABEL = "Leave this empty";

/**
 * The honeypot input. A filled one drops the submission while it looks sent, so it opts out of browser autofill and of
 * 1Password, LastPass, Bitwarden and Dashlane, each of which ignores autocomplete="off" on its own.
 */
export const HONEYPOT_INPUT = {
  name: HONEYPOT_FIELD, type: "text", tabIndex: -1, autoComplete: "off", defaultValue: "",
  "data-1p-ignore": true, "data-lpignore": "true", "data-bwignore": true, "data-form-type": "other",
} as const;

/** People never see or fill this field; bots that fill every input do. Used by public forms. */
export function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
      <label>{HONEYPOT_LABEL} <input {...HONEYPOT_INPUT} /></label>
    </div>
  );
}
