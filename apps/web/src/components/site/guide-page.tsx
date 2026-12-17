import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { trademarkLine } from "./compare";
import { FaqList } from "./faq";
import type { Guide, GuideSection } from "./guides";
import { breadcrumbJsonLd, faqJsonLd, jsonLdScript } from "./json-ld";
import { longDate, pageUpdated } from "./pages";
import { bodyClass, Container, h2Class, ledeClass } from "./section";
import { SHOTS } from "./shot";
import { SiteFooter } from "./site-footer";
import { SiteNav } from "./site-nav";
import { TrialLink } from "./trial-link";

const linkClass = "inline-flex min-h-11 items-center rounded-sm font-medium underline underline-offset-4 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50";

/** One section: its title, then text, a plain list, numbered steps, commands and a screen, each only when it has one. */
function Section({ section }: { section: GuideSection }) {
  const { title, body, points, steps, code, shot } = section;
  return (
    <section className="border-t py-16 md:py-20">
      <Container className={cn(shot && "grid gap-10 lg:grid-cols-12 lg:gap-12")}>
        <div className={cn("max-w-[40rem]", shot && "lg:col-span-5")}>
          <h2 className={h2Class}>{title}</h2>
          {body && <p className={cn(bodyClass, "mt-5")}>{body}</p>}
          {points && (
            <ul className={cn(bodyClass, "mt-6 border-b")}>
              {points.map((p) => <li key={p} className="border-t py-3">{p}</li>)}
            </ul>
          )}
          {steps && <ol className={cn(bodyClass, "mt-6 list-decimal space-y-2 pl-5")}>{steps.map((s) => <li key={s}>{s}</li>)}</ol>}
          {code && (
            <pre className="mt-6 overflow-x-auto rounded-lg border bg-muted/40 p-4 font-mono text-[0.875rem] leading-6"><code>{code}</code></pre>
          )}
        </div>
        {shot && (
          <div className="lg:col-span-7">
            <Image
              src={SHOTS[shot.name].src} width={SHOTS[shot.name].width} height={SHOTS[shot.name].height} alt={shot.alt}
              sizes="(min-width: 1024px) 680px, 100vw" className="block h-auto w-full rounded-lg border"
            />
          </div>
        )}
      </Container>
    </section>
  );
}

/**
 * An answer page (/pricing, /self-hosted, /mcp-server, /sales-email, /open-source-monday-alternative): the H1 and the
 * two-sentence answer, the trial button, `children` (the pricing page's plans), the sections, the questions, the neighbours and the page's date.
 * Its structured data is the breadcrumb and the FAQ.
 */
export function GuidePage({ guide, children }: { guide: Guide; children?: ReactNode }) {
  const path = `/${guide.slug}`;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript([breadcrumbJsonLd(guide.title, path), faqJsonLd(guide.faq)]) }} />
      <SiteNav />
      <main>
        <Container className="pt-16 pb-16 md:pt-24">
          <h1 className="max-w-[18em] text-balance text-[length:var(--site-display)] leading-[1.04] font-bold tracking-[-0.02em]">{guide.title}</h1>
          <p className={cn(ledeClass, "mt-6 max-w-[40rem]")}>{guide.answer}</p>
          <TrialLink source={guide.slug} className="mt-8" />
        </Container>
        {children}
        {guide.sections.map((s) => <Section key={s.title} section={s} />)}
        <section aria-labelledby="questions" className="border-t py-16 md:py-20">
          <Container className="grid gap-8 md:grid-cols-12 md:gap-10">
            <h2 id="questions" className={cn(h2Class, "md:col-span-4")}>Questions</h2>
            <div className="md:col-span-8"><FaqList items={guide.faq} /></div>
          </Container>
        </section>
        <section aria-labelledby="related" className="border-t py-16 md:py-20">
          <Container>
            <h2 id="related" className={h2Class}>Read next</h2>
            <ul className={cn(bodyClass, "mt-6 flex flex-wrap gap-x-8")}>
              {guide.related.map((r) => <li key={r.href}><Link href={r.href} className={linkClass}>{r.label}</Link></li>)}
            </ul>
            <p className="mt-10 text-[0.8125rem] leading-5 text-muted-foreground">Updated {longDate(pageUpdated(path))}.</p>
            {guide.trademark && <p className="mt-1 text-[0.8125rem] leading-5 text-muted-foreground">{trademarkLine(guide.trademark)}</p>}
          </Container>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
