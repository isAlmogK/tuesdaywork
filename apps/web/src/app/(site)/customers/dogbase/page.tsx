import type { Metadata } from "next";
import { CASE_STUDY } from "@/components/site/case-study";
import { StoryPicture, StoryText } from "@/components/site/case-study-section";
import { META } from "@/components/site/content";
import { breadcrumbJsonLd, jsonLdScript } from "@/components/site/json-ld";
import { longDate, pageUpdated } from "@/components/site/pages";
import { bodyClass, Container, h2Class, ledeClass } from "@/components/site/section";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteNav } from "@/components/site/site-nav";
import { TrialLink } from "@/components/site/trial-link";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";

const page = CASE_STUDY.page;
const url = `${META.origin}${CASE_STUDY.path}`;

export const metadata: Metadata = {
  title: { absolute: page.metaTitle },
  description: page.description,
  alternates: { canonical: url },
  openGraph: { type: "article", siteName: "Tuesday", title: page.metaTitle, description: page.description, url },
  twitter: { card: "summary_large_image", title: page.metaTitle, description: page.description },
};

/**
 * The case study: the maker's other company in five stories (case-study.ts), each the problem, how it was set up and
 * what is no longer done by hand beside the same picture the landing page's window shows (two columns from lg). Then
 * what it adds up to, the trial and the page's date. Its structured data is the breadcrumb.
 */
export default function CaseStudyPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript([breadcrumbJsonLd(page.breadcrumb, CASE_STUDY.path)]) }} />
      <SiteNav />
      <main>
        <Container className="pt-16 pb-16 md:pt-24">
          <h1 className="max-w-[18em] text-balance text-[length:var(--site-display)] leading-[1.04] font-bold tracking-[-0.02em]">{page.title}</h1>
          <p className={cn(ledeClass, "mt-6 max-w-[40rem]")}>{page.answer}</p>
          <p className={cn(bodyClass, "mt-4 max-w-[40rem] text-muted-foreground")}>
            {CASE_STUDY.about} {CASE_STUDY.disclosure} {CASE_STUDY.section.scale}{" "}
            <a href={CASE_STUDY.site} {...newTab(CASE_STUDY.site)} className="font-medium text-foreground underline underline-offset-4 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50">{page.siteLink}</a>
          </p>
        </Container>
        {CASE_STUDY.stories.map((s) => (
          <section key={s.id} aria-labelledby={`story-${s.id}`} className="border-t py-16 md:py-20">
            <Container className="grid gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="max-w-[40rem] lg:col-span-5">
                <h2 id={`story-${s.id}`} className={h2Class}>{s.title}</h2>
                <div className="mt-5"><StoryText id={s.id} size="page" /></div>
              </div>
              <div className="min-w-0 lg:col-span-7">
                <StoryPicture id={s.id} className="rounded-lg border bg-background p-4 md:p-5" />
              </div>
            </Container>
          </section>
        ))}
        <section aria-labelledby="adds-up" className="border-t py-16 md:py-20">
          <Container>
            <h2 id="adds-up" className={h2Class}>{page.addsUp.title}</h2>
            <ul className={cn(bodyClass, "mt-6 max-w-[44rem] border-b")}>
              {page.addsUp.points.map((p) => <li key={p} className="border-t py-3">{p}</li>)}
            </ul>
          </Container>
        </section>
        <section aria-labelledby="case-study-cta" className="border-t py-16 md:py-20">
          <Container>
            <h2 id="case-study-cta" className={h2Class}>{page.cta.title}</h2>
            <p className={cn(bodyClass, "mt-5 max-w-[40rem]")}>{page.cta.body}</p>
            <TrialLink source="case-study" className="mt-8" />
            <p className="mt-10 text-[0.8125rem] leading-5 text-muted-foreground">Updated {longDate(pageUpdated(CASE_STUDY.path))}.</p>
          </Container>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
