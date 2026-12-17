import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { CompareTable } from "@/components/site/compare-table";
import { COMPARE } from "@/components/site/compare";
import { Hero } from "@/components/site/hero";
import { FounderNote } from "@/components/site/founder-note";
import { LegalLink } from "@/components/site/legal";
import { Pagetrail } from "@/components/site/pagetrail";
import { Pricing } from "@/components/site/pricing";
import { SiteFooter } from "@/components/site/site-footer";
import { newTab } from "./new-tab";

test("a link to another site opens in a new tab; our own pages, files, mail and app links don't", () => {
  expect(newTab("https://pagetrail.app")).toEqual({ target: "_blank", rel: "noopener" });
  expect(newTab("https://almog.io", "me")).toEqual({ target: "_blank", rel: "me noopener" });
  for (const href of ["/pricing", "#faq", "/llms.txt", "mailto:a@b.test", "cursor://anysphere.cursor-deeplink/mcp", "https://tuesdaywork.com/llms.txt"]) {
    expect(newTab(href), href).toEqual({});
  }
  expect(newTab("/pricing", "me")).toEqual({ rel: "me" });
});

test("every link to another site on the public pages opens in a new tab", () => {
  const render = <P extends object>(c: ComponentType<P>, props: P) => renderToStaticMarkup(createElement(c, props));
  const markup = [
    render(SiteFooter, {}), render(Hero, {}), render(FounderNote, {}), render(Pagetrail, {}), render(Pricing, {}),
    ...Object.values(COMPARE).map((rival) => render(CompareTable, { rival })),
    render(LegalLink, { href: "https://aki.ee", children: "x" }),
  ].join("");
  const outside = [...markup.matchAll(/<a [^>]*>/g)].map((m) => m[0]).filter((a) => /href="https?:/.test(a) && !a.includes('href="https://tuesdaywork.com'));
  expect(outside.length).toBeGreaterThan(8);
  for (const a of outside) expect(a).toMatch(/target="_blank"/);
});
