import { cn } from "@/lib/utils";
import { SECTIONS, SIGN_UP } from "./content";
import { bodyClass, Container, h2Class } from "./section";
import { TrialLink } from "./trial-link";

/** The trial again, on the page's one saturated field: site-blue (DESIGN.md, The site). */
export function FinalCall() {
  const { finalCall } = SECTIONS;
  return (
    <section aria-labelledby="final-title" className="pb-24 md:pb-32">
      <Container>
        <div className="rounded-lg bg-site-blue px-6 py-14 text-center text-site-blue-on md:px-12 md:py-20">
          <h2 id="final-title" className={cn(h2Class, "mx-auto max-w-[18em]")}>{finalCall.title}</h2>
          <p className={cn(bodyClass, "mx-auto mt-5 max-w-[34rem]")}>{finalCall.body}</p>
          <TrialLink source="final" className="mt-8 bg-background text-foreground hover:bg-background/90 focus-visible:ring-site-blue-on/60" />
          <p className="mt-4 text-[0.9375rem]">{SIGN_UP.note}</p>
        </div>
      </Container>
    </section>
  );
}
