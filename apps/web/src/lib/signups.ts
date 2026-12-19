import { type NewTeam, type PublicForm } from "@tuesday/core";
import { loadPublicForm, submitPublicForm } from "./core";

// New sign-ups on the owner's board. Server only: it holds the
// form's token (TUESDAY_SIGNUP_FORM), which must never reach the browser or a log.

/** The name question's id, the same on every form. */
const NAME = "name";
/** The longest a hidden question takes (core's MAX_HIDDEN_LENGTH). */
const MAX_HIDDEN = 100;

/** The form's answers, keyed by column id. A question the form lacks, and an empty value, is left out. */
function signupAnswers(form: PublicForm, team: NewTeam): Record<string, string> {
  const out: Record<string, string> = { [NAME]: team.teamName.trim().slice(0, 200) };
  const email = form.questions.find((q) => q.type === "email");
  if (email) out[email.columnId] = team.user.email;
  for (const [param, value] of [["person", team.user.name], ["team", team.accountId]] as const) {
    const field = form.hidden.find((h) => h.param === param);
    const text = value.trim().slice(0, MAX_HIDDEN);
    if (field && text) out[field.columnId] = text;
  }
  return out;
}

/** Logs why, never who: no team, person, address or token. */
const failed = (reason: string) => console.error(`[tuesday] filing a new sign-up failed (${reason})`);

/** Adds an item for a new team through the sign-up form. Optional: without the form it does nothing. Never throws. */
export async function fileSignup(team: NewTeam): Promise<void> {
  const token = process.env.TUESDAY_SIGNUP_FORM?.trim();
  if (!token) return;
  try {
    const loaded = await loadPublicForm(token, null);
    if (loaded.status !== "ok") return failed(`the form is ${loaded.status}`);
    const result = await submitPublicForm(token, signupAnswers(loaded.form, team), [], {
      ip: null, honeypot: "", started: "", turnstileToken: null, session: null, trusted: { userId: team.user.id },
    });
    if (!result.ok) failed(result.reason);
  } catch (err) {
    failed(err instanceof Error ? err.name : "error");
  }
}
