import type { SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { z } from "zod";
import type { AiRuntime } from "../ai/client.ts";
import type { GoogleRuntime } from "../calendar/types.ts";
import type { Tx } from "../db/client.ts";
import type { Geocoder } from "../geo/geocoder.ts";
import type { LookupRuntime } from "../lookup/types.ts";
import type { Mailer } from "../mail/mail.ts";
import type { MailboxRuntime } from "../mailbox/types.ts";
import type { PlansMode } from "../plans/plans.ts";
import type { FileStorage } from "../storage/storage.ts";

export type Role = "admin" | "member";
export type Via = "ui" | "api" | "mcp" | "cli" | "ai_chat" | "automation" | "form" | "email";

export interface Actor {
  userId: string;
  role: Role;
  via: Via;
  /** Set when an automation acts (via "automation"): the rule, shown in the activity log. */
  automationId?: string;
  /** How many automations led to this change: absent or 0 for people, the job's depth for automations. */
  depth?: number;
  /** Set when a public form submission acts (via "form"): the form, carried on item.created so form rules can match. */
  formId?: string;
}

export interface TuesdayEvent { type: string; accountId: string; actor: Actor; payload: Record<string, unknown> }

export interface ProgressUpdate { progress: number; total?: number; message?: string }

export interface ActivityEntry {
  action: string;
  targetType: string;
  targetId: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

export interface ActionContext {
  accountId: string;
  actor: Actor;
  tx: Tx;
  own(table: { accountId: AnyPgColumn }): SQL;
  emit(type: string, payload: Record<string, unknown>): void;
  /** Writes an activity entry and returns its id (automations use it as the idempotency key of a change). */
  log(entry: ActivityEntry): Promise<string>;
  /** Set by the app; absent in contexts without AI. */
  ai?: AiRuntime;
  /** Set by the app; absent where nothing can be uploaded. */
  storage?: FileStorage;
  /** Set by the app; absent where email isn't set up. */
  mail?: Mailer;
  /** Set by the app; absent where Google sign-in isn't set up. */
  google?: GoogleRuntime;
  /** Set by the app; absent where place search isn't set up. */
  geocoder?: Geocoder;
  /** Set by the app; absent where email on items isn't set up. */
  mailboxes?: MailboxRuntime;
  /** Set by the app; absent where sender lookups aren't set up. */
  lookups?: LookupRuntime;
  /** TUESDAY_PLANS. cloud: the plan's limits apply (src/plans). Absent, and in nested calls: off. */
  plans?: PlansMode;
  /** The web app's address, for the plan screen in a limit's message. */
  appUrl?: string;
  /**
   * Runs another action as the same caller in its own transaction. Its writes commit when it returns, even if this
   * action fails later. import.run uses it to run import.step until done.
   */
  call(name: string, input: unknown): Promise<unknown>;
  /** Reports progress to the caller (MCP progress notifications). Never throws; a no-op when nobody listens. */
  progress(update: ProgressUpdate): Promise<void>;
}

export interface ActionDef<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: I;
  output: O;
  kind: "read" | "write" | "destructive";
  role: Role;
  /**
   * Set on actions only a person in the web app may run (via "ui"), such as minting API tokens. runAction refuses
   * every other caller (api, mcp, cli, ...) with forbidden and this message, and describeActions leaves the action out,
   * so MCP tools, REST's action list, llms.txt and the CLI never show it. `via` comes from how the caller authenticated
   * (a session cookie is "ui"), not from anything the client says about itself.
   */
  uiOnly?: string;
  /**
   * In-process callers that may run a uiOnly action too. Only core itself sets these vias (submitForm acts with
   * via "form"); a request's via always comes from how it authenticated, so no client can claim one.
   */
  alsoVia?: Via[];
  run(ctx: ActionContext, input: z.output<I>): Promise<z.input<O>>;
}
