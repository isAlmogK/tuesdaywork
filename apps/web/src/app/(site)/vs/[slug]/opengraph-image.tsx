import { notFound } from "next/navigation";
import { rivalBySlug } from "@/components/site/compare";
import { OG_SIZE, ogImage } from "@/components/site/og-image";

export const contentType = "image/png";

/** One card per comparison page, its alt the page's title. An unknown slug has none, so its URL is a 404. */
export function generateImageMetadata({ params }: { params: { slug: string } }) {
  const r = rivalBySlug(params.slug);
  return r ? [{ id: "card", alt: r.title, size: OG_SIZE, contentType }] : [];
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const r = rivalBySlug((await params).slug);
  if (!r) notFound();
  return ogImage({ title: `Tuesday vs ${r.name}`, subtitle: r.summary });
}
