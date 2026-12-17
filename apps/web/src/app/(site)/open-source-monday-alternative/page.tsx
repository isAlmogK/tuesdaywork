import type { Metadata } from "next";
import { GuidePage } from "@/components/site/guide-page";
import { GUIDES, guideMetadata } from "@/components/site/guides";

const guide = GUIDES["open-source-monday-alternative"];

export const metadata: Metadata = guideMetadata(guide);

/** /open-source-monday-alternative: Tuesday for people leaving monday.com. */
export default function MondayAlternative() {
  return <GuidePage guide={guide} />;
}
