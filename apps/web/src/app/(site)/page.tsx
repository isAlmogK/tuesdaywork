import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSession } from "@/lib/session";
import { Agents } from "@/components/site/agents";
import { BoxFeatures } from "@/components/site/box-features";
import { CaseStudy } from "@/components/site/case-study-section";
import { ColumnTypes } from "@/components/site/column-types";
import { META } from "@/components/site/content";
import { Faq } from "@/components/site/faq";
import { FinalCall } from "@/components/site/final-call";
import { FounderNote } from "@/components/site/founder-note";
import { Hero } from "@/components/site/hero";
import { Hosting } from "@/components/site/hosting";
import { InAppAgent } from "@/components/site/in-app-agent";
import { jsonLdScript } from "@/components/site/json-ld";
import { MoveFromMonday } from "@/components/site/move-from-monday";
import { Pagetrail } from "@/components/site/pagetrail";
import { Pricing } from "@/components/site/pricing";
import { Sales } from "@/components/site/sales";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteNav } from "@/components/site/site-nav";
import { WhatsNext } from "@/components/site/whats-next";

export const metadata: Metadata = {
  title: { absolute: META.title },
  description: META.description,
  alternates: { canonical: META.canonical },
  openGraph: { type: "website", siteName: "Tuesday", title: META.title, description: META.description, url: META.canonical },
  twitter: { card: "summary_large_image", title: META.title, description: META.description },
};

// The session is read on each visit.
export const dynamic = "force-dynamic";

/**
 * The landing page (landing v2): hero, agents, the agent inside Tuesday, sales email, what's in the box, column types,
 * the case study (the maker's other company, run on Tuesday: proof once the product has been shown), what's next,
 * pricing, move from monday, self-host or cloud (with Your data), the founder's note, Pagetrail, FAQ and the final call. Sections
 * open with a coloured head like a board's groups; one saturated field: the final call.
 */
export default async function Landing() {
  // Signed-in people go to My Work. Checked here, not in the proxy: a stale cookie must still see the landing page.
  if (await currentSession()) redirect("/my-work");
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript() }} />
      <SiteNav />
      <main>
        <Hero />
        <Agents />
        <InAppAgent />
        <Sales />
        <BoxFeatures />
        <ColumnTypes />
        <CaseStudy />
        <WhatsNext />
        <Pricing />
        <MoveFromMonday />
        <Hosting />
        <FounderNote />
        <Pagetrail />
        <Faq />
        <FinalCall />
      </main>
      <SiteFooter />
    </>
  );
}
