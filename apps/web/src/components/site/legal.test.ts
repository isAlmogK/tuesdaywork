import { existsSync, readFileSync } from "node:fs";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { DELETE_DAYS, dueNotice, GRACE_DAYS, PURGE_AFTER_DAYS, READ_ONLY_DAYS, teamAccess, TRIAL_DAYS, type PlanRow } from "@tuesday/core";
import { TermsConsent } from "@/components/terms-consent";
import { LOGO_NOTE } from "@/lib/plan-text";
import { isPublicPath } from "@/proxy";
import { COMPANY, COMPANY_LINE } from "./company";
import { LEGAL, SECTIONS } from "./content";
import { LEGAL_DAYS, VAT_NUMBER } from "./legal";
import { DpaText } from "./legal-dpa";
import { PrivacyText } from "./legal-privacy";
import { TermsText } from "./legal-terms";
import { PAGES } from "./pages";
import { SiteFooter } from "./site-footer";

const html = <P extends object>(c: FunctionComponent<P>, props = {} as P) => renderToStaticMarkup(createElement(c, props));
/** The words a reader sees: tags out, entities back. */
const text = (markup: string) =>
  markup.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const pages = () => ({ "/privacy": html(PrivacyText), "/terms": html(TermsText), "/dpa": html(DpaText) });

afterEach(() => vi.unstubAllEnvs());

test("the company's details are written once, and the footer's company line is built from them", () => {
  expect(COMPANY).toEqual({ name: "Almog Ventures OÜ", registryCode: "17462207", address: "Juhkentali 8, 10132 Tallinn", country: "Estonia" });
  expect(COMPANY_LINE).toBe("Almog Ventures OÜ · Registry code 17462207 · Juhkentali 8, 10132 Tallinn, Estonia");
  expect(SECTIONS.footer.copyright).toBe(`© 2026 ${COMPANY_LINE}`);
  expect(SECTIONS.footer.legal).toEqual([
    { label: "Privacy", href: "/privacy" }, { label: "Terms", href: "/terms" }, { label: "Data processing", href: "/dpa" },
  ]);
});

test("the three pages show the company's name, registry code and address", () => {
  // In the footer every legal page has (LegalPage), and in the text of /privacy and /terms.
  expect(text(html(SiteFooter))).toContain(COMPANY_LINE);
  for (const [path, markup] of Object.entries(pages())) {
    const words = text(markup);
    expect(words, path).toContain(COMPANY.name);
    if (path !== "/dpa") {
      expect(words, path).toContain(`registry code ${COMPANY.registryCode}`);
      expect(words, path).toContain("Juhkentali 8, 10132 Tallinn");
    }
  }
});

test("no placeholder reaches a page, with or without a VAT number or a contact address", () => {
  for (const email of [undefined, "hello@tuesdaywork.com"]) {
    vi.stubEnv("TUESDAY_CONTACT_EMAIL", email ?? "");
    for (const vat of [null, "EE102345678"]) {
      const all = { ...pages(), "/privacy": html(PrivacyText, { vat }) };
      for (const [path, markup] of Object.entries(all)) {
        const words = text(markup);
        expect(words, `${path} ${email} ${vat}`).not.toMatch(/[{}]/);
        expect(words, path).not.toMatch(/\bundefined\b|\bnull\b/);
      }
    }
  }
});

test("the VAT number shows only once there is one, and the shipped value is null until the owner sets it", () => {
  expect(VAT_NUMBER === null || /^[A-Z]{2}\w+$/.test(VAT_NUMBER)).toBe(true);
  expect(text(html(PrivacyText, { vat: null }))).toContain("Juhkentali 8, 10132 Tallinn).");
  expect(text(html(PrivacyText, { vat: null }))).not.toContain("Tallinn, VAT");
  expect(text(html(PrivacyText, { vat: "EE102345678" }))).toContain("Juhkentali 8, 10132 Tallinn, VAT EE102345678).");
});

test("the contact address is the one in TUESDAY_CONTACT_EMAIL, as a mailto link", () => {
  vi.stubEnv("TUESDAY_CONTACT_EMAIL", "hello@tuesdaywork.com");
  for (const [path, markup] of Object.entries(pages())) expect(markup, path).toContain(`href="mailto:hello@tuesdaywork.com"`);
});

test("the day counts are the app's own", () => {
  expect(LEGAL_DAYS).toMatchObject({ trial: TRIAL_DAYS, grace: GRACE_DAYS, reading: READ_ONLY_DAYS, locked: DELETE_DAYS, filesKept: PURGE_AFTER_DAYS });
  const privacy = text(html(PrivacyText));
  const terms = text(html(TermsText));
  const [first, last] = LEGAL_DAYS.warnings;
  expect(privacy).toContain(`After a trial ends, ${DELETE_DAYS} days.`);
  expect(privacy).toContain(`After a paid plan ends, ${GRACE_DAYS} days of full use, ${READ_ONLY_DAYS} days of reading, then ${DELETE_DAYS} days locked.`);
  expect(privacy).toContain(`We email the admins ${first} days and ${last} day before deleting.`);
  expect(privacy).toContain(`Deleted files are removed from storage after ${PURGE_AFTER_DAYS} days.`);
  expect(privacy).toContain(`deleted ${LEGAL_DAYS.autoRepliesKept} days after it was sent`);
  expect(terms).toContain(`A new team gets ${TRIAL_DAYS} days with everything included`);
  expect(terms).toContain(`When a plan ends you keep full use for ${GRACE_DAYS} days, then ${READ_ONLY_DAYS} days of reading, then the team is locked.`);
  expect(terms).toContain(`We delete a locked team's data ${DELETE_DAYS} days after it is locked. We email its admins ${first} days and ${last} day before.`);
});

