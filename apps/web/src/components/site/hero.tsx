import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { HERO, SIGN_UP } from "./content";
import { HeroBoardDemo } from "./demos/hero-board";
import { Container, ledeClass } from "./section";
import { TrialLink } from "./trial-link";

/** The first screen, centred: what it is, the trial, then the board playing its story full width below. */
export function Hero() {
  return (
    <section aria-labelledby="hero-title">
      <Container className="flex flex-col items-center pt-16 text-center md:pt-24">
        <p className="text-balance text-[0.9375rem] font-medium text-muted-foreground">{HERO.eyebrow}</p>
        <h1 id="hero-title" className="mt-5 max-w-[16em] text-balance text-[length:var(--site-display)] leading-[1.02] font-bold tracking-[-0.02em]">
          {HERO.title}
        </h1>
        <p className={`${ledeClass} mt-6 max-w-[40rem] text-foreground/85`}>{HERO.sub}</p>
        <div className="mt-10 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <TrialLink source="hero" />
          <a href="#pricing" className={cn(buttonVariants({ variant: "outline" }), "h-11 px-5 text-base")}>{HERO.pricing}</a>
        </div>
        <p className="mt-4 text-[0.9375rem]">{SIGN_UP.note}</p>
        <p className="mt-5 text-balance text-[0.9375rem] text-muted-foreground">{HERO.proof} · <a href={HERO.code.href} {...newTab(HERO.code.href)} className="rounded-sm underline underline-offset-4 outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">{HERO.code.label}</a></p>
      </Container>
      <Container className="pt-14 pb-20 md:pt-16 md:pb-28">
        <HeroBoardDemo />
      </Container>
    </section>
  );
}
