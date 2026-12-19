import { cimd } from "@better-auth/cimd";
import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import { mcp } from "@better-auth/mcp";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { captcha, jwt, magicLink, organization } from "better-auth/plugins";
import { INVITE_ONLY_MESSAGE, SIGNUP_INVITE_ONLY, signupAllowed, userExists, type SignupGate } from "../access/access.ts";
import type { Db } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import { isWorking, loadAccess } from "../plans/access.ts";
import { planMessage } from "../plans/lock.ts";
import type { PlansMode } from "../plans/plans.ts";
import { memberLimitRefusal, startTrial, trialInviteRefusal } from "../plans/store.ts";
import { withAccount } from "../runtime/tenant.ts";
import { firstTeam, syncGrantTeams } from "./grant-teams.ts";

/** A team that was just created, and who made it. */
export interface NewTeam { accountId: string; teamName: string; user: { id: string; name: string; email: string } }

export interface AuthOptions {
  sendMagicLink(email: string, url: string): Promise<void>;
  /** Called when an admin invites someone. Build the accept link from invitationId. */
  sendInvitation?(input: { email: string; invitationId: string; teamName: string; inviterName: string }): Promise<void>;
  baseURL?: string;
  /**
   * Turns off Better Auth's rate limiter. Only for the end-to-end run (TUESDAY_E2E=1): the specs sign in a fresh
   * user each, from one IP, faster than the magic-link limit (5 per 60 s). Leave unset everywhere else.
   */
  disableRateLimit?: boolean;
  /**
   * Who may create an account. Default open (anyone). Invite: owner emails, a pending invitation, or the access list
   * (packages/core/src/access). Existing users are never checked.
   */
  signup?: SignupGate;
  /** TUESDAY_PLANS (plansFromEnv). cloud: a new team starts its 14-day trial (src/plans). Default off. */
  plans?: PlansMode;
  /**
   * Tuesday Cloud: told about each new team, once its trial has started, so the owner can see who signs up. Joining a
   * team by invitation doesn't count. A failure is logged and never fails creating the team.
   */
  onTeamCreated?(team: NewTeam): void | Promise<void>;
  /**
   * Cloudflare Turnstile's secret key: asking for a sign-in link then needs a passed check (x-captcha-response), so a
   * bot can't make Tuesday email strangers. Unset (self-hosting, local): no check. Server calls (auth.api) skip it.
   */
  turnstileSecret?: string;
}

/** Better Auth's error code when a team's trial or plan has ended (an invitation is refused). */
export const PLAN_REQUIRED = "PLAN_REQUIRED";
/** Better Auth's error code when the team's plan has no room for one more member (an invitation or accepting one is refused). */
export const PLAN_LIMIT = "PLAN_LIMIT";

/** Access-token claim holding the account (organization) that was active when the user consented. */
export const ACCOUNT_CLAIM = "tuesday_account_id";

/** Pages the web app serves during the OAuth flow (Task 16). */
export const OAUTH_PAGES = { login: "/sign-in", consent: "/oauth/consent", chooseAccount: "/oauth/account" } as const;

/** The MCP endpoint is the OAuth protected resource; access tokens are audience-bound to it. */
export const mcpResourceUrl = (baseURL: string) => new URL("/mcp", baseURL).toString();

const activeAccount = (session: Record<string, unknown>) =>
  typeof session.activeOrganizationId === "string" && session.activeOrganizationId ? session.activeOrganizationId : undefined;

