import { attachDatabasePool } from "@vercel/functions";
import { after } from "next/server";
import {
  admitFormUpload, anthropicProvider, BROWSER_UPLOAD_PURPOSES, createAuth, createDb, createEventBus, createGoogleApi, deleteTeam, deleteUser, describeUnsubscribe, nominatimGeocoder,
  openFile as openStoredFile, planMessage, plansFromEnv, publicForm, requestInvoice, roleFromMemberRole, runAction, runHourly, runJobs, signFormStart, signUnsubscribe, signUpload, signupFromEnv, storageFromEnv, submitForm,
  turnstileVerifier, unsubscribeWithToken, verifyUpload,
} from "@tuesday/core";
import type {
  ActionInput, ActionName, ActionOutput, Actor, AiRuntime, Auth, Db, EmailKind, EventBus, FileStorage, FormUpload, GoogleRuntime, LookupRuntime, MailboxRuntime, PublicFormResult, RunJobsResult,
  NewTeam, PlansMode, RunOptions, SignupGate, SubmitMeta, SubmitResult, UnsubscribeResult, UploadClaims, Via,
} from "@tuesday/core";
import { resolveAppUrl } from "./app-url";
import { readState, signState, type CalendarState } from "@/server/calendar-oauth";
import { gmail } from "./gmail";
import { sendInvitationEmail, sendMagicLinkEmail, smtpMailer } from "./mailer";
import { TEST_AI_SECRET, testAi } from "./test-ai";
import { TEST_MAIL_SECRET, testGmail } from "./test-gmail";
import { testLookupFetch } from "./test-lookup";
import { e2eEnabled } from "./test-mailbox";

interface Singletons { db: Db; bus: EventBus; auth: Auth }

// Next dev re-evaluates modules on every edit, and each route is bundled separately. Cache one pool,
// one event bus and one auth instance per server process on globalThis.
const cache = globalThis as typeof globalThis & { __tuesdayCore?: Singletons };

const turnstileSecret = process.env.TURNSTILE_SECRET_KEY || undefined;
/** Cloudflare Turnstile runs on public forms and sign-in links only when both keys are set. */
export const turnstileSiteKey: string | null = process.env.TURNSTILE_SITE_KEY && turnstileSecret ? process.env.TURNSTILE_SITE_KEY : null;

/** TUESDAY_SIGNUP and TUESDAY_OWNER_EMAILS. Production sets invite; self-hosting defaults to open. */
export const signupGate: SignupGate = signupFromEnv(process.env);

/**
 * TUESDAY_PLANS: off (unset, self-hosting) or cloud (Tuesday Cloud: trials, the lock, notices and deletion). Any other
 * value throws here, at start-up. Passed to auth, every action, the job runner, public forms and the hourly job.
 */
export const plans: PlansMode = plansFromEnv(process.env);

/** Files a new team on the owner's board once the response is sent, so signing up never waits for it. Outside a request: nothing. */
function trackSignup(team: NewTeam): void {
  try {
    after(async () => (await import("./signups")).fileSignup(team));
  } catch {
    // after() throws outside a request (scripts and tests).
  }
}

function createSingletons(): Singletons {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env at the repo root.");
  const db = createDb(url, { max: 5, onPool: process.env.VERCEL ? attachDatabasePool : undefined });
  const auth = createAuth(db, {
    sendMagicLink: sendMagicLinkEmail,
    sendInvitation: sendInvitationEmail,
    baseURL: resolveAppUrl(),
    // The e2e specs sign in many fresh users from one IP; production keeps the limiter.
    disableRateLimit: e2eEnabled(),
    signup: signupGate,
    plans,
    onTeamCreated: trackSignup,
    turnstileSecret: turnstileSiteKey ? turnstileSecret : undefined,
  });
  return { db, bus: createEventBus(), auth };
}

const singletons = (cache.__tuesdayCore ??= createSingletons());

/** Owner connection. Only core actions (through `call`) and Better Auth use it. */
export const db: Db = singletons.db;
/** One event bus per server process. */
export const bus: EventBus = singletons.bus;
export const auth: Auth = singletons.auth;

export interface Caller { actor: Actor; accountId: string }

/** Session cookie → active organization → member role. Null when signed out or when no team is active. */
export async function getCaller(headers: Headers, via: Via = "ui"): Promise<Caller | null> {
  const session = await auth.api.getSession({ headers });
  const accountId = session?.session.activeOrganizationId;
  if (!session || !accountId) return null;
  const member = await auth.api.getActiveMember({ headers }).catch(() => null);
  if (!member || member.organizationId !== accountId) return null;
  return { accountId, actor: { userId: session.user.id, role: roleFromMemberRole(member.role), via } };
}

/**
 * AI is off unless TUESDAY_SECRET_KEY is set; each team then adds its own Anthropic key in Settings → AI keys. End-to-end runs
 * use a stand-in reader with a fixed key instead: a team that saves any key there gets replies labelled by their words,
 * and nothing reaches Anthropic.
 */
