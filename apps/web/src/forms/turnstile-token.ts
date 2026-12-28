import { TURNSTILE_FIELD } from "@tuesday/core/form-text";

/** The Turnstile token, waiting a few seconds for a check that is still running; "" when it never passes. */
export async function waitForToken(read: () => string, { tries = 25, everyMs = 200 } = {}): Promise<string> {
  for (let i = 0; i < tries; i++) {
    const token = read();
    if (token) return token;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return read();
}

/** Waits for the check and puts its token in the submission. False when it never passes: send nothing, and say so. */
export async function addToken(data: FormData, read: () => string, wait?: { tries?: number; everyMs?: number }): Promise<boolean> {
  const token = await waitForToken(read, wait);
  if (token) data.set(TURNSTILE_FIELD, token);
  return token !== "";
}
