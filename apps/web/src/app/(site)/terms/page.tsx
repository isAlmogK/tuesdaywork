import type { Metadata } from "next";
import { LEGAL } from "@/components/site/content";
import { LegalPage } from "@/components/site/legal";
import { TermsText } from "@/components/site/legal-terms";

// DRAFT for the owner's review: not legal advice. Have an Estonian lawyer read it before the first invoice.
export const metadata: Metadata = {
  title: LEGAL.terms.title,
  description: LEGAL.terms.description,
  alternates: { canonical: "/terms" },
};

// The contact address comes from the environment at request time.
export const dynamic = "force-dynamic";

export default function Terms() {
  return (
    <LegalPage title="Terms" path="/terms">
      <TermsText />
    </LegalPage>
  );
}
