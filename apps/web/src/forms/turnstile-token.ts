/** The Turnstile token, waiting a few seconds for a check that is still running; "" when it never passes. */
export async function waitForToken(read: () => string, { tries = 25, everyMs = 200 } = {}): Promise<string> {
  for (let i = 0; i < tries; i++) {
    const token = read();
    if (token) return token;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return read();
}
