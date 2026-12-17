import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { contactLink, FAQ, SECTIONS } from "./content";
import { bodyClass, Container } from "./section";
import { SectionHead } from "./section-head";

/** Questions as native disclosures, so they work without JavaScript and in find-in-page: the landing page's and each answer page's. */
export function FaqList({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className="border-b">
      {items.map((f) => (
        <details key={f.q} className="group border-t">
          <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 text-[1.125rem] font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            {f.q}
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180" />
          </summary>
          <p className={cn(bodyClass, "max-w-[62ch] pb-6 text-muted-foreground")}>{f.a}</p>
        </details>
      ))}
    </div>
  );
}

/** The landing page's FAQ section. */
export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="border-t py-24 md:py-32">
      <Container className="grid gap-8 md:grid-cols-12 md:gap-10">
        <SectionHead id="faq-title" color="pink" label={SECTIONS.faq.label} title={SECTIONS.faq.title} className="md:col-span-4" />
        <div className="md:col-span-8"><FaqList items={FAQ} /></div>
        <p className={cn(bodyClass, "text-muted-foreground md:col-span-8 md:col-start-5")}>
          {SECTIONS.faq.more.before}{" "}
          <Link href={contactLink("faq")} className="inline-flex min-h-11 items-center rounded-sm font-medium text-foreground underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">{SECTIONS.faq.more.link}</Link>
        </p>
      </Container>
    </section>
  );
}
