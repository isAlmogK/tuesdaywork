import { type FormUpload, incomingKey, type PublicForm, type SubmitResult, type SupportForm, supportAnswers, supportForm } from "@tuesday/core";
import { isScreenshot, MAX_SCREENSHOTS, MAX_SUPPORT_MESSAGE, type SupportInfo, supportInfo } from "@/components/shell/support-info";
import { GITHUB_URL } from "@/components/site/content";
import { admitPublicFormUpload, call, type Caller, loadPublicForm, plans, submitPublicForm, verifySupportUploadToken } from "./core";
import { planName, type PlanInfo } from "./plan-text";
import type { Failure, Result } from "./result";

// Support requests. Server only, and never a Server Function
// file: it holds the support form's token (TUESDAY_SUPPORT_FORM), which must never reach the browser. With it, anyone
// could post as another team through /api/forms/<token>. The browser gets SupportInfo and sends topic, message, page
// and screenshot upload tokens; email, name, team and plan are filled in here from the session.

/** The topic the invoice request is filed under, matched by its label. */
export const INVOICE_TOPIC = "Plans and invoices";

/** Who is sending, from the session. */
export interface SupportSender { userId: string; email: string; name: string }
/** The team the person is looking at, checked for membership by the caller; null when none. */
export interface SupportTeam { caller: Caller; name: string }
/** What the browser sends. */
export interface SupportInput { topic: string | null; message: string; page: string | null; uploads: string[] }

interface Loaded { token: string; form: PublicForm; support: SupportForm }

// Help shows the fallback without the form, so in production say so loudly in the logs.
const productionMiss = (reason: string) => {
  if (process.env.VERCEL_ENV === "production") console.error(`[tuesday] support form unavailable in production: ${reason}`);
};

/** The support form, its token and what the dialog needs; null when unset, closed or not set up (logged). */
async function loadSupport(): Promise<Loaded | null> {
  const token = process.env.TUESDAY_SUPPORT_FORM?.trim();
  if (!token) {
    productionMiss("TUESDAY_SUPPORT_FORM is not set");
    return null;
  }
  const loaded = await loadPublicForm(token, null);
  if (loaded.status !== "ok") {
    productionMiss(`the form is ${loaded.status}`);
    return null;
  }
  const support = supportForm(loaded.form);
  if (!support) {
    console.warn("[tuesday] the support form isn't set up: it has no long text question for the message");
    return null;
  }
  return { token, form: loaded.form, support };
}

const contactEmail = () => process.env.TUESDAY_CONTACT_EMAIL?.trim() || null;

/** What Help and the dialog get (no token, no column ids). A failure to load counts as no form. */
export async function loadSupportInfo(): Promise<SupportInfo> {
  const loaded = await loadSupport().catch((err) => {
    console.error("[tuesday] loading the support form failed", err instanceof Error ? err.message : String(err));
    return null;
  });
  return supportInfo(loaded?.support ?? null, { plans, contactEmail: contactEmail(), githubUrl: GITHUB_URL });
}

/**
 * A screenshot upload's start (POST /api/uploads, purpose support): "unavailable" without a support form that takes
 * screenshots, "limited" past the support form's upload limits (per address and per form, as for any public form).
 */
export async function admitSupportUpload(ip: string | null): Promise<"ok" | "unavailable" | "limited"> {
  const loaded = await loadSupport();
  if (!loaded?.support.filesColumnId) return "unavailable";
  return admitPublicFormUpload(loaded.token, ip);
}

/** The plan as the owner reads it on the board: "Free trial", "Growth plan", "Free trial, locked". */
function planLabel(p: PlanInfo): string {
  const name = planName(p);
  if (p.state === "full" || name.endsWith(", ended")) return name;
  return `${name}, ${p.state === "read_only" ? "read-only" : p.state === "grace" ? "in grace" : p.state}`;
}

/** "Acme (team id)": the name for the owner, the id for plan:activate. */
const teamLabel = (team: SupportTeam) => `${team.name.trim().slice(0, 60)} (${team.caller.accountId})`;

async function planOf(team: SupportTeam | null): Promise<string | null> {
  if (!team || plans !== "cloud") return null;
  // plan.get runs for a locked team too. Without it the request still goes, without the plan.
  return call(team.caller, "plan.get", {}).then(planLabel, () => null);
}

const invalid = (message: string): Failure => ({ ok: false, code: "invalid", message });
const UNAVAILABLE: Failure = { ok: false, code: "unavailable", message: "Support requests can't be sent right now. Try again later." };
const LIMITED: Failure = { ok: false, code: "rate_limited", message: "You've sent a lot of requests. Try again in an hour." };
const FAILED: Failure = { ok: false, code: "unknown", message: "We couldn't send that. Try again." };
const AGAIN = "Upload the screenshot again.";

