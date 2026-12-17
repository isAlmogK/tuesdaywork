import Link from "next/link";
import type { ReactNode } from "react";
import { DELETE_DAYS, GRACE_DAYS, PURGE_AFTER_DAYS, READ_ONLY_DAYS, TRIAL_DAYS } from "@tuesday/core";
import { contactEmail } from "@/lib/contact-email";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { breadcrumbJsonLd, jsonLdScript } from "./json-ld";
import { longDate, pageUpdated } from "./pages";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";
import { Container, h2Class } from "./section";

/**
 * The company's VAT number, once it is registered for VAT (Information Society Services Act § 4). While null, /privacy
 * leaves the whole ", VAT …" out, so nothing unfinished can show.
 */
export const VAT_NUMBER: string | null = null;

/**
 * The day counts the legal pages state, from the app's own rules (packages/core/src/plans), so the words can't drift
 * from what the app does. legal.test.ts checks the two that core doesn't export.
 */
export const LEGAL_DAYS = {
  trial: TRIAL_DAYS,
  /** Full use after a paid plan ends. */
  grace: GRACE_DAYS,
  /** Reading only, after grace. */
  reading: READ_ONLY_DAYS,
  /** Locked, then deleted. */
  locked: DELETE_DAYS,
  /** Deleted files leave storage. */
  filesKept: PURGE_AFTER_DAYS,
  /** The deletion warnings (plans/notices.ts schedules them; the test checks dueNotice). */
  warnings: [14, 1],
  /** Replies on no item read as automatic or not relevant (AUTO_KEPT_DAYS in automations/runner.ts). */
  autoRepliesKept: 30,
} as const;

/** "14 days", "1 day". */
export const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

const FALLBACK_CONTACT = "the contact address on this site";

export { contactEmail };

/** The address people write to, from TUESDAY_CONTACT_EMAIL; a plain phrase when it isn't set. */
export function Contact({ className = "underline underline-offset-4" }: { className?: string }) {
  const email = contactEmail();
  return email ? <a href={`mailto:${email}`} className={className}>{email}</a> : <>{FALLBACK_CONTACT}</>;
}

/** A link in the legal text: our pages through the router, files (security.txt) and other sites as plain links. */
export function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  const className = "underline underline-offset-4";
  return href.startsWith("/") && !href.includes(".")
    ? <Link href={href} className={className}>{children}</Link>
    : <a href={href} {...newTab(href)} className={className}>{children}</a>;
}

/**
 * The shell shared by /privacy, /terms and /dpa: the site's nav and footer around one 65-character column of 16px text.
 * The "Last updated" date is the page's own in PAGES, and the breadcrumb runs Tuesday → the page.
 */
export function LegalPage({ title, path, children }: { title: string; path: string; children: ReactNode }) {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(breadcrumbJsonLd(title, path)) }} />
      <SiteNav />
      <main>
        <Container className="py-14 md:py-20">
          <article className="max-w-[65ch] text-base leading-[1.65] [&_a]:text-foreground">
            <h1 className={cn(h2Class, "md:text-[2.75rem]")}>{title}</h1>
            <p className="mt-3 text-muted-foreground">Last updated {longDate(pageUpdated(path))}.</p>
            <div className="mt-10 space-y-10">{children}</div>
          </article>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}

/** One titled part of a legal page. `id` is its anchor (/terms#logos), clear of the sticky nav. */
export function LegalSection({ title, id, children }: { title: string; id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="text-lg leading-snug font-semibold tracking-[-0.01em]">{title}</h2>
      {children}
    </section>
  );
}

/** A bulleted list in the legal text. */
export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-muted-foreground">{children}</ul>;
}

/**
 * A table in the legal text. On a phone it scrolls sideways inside its own box (focusable, so a keyboard can scroll it
 * too), never the page. `head` null: no header row, and each row's first cell is its header.
 */
export function LegalTable({ label, head, rows }: { label: string; head: string[] | null; rows: ReactNode[][] }) {
  const cell = "py-2.5 pr-4 text-left align-top";
  return (
    <div role="region" aria-label={label} tabIndex={0} className="-mx-1 overflow-x-auto rounded-sm px-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <table className={cn("w-full border-collapse", head && head.length > 2 ? "min-w-[36rem]" : "min-w-[28rem]")}>
        {head ? (
          <thead>
            <tr>{head.map((h) => <th key={h} scope="col" className={cn(cell, "font-semibold")}>{h}</th>)}</tr>
          </thead>
        ) : null}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t">
              {row.map((c, j) => (head === null && j === 0
                ? <th key={j} scope="row" className={cn(cell, "font-semibold")}>{c}</th>
                : <td key={j} className={cell}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