test("the deletion warnings go out when the pages say: 14 days and 1 day before", () => {
  const row: PlanRow = { status: "trial", plan: null, trialEndsAt: new Date("2027-01-01T00:00:00Z"), paidUntil: null };
  const deleteAt = teamAccess(row, new Date("2027-01-02T00:00:00Z")).deleteAt!.getTime();
  const [first, last] = LEGAL_DAYS.warnings;
  const at = (days: number, ms = 0) => dueNotice(row, new Date(deleteAt - days * 86_400_000 + ms))?.kind;
  expect(at(first)).toBe("delete_14_days");
  expect(at(first, -1)).not.toBe("delete_14_days");
  expect(at(last)).toBe("delete_1_day");
  expect(at(last, -1)).toBe("delete_14_days");
});

test("replies read as automatic are kept as long as the privacy page says (core's AUTO_KEPT_DAYS isn't exported)", () => {
  const runner = readFileSync(new URL("../../../../../packages/core/src/automations/runner.ts", import.meta.url), "utf8");
  expect(runner).toMatch(new RegExp(`const AUTO_KEPT_DAYS = ${LEGAL_DAYS.autoRepliesKept};`));
});

test("every internal link and anchor on the pages, the invoice note and the sign-in line goes somewhere that exists", () => {
  const rendered = pages();
  const ids = (markup: string) => new Set([...markup.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  const sources = { ...rendered, invoice: `<a href="${LOGO_NOTE.href}"></a>`, consent: html(TermsConsent) };
  const files = ["/.well-known/security.txt"];
  const hrefs = Object.entries(sources).flatMap(([from, markup]) =>
    [...markup.matchAll(/ href="([^"]+)"/g)].map((m) => ({ from, href: m[1]!.replace(/&amp;/g, "&") })));
  const internal = hrefs.filter((h) => h.href.startsWith("/") || h.href.startsWith("#"));
  expect(internal.length).toBeGreaterThan(8);
  for (const { from, href } of internal) {
    const [rawPath, hash] = href.split("#");
    const path = rawPath || from;
    const page = path.split("?")[0]!;
    expect(PAGES.some((p) => p.path === page) || files.includes(page), `${from} → ${href}`).toBe(true);
    expect(isPublicPath(page) || page.startsWith("/.well-known/"), `${from} → ${href}`).toBe(true);
    if (hash) expect(ids(rendered[page as keyof typeof rendered] ?? "").has(hash), `${from} → ${href}`).toBe(true);
  }
  expect(existsSync(new URL("../../app/.well-known/security.txt/route.ts", import.meta.url))).toBe(true);
  // The anchors other pages and the invoice form link to.
  for (const [page, id] of [["/terms", "logos"], ["/terms", "leaving"], ["/dpa", "companies"]] as const) expect(ids(rendered[page]).has(id), id).toBe(true);
  expect(LOGO_NOTE.href).toBe("/terms#logos");
});

test("the sign-in line and the invoice note say what the spec says", () => {
  expect(text(html(TermsConsent))).toBe("By continuing you agree to the Terms and Privacy policy.");
  expect(html(TermsConsent)).toContain(`href="/terms"`);
  expect(html(TermsConsent)).toContain(`href="/privacy"`);
  expect(`${LOGO_NOTE.before}${LOGO_NOTE.link}${LOGO_NOTE.after}`).toBe(
    "Paying customers may be shown on our site by name and logo. Write to us any time to opt out.",
  );
});

test("tables scroll inside their own box on a phone, not the page", () => {
  for (const [path, markup] of Object.entries(pages())) {
    for (const table of markup.matchAll(/<div[^>]*>(?=<table)/g)) expect(table[0], path).toContain("overflow-x-auto");
    expect(markup.match(/<table/g)?.length ?? 0, path).toBe(markup.match(/overflow-x-auto[^>]*><table/g)?.length ?? 0);
  }
});

test("the data processing page has its own title and description, and the three are dated the day the text changed", () => {
  expect(LEGAL.dpa).toEqual({
    title: "Data processing agreement: Tuesday",
    description: "How Tuesday handles the personal data teams put into it, our security measures and the companies that help us.",
  });
  for (const path of ["/privacy", "/terms", "/dpa"]) expect(PAGES.find((p) => p.path === path)?.updated, path).toBe("2026-12-17");
});