/** The screenshots as form uploads: the sender's own support uploads, images only, at most three. */
function screenshots(tokens: string[], userId: string, columnId: string | null): { ok: true; uploads: FormUpload[] } | Failure {
  if (tokens.length > MAX_SCREENSHOTS) return invalid(`Attach at most ${MAX_SCREENSHOTS} screenshots.`);
  if (tokens.length > 0 && !columnId) return invalid("This server's support form takes no screenshots.");
  const uploads: FormUpload[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    const claims = verifySupportUploadToken(token);
    if (!claims || claims.userId !== userId || !isScreenshot(claims.mime)) return invalid(AGAIN);
    if (seen.has(claims.id)) continue;
    seen.add(claims.id);
    uploads.push({ columnId: columnId!, name: claims.name || "screenshot", mime: claims.mime, size: claims.size, key: incomingKey(claims.id) });
  }
  return { ok: true, uploads };
}

/** Sends through the support form as the server, for the person (submitForm's trusted path). */
async function submit(loaded: Loaded, sender: SupportSender, team: SupportTeam | null, req: { topic: string | null; message: string; page: string | null }, uploads: FormUpload[]): Promise<SubmitResult> {
  // The person's name ends the message: the form has no question for it.
  const name = sender.name.trim();
  const message = name && name !== sender.email ? `${req.message.trim()}\n\nFrom: ${name}` : req.message.trim();
  const answers = supportAnswers(loaded.form, {
    topic: req.topic, message, page: req.page, email: sender.email, team: team ? teamLabel(team) : null, plan: await planOf(team),
  });
  return submitPublicForm(loaded.token, answers, uploads, {
    ip: null, honeypot: "", started: "", turnstileToken: null,
    session: team ? { accountId: team.caller.accountId } : null,
    trusted: { userId: sender.userId },
  });
}

/** Parses what the browser sent. Anything else in it (email, team, plan) is ignored. */
export function parseSupportInput(raw: unknown): { ok: true; input: SupportInput; teamId: string | null } | Failure {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const message = typeof r.message === "string" ? r.message.trim() : "";
  if (!message) return invalid("Write a message.");
  if (message.length > MAX_SUPPORT_MESSAGE) return invalid("Keep the message under 10,000 characters.");
  const uploads = Array.isArray(r.uploads) ? r.uploads.filter((u): u is string => typeof u === "string" && u.length <= 4000) : [];
  if (Array.isArray(r.uploads) && uploads.length !== r.uploads.length) return invalid(AGAIN);
  return { ok: true, teamId: str(r.teamId, 200), input: { topic: str(r.topic, 200), message, page: str(r.page, 2000), uploads } };
}

/** A support request from the Help dialog. Never throws for a refusal; the Server Function catches the rest. */
export async function sendSupportRequest(sender: SupportSender, team: SupportTeam | null, input: SupportInput): Promise<Result<{ email: string }>> {
  const loaded = await loadSupport();
  if (!loaded) return UNAVAILABLE;
  const shots = screenshots(input.uploads, sender.userId, loaded.support.filesColumnId);
  if (!shots.ok) return shots;
  const result = await submit(loaded, sender, team, input, shots.uploads);
  if (result.ok) return { ok: true, data: { email: sender.email } };
  switch (result.reason) {
    case "limited": return LIMITED;
    case "unavailable": case "sign_in": return UNAVAILABLE;
    case "invalid": return invalid(Object.values(result.fields)[0] ?? "Check the message and try again.");
    default: return FAILED;
  }
}

const PLAN_NAMES: Record<string, string> = { team: "Team", growth: "Growth", business: "Business" };
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Files an invoice request on the support board too, under Plans and invoices, after its email was sent. Extra: it
 * never throws, and a failure is logged without who asked or what they wrote.
 */
export async function fileInvoiceRequest(sender: SupportSender, team: SupportTeam, input: unknown): Promise<void> {
  try {
    const loaded = await loadSupport();
    if (!loaded) return;
    const r = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const plan = PLAN_NAMES[text(r.plan)] ?? "a";
    const billing = text(r.billing);
    const company = [text(r.company), text(r.country)].filter(Boolean).join(", ");
    const message = [
      `Asked for an invoice: ${plan} plan${billing ? `, billed ${billing}` : ""}.`,
      ...(company ? [`Company: ${company}`] : []),
      ...(text(r.note) ? [`Note: ${text(r.note)}`] : []),
    ].join("\n").slice(0, MAX_SUPPORT_MESSAGE);
    const topic = loaded.support.topics.find((t) => t.label.trim().toLowerCase() === INVOICE_TOPIC.toLowerCase())?.id ?? null;
    const result = await submit(loaded, sender, team, { topic, message, page: "/plan" }, []);
    if (!result.ok) console.error(`[tuesday] filing an invoice request on the support board failed (${result.reason})`);
  } catch (err) {
    console.error(`[tuesday] filing an invoice request on the support board failed (${err instanceof Error ? err.name : "error"})`);
  }
}
