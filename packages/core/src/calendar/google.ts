import { GoogleCalendarGone, GoogleRefused, GoogleRejected, type GoogleApi, type GoogleCalendarInfo, type GoogleEvent, type GoogleTokens } from "./types.ts";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://www.googleapis.com/calendar/v3";
export const READ_SCOPES = ["openid", "email", "https://www.googleapis.com/auth/calendar.calendarlist.readonly", "https://www.googleapis.com/auth/calendar.events.readonly"];
export const WRITE_SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar.app.created"];

export function authUrl(o: { clientId: string; redirectUri: string; scopes: string[]; state: string; codeChallenge: string; loginHint?: string }): string {
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  const p = { client_id: o.clientId, redirect_uri: o.redirectUri, response_type: "code", scope: o.scopes.join(" "), access_type: "offline",
    prompt: "consent", include_granted_scopes: "true", state: o.state, code_challenge: o.codeChallenge, code_challenge_method: "S256",
    ...(o.loginHint ? { login_hint: o.loginHint } : {}) };
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  return u.toString();
}

const emailFrom = (idToken?: string): string | null => {
  if (!idToken) return null;
  try { return (JSON.parse(Buffer.from(idToken.split(".")[1]!, "base64url").toString()) as { email?: string }).email ?? null; } catch { return null; }
};

/** Google's error reason (`error.errors[0].reason`, else `error.status`), or null. Only Google's own words: no request data. */
async function errorReason(res: Response): Promise<string | null> {
  const json = (await res.json().catch(() => null)) as { error?: { status?: unknown; errors?: { reason?: unknown }[] } } | null;
  const reason = json?.error?.errors?.[0]?.reason ?? json?.error?.status;
  return typeof reason === "string" && /^[A-Za-z_]{1,64}$/.test(reason) ? reason : null;
}

export function createGoogleApi(o: { clientId: string; clientSecret: string; fetch?: typeof fetch }): GoogleApi {
  const f = o.fetch ?? fetch;
  async function token(form: Record<string, string>) {
    const res = await f(TOKEN_URL, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: o.clientId, client_secret: o.clientSecret, ...form }) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.status === 400 && json.error === "invalid_grant") throw new GoogleRefused();
    if (!res.ok) throw new Error(`Google token request failed (${res.status})`);
    return json as { access_token: string; expires_in: number; refresh_token?: string; scope?: string; id_token?: string };
  }
  /** `event`: a write to one event, where a 400 means Google rejects that event (GoogleRejected). */
  async function api(accessToken: string, path: string, init: RequestInit = {}, ok: number[] = [], event = false) {
    const res = await f(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json", ...init.headers } });
    if (res.status === 401) throw new GoogleRefused();
    // Google answers 403 both for rate limits (retry later) and for missing access (reconnect).
    if (res.status === 403) {
      const reason = await errorReason(res);
      if (reason === "rateLimitExceeded" || reason === "userRateLimitExceeded") throw new Error(`Google Calendar rate limit (403 ${reason})`);
      throw new GoogleRefused(`Google refused the calendar request (403${reason ? ` ${reason}` : ""})`, reason);
    }
    if (res.status === 400 && event) throw new GoogleRejected();
    if (!res.ok && !ok.includes(res.status)) throw new Error(`Google Calendar request failed (${res.status})`);
    return res;
  }
  const cal = (id: string) => `/calendars/${encodeURIComponent(id)}`;
  return {
    async exchangeCode({ code, codeVerifier, redirectUri }): Promise<GoogleTokens> {
      const t = await token({ code, code_verifier: codeVerifier, redirect_uri: redirectUri, grant_type: "authorization_code" });
      return { accessToken: t.access_token, refreshToken: t.refresh_token ?? null, expiresAt: new Date(Date.now() + t.expires_in * 1000),
        scopes: (t.scope ?? "").split(" ").filter(Boolean), email: emailFrom(t.id_token) };
    },
    async refresh(refreshToken) {
      const t = await token({ refresh_token: refreshToken, grant_type: "refresh_token" });
      return { accessToken: t.access_token, expiresAt: new Date(Date.now() + t.expires_in * 1000) };
    },
    async revoke(tok) {
      await f(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tok)}`, { method: "POST" }).catch(() => undefined);
    },
    async listCalendars(at): Promise<GoogleCalendarInfo[]> {
      const json = (await (await api(at, "/users/me/calendarList?minAccessRole=reader")).json()) as { items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole: string }[] };
      return (json.items ?? []).map((c) => ({ id: c.id, name: c.summaryOverride ?? c.summary ?? c.id, primary: !!c.primary, canWrite: c.accessRole === "owner" || c.accessRole === "writer" }));
    },
    async listEvents(at, calendarId, timeMin, timeMax): Promise<GoogleEvent[]> {
      const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
      const json = (await (await api(at, `${cal(calendarId)}/events?${q}`)).json()) as { items?: { id: string; status?: string; summary?: string; htmlLink?: string;
        start?: { date?: string; dateTime?: string }; end?: { date?: string; dateTime?: string }; attendees?: { self?: boolean; responseStatus?: string }[];
        extendedProperties?: { private?: Record<string, string> } }[] };
      return (json.items ?? []).map((e) => ({
        id: e.id, cancelled: e.status === "cancelled", declined: !!e.attendees?.some((a) => a.self && a.responseStatus === "declined"),
        fromTuesday: !!e.extendedProperties?.private?.tuesdaySyncId,
        title: e.summary ?? "(No title)", link: e.htmlLink ?? "", allDay: !!e.start?.date,
        start: e.start?.date ?? e.start?.dateTime ?? "", end: e.end?.date ?? e.end?.dateTime ?? "",
      }));
    },
    async putEvent(at, calendarId, eventId, body) {
      const res = await api(at, `${cal(calendarId)}/events/${eventId}`, { method: "PUT", body: JSON.stringify(body) }, [404], true);
      if (res.status !== 404) return;
      // No such event: insert it. A 404 here is the calendar itself (deleted, or no longer shared with the person).
      const insert = await api(at, `${cal(calendarId)}/events`, { method: "POST", body: JSON.stringify({ ...body, id: eventId }) }, [404], true);
      if (insert.status === 404) throw new GoogleCalendarGone();
    },
    async deleteEvent(at, calendarId, eventId) {
      await api(at, `${cal(calendarId)}/events/${eventId}`, { method: "DELETE" }, [404, 410], true);
    },
    async createCalendar(at, name, timeZone) {
      return ((await (await api(at, "/calendars", { method: "POST", body: JSON.stringify({ summary: name, timeZone }) })).json()) as { id: string }).id;
    },
  };
}
