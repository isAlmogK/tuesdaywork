import { SECTIONS } from "./content";
import { SalesSlider } from "./sales-slider";
import { Container } from "./section";
import { SectionHead } from "./section-head";

/**
 * "Sales": sales email in three steps, as a slider of coded demos (sales-slider.tsx) between the head and the small
 * print. It shows three equal columns over a full-width stage, so it reads differently from What's in the box below,
 * which lists its features beside a stage.
 */
export function Sales() {
  const s = SECTIONS.sales;
  return (
    <section id="sales" aria-labelledby="sales-title" className="overflow-x-clip border-t py-24 md:py-32">
      <Container>
        <SectionHead id="sales-title" color="teal" label={s.label} title={s.title} intro={s.intro} />
        <SalesSlider />
        <p className="mt-6 text-sm text-muted-foreground md:mt-8">{s.smallPrint}</p>
      </Container>
    </section>
  );
}
