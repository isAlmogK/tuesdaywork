import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { FounderDemo } from "./demos/founder-demo";
import { Container, h2Class, ledeClass } from "./section";

/**
 * "Why I built this": the owner's note (SECTIONS.founder in content.ts; its numbers come from PRICING), with the old
 * tool tidying into Tuesday beside it from lg (it stays in view while the note scrolls) and under it below.
 */
export function FounderNote() {
  const { founder } = SECTIONS;
  return (
    <section aria-labelledby="founder-title" className="border-t py-24 md:py-32">
      <Container className="grid gap-12 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-6">
          <h2 id="founder-title" className={h2Class}>{founder.title}</h2>
          <div className={cn(ledeClass, "mt-8 max-w-[36rem] space-y-5")}>
            {founder.paragraphs.map((p) => <p key={p}>{p}</p>)}
          </div>
          <p className="mt-8 text-base">
            <a href={founder.signatureUrl} {...newTab(founder.signatureUrl, "me")} className="rounded-sm font-semibold underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">{founder.signature}</a>
          </p>
          <p className="text-[0.9375rem] text-muted-foreground">{founder.role}</p>
          <Link href={founder.more.href} className={cn(buttonVariants({ variant: "outline" }), "mt-6 h-11 px-4 text-[0.9375rem]")}>{founder.more.label}</Link>
        </div>
        <div className="max-w-[36rem] lg:sticky lg:top-24 lg:col-span-6 lg:col-start-7 lg:max-w-none lg:self-start lg:pt-2">
          <FounderDemo />
        </div>
      </Container>
    </section>
  );
}
