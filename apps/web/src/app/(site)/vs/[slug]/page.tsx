import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { COMPARE, COMPARE_AS_OF, rivalBySlug, trademarkLine } from "@/components/site/compare";
import { CompareTable } from "@/components/site/compare-table";
import { META } from "@/components/site/content";
import { compareJsonLd, jsonLdScript } from "@/components/site/json-ld";
import { Container, bodyClass, h2Class, ledeClass } from "@/components/site/section";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteNav } from "@/components/site/site-nav";
import { TrialLink } from "@/components/site/trial-link";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";

export function generateStaticParams() { return Object.keys(COMPARE).map((slug) => ({ slug })); }

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const r = rivalBySlug((await params).slug);
  if (!r) return {};
  const url = `${META.origin}/vs/${r.slug}`;
  return {
    title: { absolute: r.title },
    description: r.description,
    alternates: { canonical: url },
    openGraph: { type: "website", siteName: "Tuesday", title: r.title, description: r.description, url },
    twitter: { card: "summary_large_image", title: r.title, description: r.description },
  };
}

/** /vs/monday, /asana, /clickup, /trello and /notion: the facts side by side, each with its source, then who should stay and how to move. */
export default async function VsPage({ params }: { params: Promise<{ slug: string }> }) {
  const r = rivalBySlug((await params).slug);
  if (!r) notFound();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(compareJsonLd(r)) }} />
      <SiteNav />
      <main>
        <Container className="pt-16 pb-12 md:pt-24">
          <h1 className="max-w-[18em] text-balance text-[length:var(--site-display)] leading-[1.04] font-bold tracking-[-0.02em]">{r.title}</h1>
          <p className={cn(ledeClass, "mt-6 max-w-[40rem]")}>{r.summary}</p>
          <TrialLink source={`vs-${r.slug}`} className="mt-8" />
        </Container>
        <Container className="pb-16">
          <CompareTable rival={r} />
          <p className="mt-6 text-[0.8125rem] leading-5 text-muted-foreground">Prices checked {COMPARE_AS_OF}.</p>
          <p className="mt-1 text-[0.8125rem] leading-5 text-muted-foreground">{trademarkLine(r.name)}</p>
        </Container>
        <Container className="grid gap-12 pb-24 md:grid-cols-2">
          <div>
            <h2 className={h2Class}>Who should stay on {r.name}</h2>
            <p className={cn(bodyClass, "mt-4 max-w-[34rem]")}>{r.stay}</p>
          </div>
          <div>
            <h2 className={h2Class}>Moving from {r.name}</h2>
            <ol className={cn(bodyClass, "mt-4 max-w-[34rem] list-decimal space-y-2 pl-5")}>{r.move.map((m) => <li key={m}>{m}</li>)}</ol>
            {r.moveSource && (
              <p className="mt-3 text-[0.8125rem] text-muted-foreground">
                <a href={r.moveSource} {...newTab(r.moveSource)} className="inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
                  {r.name}&apos;s export help
                </a>
              </p>
            )}
          </div>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
