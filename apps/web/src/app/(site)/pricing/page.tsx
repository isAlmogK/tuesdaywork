import type { Metadata } from "next";
import { GuidePage } from "@/components/site/guide-page";
import { GUIDES, guideMetadata } from "@/components/site/guides";
import { Pricing } from "@/components/site/pricing";

const guide = GUIDES.pricing;

export const metadata: Metadata = guideMetadata(guide);

/** /pricing: the answer, then the plans (the landing page's Pricing without its head), the trial and the questions. */
export default function PricingPage() {
  return <GuidePage guide={guide}><Pricing headless /></GuidePage>;
}
