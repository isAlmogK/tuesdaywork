import type { Metadata } from "next";
import Link from "next/link";
import { accentColor, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { ABOUT } from "@/components/site/about";
import { StoryPicture } from "@/components/site/case-study-section";
import { META } from "@/components/site/content";
import { breadcrumbJsonLd, jsonLdScript } from "@/components/site/json-ld";
import { longDate, pageUpdated } from "@/components/site/pages";
import { PagetrailPicture } from "@/components/site/pagetrail";
import { bodyClass, Container, h2Class, ledeClass } from "@/components/site/section";
import { SectionHead } from "@/components/site/section-head";
import { Crop, SHOTS } from "@/components/site/shot";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteNav } from "@/components/site/site-nav";
import { DEMO_COLORS } from "@/components/site/status-demo-logic";
import { TrialLink } from "@/components/site/trial-link";
import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";

const url = `${META.origin}${ABOUT.path}`;

export const metadata: Metadata = {
  title: { absolute: ABOUT.metaTitle },
  description: ABOUT.description,
  alternates: { canonical: url },
  openGraph: { type: "website", siteName: "Tuesday", title: ABOUT.metaTitle, description: ABOUT.description, url },
  twitter: { card: "summary_large_image", title: ABOUT.metaTitle, description: ABOUT.description },
};

const linkClass = "rounded-sm font-medium underline underline-offset-4 outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50";
const outline = cn(buttonVariants({ variant: "outline" }), "h-11 px-4 text-[0.9375rem]");
/** The promises' group: blue, a group colour, never a status hue (DESIGN.md). */
const GROUP = "blue";

