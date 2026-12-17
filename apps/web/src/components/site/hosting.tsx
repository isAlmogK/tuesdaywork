import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { bodyClass, Container, h3Class } from "./section";
import { SectionHead } from "./section-head";

/** "Self-host it, or let us run it": two equal columns of plain facts, then Your data and the leave-any-time promise. */
export function Hosting() {
  const { hosting } = SECTIONS;
  return (
    <section id="self-host" aria-labelledby="hosting-title" className="border-t py-24 md:py-32">
      <Container>
        <SectionHead id="hosting-title" color="gray" label={hosting.label} title={hosting.title} />
        <div className="mt-12 grid gap-12 md:grid-cols-2 md:gap-10">
          {[hosting.selfHost, hosting.cloud].map((col) => (
            <div key={col.name} className="border-t-2 border-foreground pt-6">
              <h3 className={h3Class}>{col.name}</h3>
              <p className={cn(bodyClass, "mt-1 text-muted-foreground")}>{col.price}</p>
              <ul className={cn(bodyClass, "mt-6")}>
                {col.lines.map((line) => <li key={line} className="border-t py-3">{line}</li>)}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-14 border-t-2 border-foreground pt-6">
          <h3 id="your-data" className={h3Class}>{hosting.data.title}</h3>
          <ul className={cn(bodyClass, "mt-6 grid gap-x-10 border-b md:grid-cols-2")}>
            {hosting.data.lines.map((line) => <li key={line} className="border-t py-3">{line}</li>)}
          </ul>
        </div>
        <p className={cn(bodyClass, "mt-10 max-w-[44rem]")}>{hosting.leave}</p>
      </Container>
    </section>
  );
}
