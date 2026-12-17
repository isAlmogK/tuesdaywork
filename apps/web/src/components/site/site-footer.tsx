import Link from "next/link";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { withCaseStudy } from "./case-study";
import { SECTIONS } from "./content";
import { Mark } from "./logo";
import { Container } from "./section";

const focus = "rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const link = cn("inline-flex min-h-11 items-center text-[0.9375rem] text-muted-foreground transition-colors duration-150 hover:text-foreground lg:min-h-9", focus);

/** A page of ours opens through the router; another site and a plain file (/llms.txt) are normal links. */
function FooterLink({ href, label }: { href: string; label: string }) {
  return href.startsWith("http") || href.endsWith(".txt")
    ? <a href={href} {...newTab(href)} className={link}>{label}</a>
    : <Link href={href} className={link}>{label}</Link>;
}

/**
 * What Tuesday is and who makes it on the left, the links in titled groups on the right (from lg; above them below),
 * then the company, the licence and the legal pages in a last row. The case study leads More (case-study.ts).
 */
export function SiteFooter() {
  const { footer } = SECTIONS;
  return (
    <footer className="border-t">
      <Container className="pt-12 pb-8 lg:pt-16">
        <div className="grid gap-x-10 gap-y-10 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <p className="flex items-center gap-2.5 font-semibold"><Mark className="size-5" />Tuesday</p>
            <p className="mt-4 max-w-[22rem] text-[0.9375rem] leading-relaxed text-muted-foreground">{footer.tagline}</p>
            <p className="mt-2 text-[0.9375rem] text-muted-foreground">
              {footer.madeBy.before}{" "}
              <a href={footer.madeBy.url} {...newTab(footer.madeBy.url, "me")} className={cn("inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4 lg:min-h-9", focus)}>{footer.madeBy.name}</a>
            </p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 lg:col-span-7">
            {withCaseStudy(footer.groups).map((g) => (
              <div key={g.title}>
                <h2 className="text-[0.9375rem] font-semibold">{g.title}</h2>
                <ul className="mt-2">
                  {g.links.map((l) => <li key={l.href}><FooterLink {...l} /></li>)}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="mt-10 flex flex-wrap items-center gap-x-6 border-t pt-4 text-[0.9375rem] text-muted-foreground">
          <p className="py-2">{footer.copyright}</p>
          <p className="py-2">{footer.licence}</p>
          <ul className="flex gap-x-6 sm:ml-auto">
            {footer.legal.map((l) => <li key={l.href}><FooterLink {...l} /></li>)}
          </ul>
        </div>
      </Container>
    </footer>
  );
}
