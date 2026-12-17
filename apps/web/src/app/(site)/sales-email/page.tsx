import type { Metadata } from "next";
import { GuidePage } from "@/components/site/guide-page";
import { GUIDES, guideMetadata } from "@/components/site/guides";

const guide = GUIDES["sales-email"];

export const metadata: Metadata = guideMetadata(guide);

/** /sales-email: replies to outreach, labelled and turned into items, with the screens. */
export default function SalesEmail() {
  return <GuidePage guide={guide} />;
}
