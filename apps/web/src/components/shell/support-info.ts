// What Help and the support dialog know about support.
// Type-only imports, so Client Components use it. The support form's token is never part of this: the server keeps it.
import type { PlansMode, SupportForm } from "@tuesday/core";

/** Where Contact support goes when there is no support form: the contact email on Tuesday Cloud, GitHub issues otherwise. */
export type SupportFallback = { kind: "email"; email: string } | { kind: "github"; url: string };

/** Everything the browser gets: whether the dialog can send, its topics, whether it takes screenshots, and the fallback. */
export interface SupportInfo {
  available: boolean;
  topics: { id: string; label: string }[];
  screenshots: boolean;
  fallback: SupportFallback | null;
}

/** Screenshots a request may carry, each at most this many MB. */
export const MAX_SCREENSHOTS = 3;
export const MAX_SCREENSHOT_MB = 10;
/** Screenshot types: the images the download route shows inline (no SVG). Also the file picker's accept list. */
export const SCREENSHOT_TYPES = "image/png,image/jpeg,image/gif,image/webp,image/avif";
export const isScreenshot = (mime: string) => SCREENSHOT_TYPES.split(",").includes(mime.toLowerCase());
/** The longest message the dialog sends. */
export const MAX_SUPPORT_MESSAGE = 10_000;

/** Fired on window to open the support dialog (Help, the command palette). The dialog, mounted once, listens. */
export const OPEN_SUPPORT = "tuesday:open-support";

/** The client's view of the support form, built on the server from the loaded form (null: none). */
export function supportInfo(form: SupportForm | null, opts: { plans: PlansMode; contactEmail: string | null; githubUrl: string }): SupportInfo {
  const fallback: SupportFallback | null = opts.plans === "cloud"
    ? (opts.contactEmail ? { kind: "email", email: opts.contactEmail } : null)
    : { kind: "github", url: `${opts.githubUrl.replace(/\/+$/, "")}/issues` };
  if (!form) return { available: false, topics: [], screenshots: false, fallback };
  return {
    available: true,
    topics: form.topics.map((t) => ({ id: t.id, label: t.label })),
    screenshots: form.filesColumnId !== null,
    fallback,
  };
}

/** The fallback's link: a mailto: for the email, the issues page for GitHub. */
export function fallbackHref(fallback: SupportFallback): string {
  return fallback.kind === "email" ? `mailto:${fallback.email}` : fallback.url;
}

/** "Thanks. We'll reply to dana@acme.com, usually within one working day." */
export const sentLine = (email: string) => `Thanks. We'll reply to ${email}, usually within one working day.`;

/** The line under the dialog's fields. */
export const SENT_ALONG = "We'll also send your name, email, team, plan and the page you're on.";