export function createAuth(db: Db, opts: AuthOptions) {
  const baseURL = opts.baseURL ?? process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  const google =
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
      : undefined;
  const gate: SignupGate = opts.signup ?? { mode: "open", ownerEmails: [] };
  const mayCreate = async (email: string) => gate.mode === "open" || (await signupAllowed(db, email, gate.ownerEmails));
  const refuse = () => new APIError("FORBIDDEN", { message: INVITE_ONLY_MESSAGE, code: SIGNUP_INVITE_ONLY });
  /** Tuesday Cloud: a team whose trial or plan has ended takes no new members (src/plans). Leaving and switching stay open. */
  const mustBeWorking = async (accountId: string) => {
    const access = await withAccount(db, accountId, (tx) => loadAccess(tx, accountId, new Date()));
    if (!isWorking(access)) throw new APIError("PAYMENT_REQUIRED", { message: planMessage(access, baseURL), code: PLAN_REQUIRED });
  };
  /** Tuesday Cloud: the plan's member limit. Only adding one more is refused; a resend never reaches this hook. */
  const mustHaveRoom = async (accountId: string, inviting: boolean) => {
    const message = await memberLimitRefusal(db, { accountId, inviting, appUrl: baseURL });
    if (message) throw new APIError("FORBIDDEN", { message, code: PLAN_LIMIT });
  };
  /** Tuesday Cloud: a trial needs no card, so the invitations it can send to strangers in a day are limited. */
  const mustBeUnderTrialInvites = async (accountId: string) => {
    const message = await trialInviteRefusal(db, { accountId });
    if (message) throw new APIError("FORBIDDEN", { message, code: PLAN_LIMIT });
  };
  return betterAuth({
    baseURL,
    database: drizzleAdapter(db, { provider: "pg", schema }),
    // Better Auth turns this on in production only. Counted in the database: on serverless hosting each instance has its
    // own memory, so counts kept there would never add up.
    rateLimit: opts.disableRateLimit ? { enabled: false } : {
      storage: "database",
      customRules: {
        // Read on page loads and changes nothing: not worth a database write each time.
        "/get-session": false,
        // Each one emails someone, a resend included (which the invitation hooks below don't see).
        "/organization/invite-member": { window: 60, max: 30 },
      },
    },
    socialProviders: google,
    // The real gate: runs before any user row is written, whichever way they signed in (magic link, Google, later ones).
    databaseHooks: {
      user: {
        create: {
          before: async (newUser) => {
            if (!(await mayCreate(newUser.email))) throw refuse();
          },
        },
      },
    },
    hooks: {
      // Approve writes Better Auth's consent for the home team; copy it to the user's other teams.
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== "/oauth2/consent" || ctx.body?.accept !== true || isAPIError(ctx.context.returned)) return;
        const clientId = new URLSearchParams(String(ctx.body?.oauth_query ?? "")).get("client_id");
        const session = await getSessionFromCtx(ctx);
        if (!clientId || !session) return;
        const home = activeAccount(session.session) ?? (await firstTeam(db, session.user.id));
        if (home) await syncGrantTeams(db, { clientId, userId: session.user.id, home });
      }),
    },
    // The jwt plugin only signs OAuth access tokens here; its session-JWT endpoint is not needed.
    disabledPaths: ["/token"],
    plugins: [
      // Typed as no plugin: it adds no types, and a maybe-there plugin would lose the other plugins' session fields.
      ...((opts.turnstileSecret
        ? [captcha({ provider: "cloudflare-turnstile", secretKey: opts.turnstileSecret, endpoints: ["/sign-in/magic-link"] })]
        : []) as []),
      organization({
        // Deleting a team goes through deleteTeam (src/plans), which also removes its stored files, tokens and grants.
        disableOrganizationDeletion: true,
        // Better Auth stops a team at 100 members and 100 pending invitations by default, and lists at most
        // membershipLimit members. Tuesday's limits are the plan's (src/plans), checked in the hooks below.
        membershipLimit: 100_000,
        invitationLimit: 1_000,
        // Tuesday Cloud: the plan row is written here, through the owner connection, never in organization.metadata.
        ...(opts.plans === "cloud"
          ? {
            organizationHooks: {
              afterCreateOrganization: async ({ organization, user }) => {
                await startTrial(db, { accountId: organization.id, userId: user.id });
                try {
                  await opts.onTeamCreated?.({ accountId: organization.id, teamName: organization.name, user: { id: user.id, name: user.name, email: user.email } });
                } catch (err) {
                  // The error's name alone: its message could hold the person's address.
                  console.error(`[tuesday] onTeamCreated failed (${err instanceof Error ? err.name : "error"})`);
                }
              },
              beforeCreateInvitation: async ({ organization }) => {
                await mustBeWorking(organization.id);
                await mustHaveRoom(organization.id, true);
                await mustBeUnderTrialInvites(organization.id);
              },
              beforeAcceptInvitation: async ({ organization }) => {
                await mustBeWorking(organization.id);
                await mustHaveRoom(organization.id, false);
              },
            },
          }
          : {}),
        sendInvitationEmail: async (data) => {
          await opts.sendInvitation?.({
            email: data.email,
            invitationId: data.id,
            teamName: data.organization.name,
            inviterName: data.inviter.user.name || data.inviter.user.email,
          });
        },
      }),
      magicLink({
        sendMagicLink: async ({ email, url }) => {
          // The early answer: a stranger hears "invite-only" now, instead of getting a link the create hook would refuse.
          if (gate.mode === "invite" && !(await userExists(db, email)) && !(await mayCreate(email))) throw refuse();
          await opts.sendMagicLink(email, url);
        },
      }),
      jwt({ disableSettingJwtHeader: true }),
      mcp({
        resource: mcpResourceUrl(baseURL),
        loginPage: OAUTH_PAGES.login,
        consentPage: OAUTH_PAGES.consent,
        // Claude.ai and ChatGPT register themselves (RFC 7591) before the user signs in.
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        // Local clients (Claude Code, MCP Inspector) register http://localhost callbacks without application_type;
        // "infer" treats those as native. The library's default ("web") would refuse them.
        clientRegistrationDefaultApplicationType: "infer",
        // A grant reaches every team the user is in. The active
        // team is the home team (tried first); without one, the oldest. Only someone with no team sees the picker.
        postLogin: {
          page: OAUTH_PAGES.chooseAccount,
          shouldRedirect: async ({ session, user }) => !activeAccount(session) && !(await firstTeam(db, user.id)),
          consentReferenceId: async ({ session, user }) => {
            const accountId = activeAccount(session) ?? (await firstTeam(db, user.id));
            if (!accountId) throw new Error("Create a Tuesday team before connecting an app");
            return accountId;
          },
        },
        customAccessTokenClaims: ({ referenceId }) => (referenceId ? { [ACCOUNT_CLAIM]: referenceId } : {}),
      }),
      // Client ID Metadata Documents: MCP 2026-07-28 clients identify themselves by an HTTPS URL.
      cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
