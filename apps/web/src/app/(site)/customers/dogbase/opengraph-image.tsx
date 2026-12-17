import { CASE_STUDY } from "@/components/site/case-study";
import { OG_SIZE, ogImage } from "@/components/site/og-image";

export const alt = CASE_STUDY.page.metaTitle;
export const size = OG_SIZE;
export const contentType = "image/png";

/** The case study's own card: its H1 over its answer. */
export default function Image() {
  return ogImage({ title: CASE_STUDY.page.title, subtitle: CASE_STUDY.page.answer });
}
