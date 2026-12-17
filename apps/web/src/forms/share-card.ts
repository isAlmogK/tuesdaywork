import type { PublicFormResult } from "@tuesday/core";
import type { Metadata } from "next";
import { type LabelColor, labelColor } from "@/columns/shared/label-colors";

/**
 * The light theme's solid label fills (`--label-<c>-solid` in globals.css) as hex, for the form card's accent bar:
 * ImageResponse can't read CSS variables. share-card.test.ts checks them against globals.css.
 */
export const FORM_CARD_ACCENTS: Record<LabelColor, string> = {
  blue: "#2171cc",
  green: "#14833e",
  orange: "#f8a13f",
  red: "#cc3336",
  purple: "#7f51c1",
  pink: "#bf397a",
  teal: "#0b7f7f",
  yellow: "#f3d350",
  indigo: "#5457bf",
  lime: "#99d352",
  amber: "#fabb41",
  cyan: "#54c9e3",
  sky: "#1479b0",
  violet: "#7552db",
  rose: "#ca305b",
  gray: "#6d7279",
};

/** The accent a form takes when it has none (core's DEFAULT_FORM_DESIGN). */
const DEFAULT_ACCENT: LabelColor = "blue";

export interface FormCardText { title: string; subtitle: string; accent: string; public: boolean }

/** Only an enabled form open to anyone (`access: "public"`) names itself. loadPublicForm returns "ok" only for enabled forms. */
const publicForm = (loaded: PublicFormResult) => (loaded.status === "ok" && loaded.form.access === "public" ? loaded.form : null);

/**
 * What a form link's share card says. A public form shows its title; a team-only, disabled or unknown one gets the
 * generic card. Never question text, answers or the team's name.
 */
export function formCardText(loaded: PublicFormResult): FormCardText {
  const accent = FORM_CARD_ACCENTS[loaded.status === "ok" ? labelColor(loaded.form.design.accent) : DEFAULT_ACCENT];
  const form = publicForm(loaded);
  return form
    ? { title: form.title, subtitle: "A form made with Tuesday", accent, public: true }
    : { title: "A Tuesday form", subtitle: "Made with Tuesday", accent, public: false };
}

/** The intro as plain text: Markdown links keep their text, emphasis and heading marks go, whitespace collapses. */
function plainIntro(markdown: string): string {
  return markdown
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The /f/<token> page's metadata. A public form: "<title> · Tuesday", with the intro's first 160 characters for link
 * previews. Anything else: "Form · Tuesday". Form pages are never indexed (robots.txt lets crawlers in for the card).
 */
export function formMetadata(loaded: PublicFormResult): Metadata {
  const robots = { index: false, follow: false };
  const form = publicForm(loaded);
  if (!form) return { title: "Form · Tuesday", robots };
  const title = `${form.title} · Tuesday`;
  const intro = plainIntro(form.intro).slice(0, 160);
  const description = intro ? { description: intro } : {};
  return {
    title,
    ...description,
    robots,
    openGraph: { type: "website", siteName: "Tuesday", title, ...description },
    twitter: { card: "summary_large_image", title, ...description },
  };
}
