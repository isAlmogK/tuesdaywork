import Link from "next/link";
import { SECTIONS } from "./content";
import { AgentDemo } from "./demos/agent-demo";
import { bodyClass, Container } from "./section";
import { SectionHead } from "./section-head";

/**
 * "Your AI does real work here": what works today (MCP with OAuth or a token, llms.txt) beside a coded demo of Claude
 * moving overdue items, then the clients it works with. The agent inside Tuesday follows as the same story
 * (in-app-agent.tsx): same purple, no border, and a short gap between them.
 */
export function Agents() {
  const a = SECTIONS.agents;
  return (
    <section aria-labelledby="agents-title" id="agents" className="border-t pt-24 pb-8 md:pt-32 md:pb-10">
      <Container className="grid gap-10 md:grid-cols-12">
        <div className="md:col-span-5">
          <SectionHead id="agents-title" color="purple" label={a.label} title={a.title} />
          <ul className={`${bodyClass} mt-6 space-y-3`}>{a.lines.map((l) => <li key={l}>{l}</li>)}</ul>
          <Link href="/llms.txt" className="mt-4 inline-flex min-h-11 items-center rounded-sm text-primary underline underline-offset-4 outline-none hover:text-primary/80 focus-visible:ring-3 focus-visible:ring-ring/50">{a.llms}</Link>
        </div>
        <div className="md:col-span-7"><AgentDemo /></div>
        <p className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-base md:col-span-12">
          <span className="text-[0.8125rem] font-semibold tracking-[0.02em] text-muted-foreground">{a.worksWith.label}</span>
          {a.worksWith.names.map((n) => <span key={n} className="font-medium">{n}</span>)}
        </p>
      </Container>
    </section>
  );
}
