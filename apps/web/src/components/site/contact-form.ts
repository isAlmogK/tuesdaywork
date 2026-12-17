import type { PublicForm } from "@tuesday/core";
import { formStartToken, loadPublicForm, turnstileSiteKey } from "@/lib/core";
import { CONTACT_SOURCES, type ContactSource } from "./content";

/**
 * Server only (it reads lib/core). sourceColumnId: the form's hidden question that reads ?source=, which says where on
 * the site the visitor came from.
 */
export interface ContactForm { form: PublicForm; started: string; turnstileSiteKey: string | null; sourceColumnId: string | null }

const SOURCE_PARAM = "source";

// The page renders with the address alone, so in production say so loudly in the logs.
const productionMiss = (reason: string) => {
  if (process.env.VERCEL_ENV === "production") console.error(`[tuesday] contact form unavailable in production: ${reason}`);
};

/** The contact form (TUESDAY_CONTACT_FORM), or null when it isn't set or the form is closed. */
export async function loadContactForm(): Promise<ContactForm | null> {
  const token = process.env.TUESDAY_CONTACT_FORM?.trim();
  if (!token) { productionMiss("TUESDAY_CONTACT_FORM is not set"); return null; }
  const loaded = await loadPublicForm(token, null);
  if (loaded.status !== "ok") { productionMiss(`the form is ${loaded.status}`); return null; }
  const source = loaded.form.hidden.find((h) => h.param === SOURCE_PARAM);
  return { form: loaded.form, started: formStartToken(token), turnstileSiteKey, sourceColumnId: source?.columnId ?? null };
}

const isSource = (v: unknown): v is ContactSource => typeof v === "string" && (CONTACT_SOURCES as readonly string[]).includes(v);

/**
 * The hidden answers the page sends: the Source question, and only with a source the site links from. Anything else in
 * the URL is ignored (the form's other hidden questions take their fallback on the server).
 */
export function contactHidden(sourceColumnId: string | null, params: Record<string, string | string[] | undefined>): Record<string, string> {
  const raw = params[SOURCE_PARAM];
  const source = Array.isArray(raw) ? raw[0] : raw;
  return sourceColumnId && isSource(source) ? { [sourceColumnId]: source } : {};
}
