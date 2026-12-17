import { labelStyle, solidColor, solidLabelStyle } from "@/columns/shared/label-colors";
import { buttonVariants } from "@/components/ui/button";
import { newTab } from "@/lib/new-tab";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./content";
import { bodyClass, Container, h3Class } from "./section";
import { SectionHead } from "./section-head";
import { DEMO_COLORS } from "./status-demo-logic";

const time = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Pagetrail's report of one reader, then the item Claude added in Tuesday. A still picture: one image to screen readers. */
export function PagetrailPicture() {
  const { picture: p } = SECTIONS.pagetrail;
  const longest = Math.max(...p.pages.map((x) => x.seconds));
  return (
    <div role="img" aria-label={p.alt} className="overflow-hidden rounded-lg border bg-background">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 border-b px-4 py-2 text-sm">
        <span className="font-semibold">{p.document}</span>
        <span className="text-muted-foreground">{p.reader}</span>
      </div>
      <div className="px-4 py-5">
        <p className="text-sm text-muted-foreground">{p.read}</p>
        <ul className="mt-4 space-y-3">
          {p.pages.map((x) => (
            <li key={x.name} className="grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-3 text-sm">
              <span className="truncate">{x.name}</span>
              <span className="h-2 overflow-hidden rounded-sm bg-muted">
                <span className="block h-full rounded-sm" style={{ width: `${(x.seconds / longest) * 100}%`, background: solidColor("cyan") }} />
              </span>
              <span className="text-right text-muted-foreground tabular-nums">{time(x.seconds)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="border-t bg-muted/40 px-4 py-4">
        <p className="text-[0.8125rem] text-muted-foreground">{p.added}</p>
        <div className="mt-2 flex items-stretch overflow-hidden rounded-sm border bg-background text-sm">
          <span className="flex min-h-10 min-w-0 flex-1 items-center px-3 py-2">{p.item}</span>
          <span className="flex w-32 shrink-0 items-center justify-center px-2 text-center font-medium" style={solidLabelStyle(DEMO_COLORS[p.status])}>{p.status}</span>
        </div>
      </div>
    </div>
  );
}

/** The owner's other product, what it does beside Tuesday today, and what is coming for the two together. */
export function Pagetrail() {
  const s = SECTIONS.pagetrail;
  return (
    <section id="pagetrail" aria-labelledby="pagetrail-title" className="border-t py-24 md:py-32">
      <Container>
        <div className="grid gap-12 lg:grid-cols-12 lg:items-center lg:gap-10">
          <div className="lg:col-span-6">
            <SectionHead id="pagetrail-title" color="cyan" label={s.label} title={s.title} intro={s.intro} />
            <p className={cn(bodyClass, "mt-4 max-w-[44rem]")}>{s.together}</p>
            <a href={s.url} {...newTab(s.url)} className={cn(buttonVariants({ variant: "outline" }), "mt-8 h-11 px-4 text-[0.9375rem]")}>{s.link}</a>
          </div>
          <div className="lg:col-span-5 lg:col-start-8"><PagetrailPicture /></div>
        </div>
        <div className="mt-14 border-t pt-6">
          <span className="inline-block rounded-sm px-1.5 py-0.5 text-[0.8125rem] font-medium" style={labelStyle("cyan")}>{s.next.badge}</span>
          <ul className="mt-4 grid gap-x-10 gap-y-6 md:grid-cols-2">
            {s.next.items.map((i) => (
              <li key={i.title}>
                <h3 className={h3Class}>{i.title}</h3>
                <p className={cn(bodyClass, "mt-1 text-muted-foreground")}>{i.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </Container>
    </section>
  );
}
