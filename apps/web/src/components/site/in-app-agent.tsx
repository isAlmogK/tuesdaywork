import { labelStyle } from "@/columns/shared/label-colors";
import { SECTIONS } from "./content";
import { InAppAgentDemo } from "./demos/in-app-agent-demo";
import { Container } from "./section";
import { SectionHead } from "./section-head";

/**
 * "Or ask the agent inside Tuesday": the in-app agent, Coming at launch. It shares Agents' purple and follows it with
 * a short gap and no border, so the two read as one story. The demo is full width, as it shows a board with the
 * agent's chat docked beside it.
 */
export function InAppAgent() {
  const s = SECTIONS.inAppAgent;
  return (
    <section aria-labelledby="in-app-agent-title" id="in-app-agent" className="pt-12 pb-20 md:pt-16 md:pb-28">
      <Container>
        <SectionHead id="in-app-agent-title" color="purple" label={s.label} title={s.title} intro={s.body} />
        <span className="mt-5 inline-block rounded-sm px-1.5 py-0.5 text-[0.8125rem] font-medium" style={labelStyle("purple")}>{s.badge}</span>
        <div className="mt-10"><InAppAgentDemo /></div>
      </Container>
    </section>
  );
}
