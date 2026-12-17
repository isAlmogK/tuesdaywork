import { COMPANY } from "./company";
import type { Rival } from "./compare";
import { FAQ, META, PRICING, SECTIONS } from "./content";

/** A page's breadcrumb: Tuesday, then the page. */
export function breadcrumbJsonLd(name: string, path: string): object {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Tuesday", item: META.canonical },
      { "@type": "ListItem", position: 2, name, item: `${META.origin}${path}` },
    ],
  };
}

/** A page's questions and answers as a FAQPage. */
export function faqJsonLd(faq: readonly { q: string; a: string }[]): object {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

/**
 * The landing page's structured data (spec L5, S4): the site, who runs it, what it is and what it costs, and the FAQ,
 * all from content.ts. No ratings or reviews: there are none.
 */
export function jsonLd(): object[] {
  const { team, growth, business } = PRICING;
  const offer = (name: string, price: number, description: string) => ({ "@type": "Offer", name, price: String(price), priceCurrency: "USD", description });
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Tuesday",
      alternateName: ["Tuesday Work", "tuesdaywork.com"],
      url: META.canonical,
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      // The brand, as the site is named; the company that runs it is its legalName.
      name: "Tuesday",
      alternateName: "tuesdaywork.com",
      legalName: COMPANY.name,
      url: META.canonical,
      logo: `${META.origin}/icons/512`,
      contactPoint: { "@type": "ContactPoint", contactType: "customer support", url: `${META.origin}/contact` },
      sameAs: [SECTIONS.footer.githubUrl],
      founder: { "@type": "Person", name: SECTIONS.founder.signature, url: SECTIONS.founder.signatureUrl },
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Tuesday",
      alternateName: "Tuesday Work",
      url: META.canonical,
      description: META.description,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      license: "https://www.gnu.org/licenses/agpl-3.0.html",
      // What's in the box, item by item: Replies and Email on items among them.
      featureList: SECTIONS.box.groups.flatMap((g) => g.items.map((i) => i.term)),
      offers: {
        "@type": "AggregateOffer",
        lowPrice: String(team.yearly),
        highPrice: String(business.yearly),
        offerCount: 3,
        priceCurrency: "USD",
        offers: [
          offer(team.name, team.yearly, `A month, billed yearly, for up to ${team.members} members.`),
          offer(growth.name, growth.yearly, `A month, billed yearly, for up to ${growth.members} members.`),
          offer(business.name, business.yearly, "A month, billed yearly, with no limit on members."),
        ],
      },
    },
    faqJsonLd(FAQ),
  ];
}

/** A /vs page's structured data: a WebPage about both apps, and the breadcrumb Tuesday → the page. */
export function compareJsonLd(r: Rival): object[] {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: r.title,
      about: [{ "@type": "SoftwareApplication", name: "Tuesday" }, { "@type": "SoftwareApplication", name: r.name }],
    },
    breadcrumbJsonLd(r.title, `/vs/${r.slug}`),
  ];
}

/** JSON for a `<script type="application/ld+json">` (the landing page's by default): "<" is escaped so no text can close the tag. */
export const jsonLdScript = (data: object = jsonLd()) => JSON.stringify(data).replace(/</g, "\\u003c");