const ai: AiRuntime = e2eEnabled()
  ? { secret: TEST_AI_SECRET, provider: testAi }
  : { secret: process.env.TUESDAY_SECRET_KEY || undefined, provider: anthropicProvider };

/** Uploads: STORAGE_DRIVER=s3 (R2 in production) or local disk under TUESDAY_FILES_DIR. Stateless, so not cached. */
export const storage: FileStorage = storageFromEnv(process.env);

/** Links in automation emails ("Open in Tuesday") point here. */
const appUrl = resolveAppUrl();

/**
 * Google Calendar is off unless the Google OAuth client (the same one as Google sign-in) and TUESDAY_SECRET_KEY, which
 * encrypts the stored tokens, are all set.
 */
export const googleRuntime: GoogleRuntime | undefined =
  process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.TUESDAY_SECRET_KEY
    ? {
        clientId: process.env.GOOGLE_CLIENT_ID,
        secret: process.env.TUESDAY_SECRET_KEY,
        api: createGoogleApi({ clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET }),
      }
    : undefined;

/** Google sends the person back here after the consent screen. Register it on the OAuth client. */
export const calendarRedirectUri = `${appUrl.replace(/\/+$/, "")}/api/calendar/callback`;

// Public forms (/f/<token>), uploads, the Calendar OAuth state and unsubscribe links are signed with the auth secret.
const formSecret = process.env.BETTER_AUTH_SECRET ?? "";

// Actions (call), the kick after a change (kickJobs) and the worker (runAllJobs) all share these, Google included.
// One geocoder for the server: its queue keeps every caller to Nominatim's one request a second.
const geocoder = nominatimGeocoder({ baseUrl: process.env.TUESDAY_GEOCODER_URL });
/**
 * Email on items (connected mailboxes) is off unless TUESDAY_SECRET_KEY is set: it encrypts the stored app passwords.
 * End-to-end runs use an in-memory mailbox and a fixed key instead, so nothing reaches Google.
 */
const mailSecret = e2eEnabled() ? TEST_MAIL_SECRET : process.env.TUESDAY_SECRET_KEY || undefined;
const mailboxes: MailboxRuntime | undefined = mailSecret ? { secret: mailSecret, api: e2eEnabled() ? testGmail : gmail } : undefined;
/** Sender lookups (Instantly, custom URLs) are off with email: the same key encrypts their stored keys. */
const lookups: LookupRuntime | undefined = mailSecret
  ? { secret: mailSecret, fetch: e2eEnabled() ? testLookupFetch : (url, init) => fetch(url, init) }
  : undefined;
// appUrl gives the lock's message its /plan address; plans makes runAction, the runner and submitForm ask teamAccess.
const deps = { db, bus, ai, storage, mail: smtpMailer(), appUrl, google: googleRuntime, unsubscribeSecret: formSecret, geocoder, mailboxes, lookups, plans };

/**
 * One kick after a change runs at most 20 of the team's queued jobs or 10 seconds, and nothing else: due schedules,
 * date rules and history cleanup run only from the worker and the cron route, which also pick up the rest.
 */
export const AFTER_CHANGE = { limit: 20, deadlineMs: 10_000, maintenance: false } as const;

/** Runs the team's queued automation jobs once the response is sent. Returns false (a no-op) outside a request. */
export function kickJobs(accountId: string): boolean {
  try {
    after(async () => {
      try {
        await runJobs(deps, { accountId, ...AFTER_CHANGE });
      } catch (err) {
        console.error("[tuesday] running automation jobs after a change failed", err);
      }
    });
    return true;
  } catch {
    return false;
  }
}

/** Every team's due jobs: GET /api/cron/jobs and the self-host worker. */
export function runAllJobs(opts: { limit: number; deadlineMs: number }): Promise<RunJobsResult> {
  return runJobs(deps, opts);
}

/** The hourly job (GET /api/cron/hourly and the self-host worker): plan notices and deletions (cloud), old file bytes (always). */
export function runHourlyWork(opts: { deadlineMs: number }) {
  return runHourly(deps, { now: new Date(), deadlineMs: opts.deadlineMs });
}

/**
 * An invoice request from the caller's team, emailed to TUESDAY_CONTACT_EMAIL. Not an action, so a locked team can use
 * it; core reads the caller's role again. Throws TuesdayError (invalid, forbidden, rate_limited, unavailable).
 */
export function requestInvoiceFor(caller: Caller, input: unknown): Promise<{ requestedAt: string }> {
  return requestInvoice({ db, mail: deps.mail, appUrl, to: process.env.TUESDAY_CONTACT_EMAIL?.trim() || undefined },
    { accountId: caller.accountId, userId: caller.actor.userId }, input);
}

/**
 * Why the caller's team can't change anything now (uploads ask this before storing bytes), or null when it can: always
 * with plans off; with plans on, a team on a full or grace plan. The same sentence core's plan_required carries.
 */
