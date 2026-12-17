import { HERO } from "@/components/site/content";
import { OG_ALT, OG_SIZE, ogImage } from "@/components/site/og-image";

export const alt = OG_ALT;
export const size = OG_SIZE;
export const contentType = "image/png";

export default function Image() {
  return ogImage({ title: HERO.title });
}
