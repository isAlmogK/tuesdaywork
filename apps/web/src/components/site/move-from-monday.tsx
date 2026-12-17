import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { bodyClass, Container, h3Class } from "./section";
import { SectionHead } from "./section-head";
import { TrialLink } from "./trial-link";

/** "Move from monday": three numbered steps in a row of hairline cells, then the join button. */
export function MoveFromMonday() {
  const m = SECTIONS.move;
  return (
    <section aria-labelledby="move-title" className="border-t py-24 md:py-32">
      <Container>
        <SectionHead id="move-title" color="gray" label={m.label} title={m.title} />
        <ol className="mt-10 grid gap-px overflow-hidden rounded-lg border bg-border md:grid-cols-3">
          {m.steps.map((s, i) => (
            <li key={s.title} className="bg-background p-6">
              <span className="text-[0.8125rem] font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
              <h3 className={cn(h3Class, "mt-3")}>{s.title}</h3>
              <p className={cn(bodyClass, "mt-2 text-muted-foreground")}>{s.body}</p>
            </li>
          ))}
        </ol>
        <TrialLink source="move" className="mt-8" />
      </Container>
    </section>
  );
}
