/** Google sign-in tokens for one person, decrypted. */
export interface GoogleTokens { accessToken: string; refreshToken: string | null; expiresAt: Date; scopes: string[]; email: string | null }
export interface GoogleCalendarInfo { id: string; name: string; primary: boolean; canWrite: boolean }
/**
 * One event as Google returns it, reduced to what Tuesday reads. start/end: "YYYY-MM-DD" (all day) or an ISO date-time.
 * fromTuesday: a board sync wrote it (it carries the tuesdaySyncId private property).
 */
export interface GoogleEvent {
  id: string; cancelled: boolean; declined: boolean; fromTuesday: boolean; title: string; link: string; allDay: boolean; start: string; end: string;
}
export interface GoogleEventBody {
  summary: string;
  description: string;
  start: { date: string } | { dateTime: string; timeZone: string };
  end: { date: string } | { dateTime: string; timeZone: string };
  status: "confirmed";
  extendedProperties: { private: Record<string, string> };
}
/** The calls Tuesday makes. google.ts is the real one; tests pass a fake. */
export interface GoogleApi {
  exchangeCode(input: { code: string; codeVerifier: string; redirectUri: string }): Promise<GoogleTokens>;
  refresh(refreshToken: string): Promise<{ accessToken: string; expiresAt: Date }>;
  revoke(token: string): Promise<void>;
  listCalendars(accessToken: string): Promise<GoogleCalendarInfo[]>;
  listEvents(accessToken: string, calendarId: string, timeMin: string, timeMax: string): Promise<GoogleEvent[]>;
  /** Update the event with this id, or insert it when Google has none (404). Throws GoogleCalendarGone when the insert 404s too. */
  putEvent(accessToken: string, calendarId: string, eventId: string, body: GoogleEventBody): Promise<void>;
  /** Delete; an event that is already gone (404 or 410) is not an error. */
  deleteEvent(accessToken: string, calendarId: string, eventId: string): Promise<void>;
  createCalendar(accessToken: string, name: string, timeZone: string): Promise<string>;
}
/**
 * Google refused the token (401, a 403 that isn't a rate limit, or invalid_grant on refresh): the person has to
 * reconnect. Not retried.
 */
export class GoogleRefused extends Error {
  /** Google's reason for a 403 (for example "insufficientPermissions" or "requiredAccessLevel"), else null. */
  readonly reason: string | null;
  constructor(message = "Google refused the calendar connection", reason: string | null = null) {
    super(message); this.name = "GoogleRefused"; this.reason = reason;
  }
}
/** Google answered 400 to an event call: this one event can't be written as it is. Retrying won't help. */
export class GoogleRejected extends Error {
  constructor(message = "Google rejected the event (400)") { super(message); this.name = "GoogleRejected"; }
}
/** Inserting an event answered 404: the sync's calendar was deleted or the person can no longer reach it. Not retried. */
export class GoogleCalendarGone extends Error {
  constructor(message = "The Google calendar is gone or no longer writable") { super(message); this.name = "GoogleCalendarGone"; }
}
/** Set by the app when GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TUESDAY_SECRET_KEY are all set. */
export interface GoogleRuntime { clientId: string; secret: string; api: GoogleApi }