export async function planRefusalFor(caller: Caller): Promise<string | null> {
  if (plans !== "cloud") return null;
  const p = await call(caller, "plan.get", {});
  if (p.state === "full" || p.state === "grace") return null;
  const date = (iso: string | null) => (iso ? new Date(iso) : null);
  return planMessage({ state: p.state, endsAt: date(p.endsAt), lockedAt: date(p.lockedAt), deleteAt: date(p.deleteAt) }, appUrl);
}

/**
 * Deletes a team for good: its stored files, every row, then the team. It checks nothing: the Server Function in
 * server/plan.ts checks the session, that the person is an owner, and the typed name first.
 */
export function deleteTeamForGood(accountId: string): Promise<{ files: number }> {
  return deleteTeam({ db, storage }, accountId);
}

/**
 * Deletes a person's account. Throws conflict while they are some team's only owner. It checks nothing: the Server
 * Function in server/plan.ts checks the session and the typed email first.
 */
export function deleteAccountForGood(userId: string): Promise<void> {
  return deleteUser({ db, storage }, userId);
}

export async function call<N extends ActionName>(caller: Caller, name: N, input: ActionInput<N>, opts?: RunOptions): Promise<ActionOutput<N>> {
  let queued = 0;
  const result = await runAction(deps, { name, input, accountId: caller.accountId, actor: caller.actor }, {
    ...opts,
    onJobsQueued: (count) => {
      queued += count;
      opts?.onJobsQueued?.(count);
    },
  });
  // Only a change that queued automation jobs kicks: they run right after the response, without delaying it.
  if (queued > 0) kickJobs(caller.accountId);
  return result as ActionOutput<N>;
}

/** A file and where its current bytes are, after files.get's checks. The key is for this server only. */
export const openFile = (caller: Caller, fileId: string) => openStoredFile(deps, { accountId: caller.accountId, actor: caller.actor }, fileId);

/** Upload tokens for the start → PUT → finish flow, signed with the auth secret. */
export const signUploadToken = (claims: UploadClaims) => signUpload(formSecret, claims);
export const verifyUploadToken = (token: string) => verifyUpload(formSecret, token);
/** A support screenshot's token (signed for one person; refused everywhere else). The caller checks the userId. */
export const verifySupportUploadToken = (token: string) => verifyUpload(formSecret, token, Date.now(), ["support"]);
/** The local-disk PUT: every browser upload, support screenshots included. */
export const verifyLocalUploadToken = (token: string) => verifyUpload(formSecret, token, Date.now(), [...BROWSER_UPLOAD_PURPOSES, "support"]);

/** The signed-in person's id, with or without an active team (support screenshots need no team). Null when signed out. */
export async function sessionUserId(headers: Headers): Promise<string | null> {
  const session = await auth.api.getSession({ headers }).catch(() => null);
  return session?.user.id ?? null;
}

/** The Google Calendar OAuth state, signed with the auth secret. */
export const signCalendarState = (state: CalendarState) => signState(state, formSecret);
export const readCalendarState = (token: string) => readState(token, formSecret);

const turnstile = turnstileSiteKey && turnstileSecret ? turnstileVerifier(turnstileSecret) : undefined;

/** The form for the public page; a team-only form needs the caller's active team to be the form's. */
export function loadPublicForm(token: string, caller: Caller | null): Promise<PublicFormResult> {
  return publicForm(db, token, caller ? { accountId: caller.accountId } : null, { plans });
}

/** A public form upload start: "limited" past the per-IP and per-form upload limits. */
export const admitPublicFormUpload = (token: string, ip: string | null) => admitFormUpload({ db, formSecret, plans }, token, ip);

/** The signed page-load time for the fill-time check. */
export function formStartToken(token: string): string {
  return signFormStart(formSecret, token, new Date());
}

/** A public submission. Automation jobs it queued (form rules) run right after the response, like any change. */
export async function submitPublicForm(token: string, answers: Record<string, unknown>, uploads: FormUpload[], meta: SubmitMeta): Promise<SubmitResult> {
  const teams = new Set<string>();
  const result = await submitForm({ ...deps, formSecret, turnstile }, token, answers, uploads, meta, { onJobsQueued: (accountId) => teams.add(accountId) });
  for (const accountId of teams) kickJobs(accountId);
  return result;
}

/** What an unsubscribe link would turn off (the page's first view). Writes nothing. */
export function describeUnsubscribeLink(token: string): Promise<UnsubscribeResult> {
  return describeUnsubscribe(deps, formSecret, token);
}

/** Turns off the notification emails an unsubscribe link names (the page's button and the one-click POST). */
export function unsubscribeLink(token: string): Promise<UnsubscribeResult> {
  return unsubscribeWithToken(deps, formSecret, token);
}

/** The unsubscribe page's path for a person and kinds. Used only by the e2e test route. */
export function unsubscribeLinkFor(accountId: string, userId: string, kinds: EmailKind[]): string {
  return `/unsubscribe?t=${encodeURIComponent(signUnsubscribe(formSecret, { accountId, userId, kinds }))}`;
}
