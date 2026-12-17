import { readFileSync } from "node:fs";
import type { PublicFormResult } from "@tuesday/core";
import { expect, test } from "vitest";
import { LABEL_COLORS } from "@/columns/shared/label-colors";
import { parseOklch, readTokens, toHex } from "@/lib/oklch";
import { FORM_CARD_ACCENTS, formCardText, formMetadata } from "./share-card";

const ok = (form: Partial<Extract<PublicFormResult, { status: "ok" }>["form"]> = {}): PublicFormResult => ({
  status: "ok",
  form: {
    token: "abcdefghijklmnop1234", title: "Bug report", intro: "Tell us what broke.", access: "public",
    design: { accent: "green", band: true }, questions: [], hidden: [], ...form,
  },
});
const generic = { title: "A Tuesday form", subtitle: "Made with Tuesday", accent: FORM_CARD_ACCENTS.blue, public: false };

test("a public form's card shows its title and its accent", () => {
  expect(formCardText(ok())).toEqual({ title: "Bug report", subtitle: "A form made with Tuesday", accent: FORM_CARD_ACCENTS.green, public: true });
});

test("team-only, signed-out, disabled and unknown forms get the generic card", () => {
  expect(formCardText(ok({ access: "team" }))).toEqual({ ...generic, accent: FORM_CARD_ACCENTS.green });
  // loadPublicForm reads a team form without a session as sign_in, and a disabled or unknown one as unavailable.
  expect(formCardText({ status: "sign_in" })).toEqual(generic);
  expect(formCardText({ status: "unavailable" })).toEqual(generic);
});

test("the accents are the light theme's solid label fills from globals.css", () => {
  const light = readTokens(readFileSync(new URL("../app/globals.css", import.meta.url), "utf8"), ":root");
  for (const c of LABEL_COLORS) expect(FORM_CARD_ACCENTS[c], c).toBe(toHex(parseOklch(light[`label-${c}-solid`] ?? "")));
});

test("a public form's metadata carries its title and the intro's first 160 characters; the page is never indexed", () => {
  const intro = `Tell us **what broke** and [where](https://example.com).\n\n${"x".repeat(200)}`;
  const m = formMetadata(ok({ intro }));
  const description = `Tell us what broke and where. ${"x".repeat(200)}`.slice(0, 160);
  expect(m).toEqual({
    title: "Bug report · Tuesday",
    description,
    robots: { index: false, follow: false },
    openGraph: { type: "website", siteName: "Tuesday", title: "Bug report · Tuesday", description },
    twitter: { card: "summary_large_image", title: "Bug report · Tuesday", description },
  });
  expect(formMetadata(ok({ intro: "" }))).toEqual({
    title: "Bug report · Tuesday",
    robots: { index: false, follow: false },
    openGraph: { type: "website", siteName: "Tuesday", title: "Bug report · Tuesday" },
    twitter: { card: "summary_large_image", title: "Bug report · Tuesday" },
  });
});

test("any other form's metadata names no form", () => {
  const generic = { title: "Form · Tuesday", robots: { index: false, follow: false } };
  expect(formMetadata(ok({ access: "team" }))).toEqual(generic);
  expect(formMetadata({ status: "sign_in" })).toEqual(generic);
  expect(formMetadata({ status: "unavailable" })).toEqual(generic);
});
