import type { Metadata } from "next";
import { Markdown } from "@/components/markdown";
import { docMarkdown } from "@/docs/export";
import { linksOf, withAllLinks } from "@/docs/links";
import { PrintWhenReady } from "@/docs/print-when-ready";
import { resolveAppUrl } from "@/lib/app-url";
import { call } from "@/lib/core";
import { requireCaller } from "@/lib/session";
import { orNotFound } from "@/server/load";

type Props = { params: Promise<{ docId: string }> };

async function load({ params }: Props) {
  const { docId } = await params;
  return orNotFound(call(await requireCaller(), "docs.get", { docId }));
}

/** The browser offers the page's title as the PDF's file name. */
export async function generateMetadata(props: Props): Promise<Metadata> {
  return { title: (await load(props)).title, robots: { index: false } };
}

/** A doc on its own, always light, that opens the browser's print dialog: "Save as PDF" is one of its printers. */
export default async function PrintDocPage(props: Props) {
  const doc = await load(props);
  const caller = await requireCaller();
  const links = await withAllLinks(doc.body, linksOf(doc.links), async (itemIds) => (await call(caller, "docs.links", { itemIds })).links);
  return (
    <main className="mx-auto max-w-3xl px-6 py-10 print:max-w-none print:p-0">
      <PrintWhenReady />
      <Markdown source={docMarkdown({ title: doc.title, body: doc.body, links, origin: resolveAppUrl() })} />
    </main>
  );
}
