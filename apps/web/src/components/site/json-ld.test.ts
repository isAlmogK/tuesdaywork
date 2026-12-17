import { expect, test } from "vitest";
import { COMPANY } from "./company";
import { COMPARE } from "./compare";
import { FAQ, META, PRICING, SECTIONS } from "./content";
import { breadcrumbJsonLd, compareJsonLd, faqJsonLd, jsonLd } from "./json-ld";

type Node = Record<string, unknown> & { "@type": string };
const find = (type: string) => (jsonLd() as Node[]).find((n) => n["@type"] === type) as Node;

test("jsonLd returns a WebSite, an Organization, a SoftwareApplication and a FAQPage", () => {
  const nodes = jsonLd() as Node[];
  expect(nodes).toHaveLength(4);
  expect(nodes.map((n) => n["@type"]).sort()).toEqual(["FAQPage", "Organization", "SoftwareApplication", "WebSite"]);
  for (const n of nodes) expect(n["@context"]).toBe("https://schema.org");
});

test("the Organization names its founder, with their site", () => {
  expect(find("Organization").founder).toEqual({ "@type": "Person", name: "Almog Koren", url: "https://almog.io" });
});

test("the Organization is Tuesday, run by the company the legal pages name", () => {
  expect(find("Organization")).toMatchObject({ name: "Tuesday", alternateName: "tuesdaywork.com", legalName: COMPANY.name });
});

test("the FAQPage carries every question and answer from the page", () => {
  const entities = find("FAQPage").mainEntity as { name: string; acceptedAnswer: { text: string } }[];
  expect(entities.map((e) => e.name)).toEqual(FAQ.map((f) => f.q));
  expect(entities.map((e) => e.acceptedAnswer.text)).toEqual(FAQ.map((f) => f.a));
});

test("the WebSite names Tuesday and the names people search for it by", () => {
  expect(find("WebSite")).toEqual({
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Tuesday",
    alternateName: ["Tuesday Work", "tuesdaywork.com"],
    url: META.canonical,
  });
});

test("the Organization has the logo and a support contact", () => {
  const org = find("Organization");
  expect(org.logo).toBe("https://tuesdaywork.com/icons/512");
  expect(org.contactPoint).toEqual({ "@type": "ContactPoint", contactType: "customer support", url: "https://tuesdaywork.com/contact" });
});

test("the SoftwareApplication is also Tuesday Work, priced as one range over the Team, Growth and Business offers", () => {
  const app = find("SoftwareApplication");
  expect(app.alternateName).toBe("Tuesday Work");
  expect(app.applicationCategory).toBe("BusinessApplication");
  expect(app.operatingSystem).toBe("Web");
  expect(app.url).toBe(META.canonical);
  const offers = app.offers as Node & { offers: unknown[] };
  expect(offers).toMatchObject({
    "@type": "AggregateOffer",
    lowPrice: String(PRICING.team.yearly),
    highPrice: String(PRICING.business.yearly),
    offerCount: 3,
    priceCurrency: "USD",
  });
  expect(offers.offers).toMatchObject([
    { "@type": "Offer", price: String(PRICING.team.yearly), priceCurrency: "USD", name: "Team" },
    { "@type": "Offer", price: String(PRICING.growth.yearly), priceCurrency: "USD", name: "Growth" },
    { "@type": "Offer", price: String(PRICING.business.yearly), priceCurrency: "USD", name: "Business" },
  ]);
  // There are no ratings or reviews, so none are claimed.
  expect(JSON.stringify(jsonLd())).not.toMatch(/Rating|Review/);
});

test("a page's breadcrumb runs from Tuesday to the page", () => {
  expect(breadcrumbJsonLd("Privacy", "/privacy")).toEqual({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Tuesday", item: "https://tuesdaywork.com/" },
      { "@type": "ListItem", position: 2, name: "Privacy", item: "https://tuesdaywork.com/privacy" },
    ],
  });
});

test("faqJsonLd turns questions and answers into a FAQPage", () => {
  expect(faqJsonLd([{ q: "Why?", a: "Because." }])).toEqual({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: [{ "@type": "Question", name: "Why?", acceptedAnswer: { "@type": "Answer", text: "Because." } }],
  });
});

test("the SoftwareApplication's featureList is What's in the box, Replies and Email on items included", () => {
  const list = find("SoftwareApplication").featureList as string[];
  expect(list).toEqual(SECTIONS.box.groups.flatMap((g) => g.items.map((i) => i.term)));
  expect(list).toEqual(expect.arrayContaining(["Replies", "Email on items", "Leads from replies"]));
});

test("the FAQPage carries the cold email question", () => {
  const entities = find("FAQPage").mainEntity as { name: string }[];
  expect(entities.map((e) => e.name)).toContain("Does Tuesday send cold email?");
});

test("a comparison page is a WebPage about both apps, with a breadcrumb from Tuesday to the page", () => {
  const r = COMPARE.asana;
  expect(compareJsonLd(r)).toEqual([
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: r.title,
      about: [{ "@type": "SoftwareApplication", name: "Tuesday" }, { "@type": "SoftwareApplication", name: "Asana" }],
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Tuesday", item: "https://tuesdaywork.com/" },
        { "@type": "ListItem", position: 2, name: r.title, item: "https://tuesdaywork.com/vs/asana" },
      ],
    },
  ]);
});

test("the new comparison pages carry their own breadcrumbs", () => {
  for (const slug of ["trello", "notion"] as const) {
    const crumbs = compareJsonLd(COMPARE[slug])[1] as { itemListElement: { item: string }[] };
    expect(crumbs.itemListElement[1]!.item).toBe(`https://tuesdaywork.com/vs/${slug}`);
  }
});
