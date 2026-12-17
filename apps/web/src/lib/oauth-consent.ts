const SCOPE_LABELS: Record<string, string> = {
  openid: "Confirm who you are",
  profile: "See your name and picture",
  email: "See your email address",
  offline_access: "Stay connected until you disconnect it",
};

/** Plain-language lines for the scopes an app asks for. */
export function describeScopes(scope: string | null | undefined): string[] {
  const scopes = [...new Set((scope ?? "").split(/\s+/).filter(Boolean))];
  return scopes.map((s) => SCOPE_LABELS[s] ?? `Use the "${s}" permission`);
}

/** The signed OAuth query, passed back unchanged: re-encoding it would break its signature. */
export function oauthQuery(search: string): string {
  return search.startsWith("?") ? search.slice(1) : search;
}

export type OAuthStepResult = { ok: true; url: string } | { ok: false; message: string };

/**
 * Posts one step of the OAuth flow to Better Auth (`/oauth2/consent` or `/oauth2/continue`) and returns where to
 * go next. A same-origin fetch POST carries the Origin header that Better Auth's CSRF check requires.
 */
export async function postOAuthStep(
  path: "/api/auth/oauth2/consent" | "/api/auth/oauth2/continue",
  body: Record<string, unknown>,
  fetchFn: typeof fetch = fetch,
): Promise<OAuthStepResult> {
  const res = await fetchFn(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as { url?: unknown; message?: unknown; error_description?: unknown } | null;
  if (res.ok && typeof data?.url === "string") return { ok: true, url: data.url };
  const message = typeof data?.message === "string" ? data.message : typeof data?.error_description === "string" ? data.error_description : null;
  return { ok: false, message: message ?? "Something went wrong. Try again." };
}
