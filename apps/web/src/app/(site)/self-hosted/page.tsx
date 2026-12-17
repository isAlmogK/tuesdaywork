import type { Metadata } from "next";
import { GuidePage } from "@/components/site/guide-page";
import { GUIDES, guideMetadata } from "@/components/site/guides";

const guide = GUIDES["self-hosted"];

export const metadata: Metadata = guideMetadata(guide);

/** /self-hosted: what running Tuesday yourself needs and how it goes. The code goes public at launch. */
export default function SelfHosted() {
  return <GuidePage guide={guide} />;
}
