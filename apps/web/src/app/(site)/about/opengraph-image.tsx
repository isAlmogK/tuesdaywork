import { ABOUT } from "@/components/site/about";
import { OG_SIZE, ogImage } from "@/components/site/og-image";

export const alt = ABOUT.metaTitle;
export const size = OG_SIZE;
export const contentType = "image/png";

/** The About page's own card: its H1 over its answer. */
export default function Image() {
  return ogImage({ title: ABOUT.title, subtitle: ABOUT.answer });
}
