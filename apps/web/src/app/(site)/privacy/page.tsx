import type { Metadata } from "next";
import { LEGAL } from "@/components/site/content";
import { LegalPage } from "@/components/site/legal";
import { PrivacyText } from "@/components/site/legal-privacy";

// DRAFT for the owner's review: not legal advice. Have an Estonian lawyer read it before the first invoice.
export const metadata: Metadata = {
  title: LEGAL.privacy.title,
  description: LEGAL.privacy.description,
  alternates: { canonical: "/privacy" },
};

// The contact address comes from the environment at request time.
export const dynamic = "force-dynamic";

export default function Privacy() {
  return (
    <LegalPage title="Privacy" path="/privacy">
      <PrivacyText />
    </LegalPage>
  );
}