/** The promises as a board: a coloured group, a bar down each row's left edge, and Done because each is true today. */
function Promises() {
  const { group, heads, rows, status } = ABOUT.promises;
  return (
    <div className="mt-10 overflow-hidden rounded-lg border bg-background p-4 md:p-6">
      <p className="flex h-9 items-center text-base font-semibold" style={{ color: accentColor(GROUP) }}>{group}</p>
      <table className="w-full table-fixed border-collapse text-[0.9375rem]">
        <caption className="sr-only">{ABOUT.promises.title}</caption>
        <colgroup>
          <col className="w-1" />
          <col className="md:w-[17rem]" />
          <col className="hidden md:table-column" />
          <col className="w-20 md:w-32" />
        </colgroup>
        <thead>
          <tr className="h-9 bg-header-bg text-sm text-muted-foreground">
            <td aria-hidden className="bg-background" />
            <th scope="col" className="border border-grid-line px-3 text-left font-normal">{heads.item}</th>
            <th scope="col" className="hidden border border-grid-line px-3 text-left font-normal md:table-cell">{heads.detail}</th>
            <th scope="col" className="border border-grid-line px-2 font-normal">{heads.status}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.title} className="h-14">
              <td aria-hidden style={{ background: solidColor(GROUP) }} />
              <th scope="row" className="border border-grid-line px-3 py-2 text-left font-medium">
                <Link href={r.href} className="inline-flex min-h-11 items-center rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{r.title}</Link>
                <span className="block pb-1 leading-normal font-normal text-muted-foreground md:hidden">{r.detail}</span>
              </th>
              <td className="hidden border border-grid-line px-3 py-2 md:table-cell">{r.detail}</td>
              <td className="border border-grid-line px-2 text-center font-medium" style={solidLabelStyle(DEMO_COLORS[status])}>{status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Who makes Tuesday (about.ts), shown more than told: the board under the answer, the maker's note beside an item that
 * people and an AI changed, the promises as a board, the other company and Pagetrail each with its picture, then the contact form.
 */
export default function AboutPage() {
  const { why, promises, company, pagetrail, cta } = ABOUT;
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript([breadcrumbJsonLd(ABOUT.breadcrumb, ABOUT.path)]) }} />
      <SiteNav />
      <main>
        <Container className="pt-16 pb-20 md:pt-24 md:pb-28">
          <h1 className="max-w-[18em] text-balance text-[length:var(--site-display)] leading-[1.04] font-bold tracking-[-0.02em]">{ABOUT.title}</h1>
          <p className={cn(ledeClass, "mt-6 max-w-[40rem]")}>{ABOUT.answer}</p>
          <Crop shot={SHOTS.board} x={0} y={0} w={2880} h={1494} alt={ABOUT.boardAlt} maxWidth={1136} eager className="mt-12 hidden md:block" />
          <Crop shot={SHOTS.board} x={480} y={280} w={1290} h={1210} alt={ABOUT.boardAlt} maxWidth={736} className="mt-10 md:hidden" />
        </Container>

        <section aria-labelledby="about-why" className="border-t py-24 md:py-32">
          <Container className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="lg:col-span-6">
              <h2 id="about-why" className={h2Class}>{why.title}</h2>
              <div className={cn(bodyClass, "mt-6 max-w-[36rem] space-y-5")}>{why.paragraphs.map((p) => <p key={p}>{p}</p>)}</div>
              <p className="mt-8"><a href={why.signatureUrl} {...newTab(why.signatureUrl, "me")} className={linkClass}>{why.signature}</a></p>
              <p className="text-[0.9375rem] text-muted-foreground">{why.role}</p>
            </div>
            <figure className="lg:col-span-5 lg:col-start-8">
              <Crop shot={SHOTS.activity} x={1411} y={1100} w={1149} h={690} alt={why.pictureAlt} maxWidth={560} />
              <figcaption className="mt-3 text-[0.9375rem] text-muted-foreground">{why.caption}</figcaption>
            </figure>
          </Container>
        </section>

        <section aria-labelledby="about-promises" className="border-t py-24 md:py-32">
          <Container>
            <SectionHead id="about-promises" color="blue" label={promises.label} title={promises.title} />
            <Promises />
          </Container>
        </section>

        <section aria-labelledby="about-company" className="border-t py-24 md:py-32">
          <Container className="grid gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-5">
              <SectionHead id="about-company" color="violet" label={company.label} title={company.title} intro={company.about} />
              <p className={cn(bodyClass, "mt-4 max-w-[36rem]")}>{company.body}</p>
              <h3 className="mt-8 text-[0.9375rem] font-semibold">{company.storiesTitle}</h3>
              <ul className="mt-2 max-w-[36rem] border-b text-[0.9375rem]">
                {company.stories.map((s) => (
                  <li key={s.title} className="flex justify-between gap-4 border-t py-2.5"><span>{s.title}</span><span className="text-muted-foreground">{s.workspace}</span></li>
                ))}
              </ul>
              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
                <Link href={company.href} className={outline}>{company.link}</Link>
                <a href={company.site} {...newTab(company.site)} className={cn(linkClass, "text-[0.9375rem]")}>{company.siteLink}</a>
              </div>
            </div>
            <div className="min-w-0 lg:col-span-7">
              <StoryPicture id={company.story} className="rounded-lg border bg-background p-4 md:p-5" />
            </div>
          </Container>
        </section>

        <section aria-labelledby="about-pagetrail" className="border-t py-24 md:py-32">
          <Container className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
            <div className="lg:col-span-5">
              <SectionHead id="about-pagetrail" color="cyan" label={pagetrail.label} title={pagetrail.title} intro={pagetrail.body} />
              <a href={pagetrail.url} {...newTab(pagetrail.url)} className={cn(outline, "mt-8")}>{pagetrail.link}</a>
            </div>
            <div className="min-w-0 lg:col-span-6 lg:col-start-7"><PagetrailPicture /></div>
          </Container>
        </section>

        <section aria-labelledby="about-contact" className="pb-16 md:pb-20">
          <Container>
            <div className="rounded-lg bg-site-blue px-6 py-14 text-center text-site-blue-on md:px-12 md:py-20">
              <h2 id="about-contact" className={h2Class}>{cta.title}</h2>
              <p className={cn(bodyClass, "mx-auto mt-5 max-w-[34rem]")}>{cta.body}</p>
              <div className="mt-8 flex flex-col items-center justify-center gap-x-6 gap-y-4 sm:flex-row">
                <Link href={cta.href} className={cn(buttonVariants(), "h-11 bg-background px-5 text-base text-foreground hover:bg-background/90 focus-visible:ring-site-blue-on/60")}>{cta.link}</Link>
                <TrialLink source="about" className="border border-site-blue-on/50 bg-transparent text-site-blue-on hover:bg-site-blue-on/10 focus-visible:ring-site-blue-on/60" />
              </div>
            </div>
            <p className="mt-10 text-[0.8125rem] leading-5 text-muted-foreground">Updated {longDate(pageUpdated(ABOUT.path))}.</p>
          </Container>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
