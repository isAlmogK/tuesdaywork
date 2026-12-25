import { labelStyle } from "@/columns/shared/label-colors";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { bodyClass, Container, h3Class } from "./section";
import { SectionHead } from "./section-head";

/** "Coming next": the unbuilt things that come after launch, so nothing else on the page has to promise them. */
export function WhatsNext() {
  const n = SECTIONS.next;
  return (
    <section aria-labelledby="next-title" className="border-t py-24 md:py-32">
      <Container>
        <SectionHead id="next-title" color="teal" label={n.label} title={n.title} />
        {/* 1px gaps over bg-border draw the hairlines: list cells, not cards. */}
        <ul className={cn("mt-10 grid gap-px overflow-hidden rounded-lg border bg-border", n.items.length > 1 && "sm:grid-cols-2")}>
          {n.items.map((i) => (
            <li key={i.title} className="bg-background p-6">
              <span className="inline-block rounded-sm px-1.5 py-0.5 text-[0.8125rem] font-medium" style={labelStyle("teal")}>{n.badge}</span>
              <h3 className={cn(h3Class, "mt-4")}>{i.title}</h3>
              <p className={cn(bodyClass, "mt-2 text-muted-foreground")}>{i.body}</p>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
