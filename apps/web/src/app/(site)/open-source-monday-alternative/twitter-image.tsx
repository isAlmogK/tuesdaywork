import { GUIDES } from "@/components/site/guides";
import { OG_SIZE, ogImage } from "@/components/site/og-image";

const guide = GUIDES["open-source-monday-alternative"];

export const alt = guide.metaTitle;
export const size = OG_SIZE;
export const contentType = "image/png";

/** The page's own card: its H1 over its answer. */
export default function Image() {
  return ogImage({ title: guide.title, subtitle: guide.answer });
}
