import type { Metadata } from "next";
import { LEGAL } from "@/components/site/content";
import { LegalPage } from "@/components/site/legal";
import { DpaText } from "@/components/site/legal-dpa";

// DRAFT for the owner's review: not legal advice. Have an Estonian lawyer read it before the first invoice.
export const metadata: Metadata = {
  title: LEGAL.dpa.title,
  description: LEGAL.dpa.description,
  alternates: { canonical: "/dpa" },
};

// The contact address comes from the environment at request time.
export const dynamic = "force-dynamic";

export default function Dpa() {
  return (
    <LegalPage title="Data processing agreement" path="/dpa">
      <DpaText />
    </LegalPage>
  );
}
