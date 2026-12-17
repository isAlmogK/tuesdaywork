import type { MetadataRoute } from "next";
import { META } from "@/components/site/content";
import { PAGES } from "@/components/site/pages";

/** Every public page, each with the day its own content last changed (components/site/pages.ts). */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAGES.map((p) => ({ url: `${META.origin}${p.path}`, lastModified: p.updated }));
}
