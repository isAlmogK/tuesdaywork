import type { GoogleApi, GoogleCalendarInfo, GoogleEvent, GoogleEventBody, GoogleRuntime } from "../src/calendar/types.ts";
import { GoogleCalendarGone, GoogleRefused, GoogleRejected } from "../src/calendar/types.ts";
import { TEST_SECRET } from "./secret.ts";

/** An in-memory Google: calendars, events per calendar, and switches to make calls fail. */
export const fakeGoogle = {
  calendars: [] as GoogleCalendarInfo[],
  events: new Map<string, GoogleEvent[]>(),          // calendarId -> events listEvents returns
  written: new Map<string, GoogleEventBody>(),       // `${calendarId}/${eventId}` -> last body
  deleted: [] as string[],
  revoked: [] as string[],
  refuse: false,                                     // every call throws GoogleRefused
  refuseReason: null as string | null,               // the 403 reason GoogleRefused carries
  fail: false,                                       // every call throws a plain (retryable) Error
  reject: new Set<string>(),                         // event ids putEvent answers with GoogleRejected (a 400)
  gone: new Set<string>(),                           // calendar ids putEvent answers with GoogleCalendarGone (deleted calendar)
  scopes: ["openid", "email"] as string[],           // what exchangeCode grants; add WRITE_SCOPES to allow board syncs
  reset() {
    this.calendars = [{ id: "primary@x", name: "Dana", primary: true, canWrite: true }, { id: "team@x", name: "Team", primary: false, canWrite: false }];
    this.events = new Map(); this.written = new Map(); this.deleted = []; this.revoked = []; this.refuse = false; this.fail = false; this.refuseReason = null;
    this.reject = new Set(); this.gone = new Set();
    this.scopes = ["openid", "email"];
  },
};
fakeGoogle.reset();

const guard = () => {
  if (fakeGoogle.refuse) throw new GoogleRefused(undefined, fakeGoogle.refuseReason);
  if (fakeGoogle.fail) throw new Error("Google is down");
};

const api: GoogleApi = {
  async exchangeCode() { guard(); return { accessToken: "at", refreshToken: "rt", expiresAt: new Date(Date.now() + 3_600_000), scopes: [...fakeGoogle.scopes], email: "dana@example.com" }; },
  async refresh() { guard(); return { accessToken: "at2", expiresAt: new Date(Date.now() + 3_600_000) }; },
  async revoke(token) { fakeGoogle.revoked.push(token); },
  async listCalendars() { guard(); return fakeGoogle.calendars; },
  async listEvents(_t, calendarId) { guard(); return fakeGoogle.events.get(calendarId) ?? []; },
  async putEvent(_t, calendarId, eventId, body) {
    guard();
    if (fakeGoogle.gone.has(calendarId)) throw new GoogleCalendarGone();
    if (fakeGoogle.reject.has(eventId)) throw new GoogleRejected();
    fakeGoogle.written.set(`${calendarId}/${eventId}`, body);
  },
  async deleteEvent(_t, calendarId, eventId) { guard(); fakeGoogle.written.delete(`${calendarId}/${eventId}`); fakeGoogle.deleted.push(`${calendarId}/${eventId}`); },
  async createCalendar(_t, name) { guard(); const id = `new-${name}@x`; fakeGoogle.calendars.push({ id, name, primary: false, canWrite: true }); return id; },
};

export const testGoogle: GoogleRuntime = { clientId: "test-client", secret: TEST_SECRET, api };
