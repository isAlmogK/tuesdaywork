import type { MetadataRoute } from "next";
import { META } from "@/components/site/content";
import { ICON_SIZES, MARK_INK, MARK_WHITE } from "@/components/site/mark-shape";

/** /manifest.webmanifest: installs as Tuesday and opens My Work. The icons are the mark (components/site/mark-shape.ts). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tuesday",
    short_name: "Tuesday",
    description: META.description,
    start_url: "/my-work",
    display: "standalone",
    background_color: MARK_WHITE,
    theme_color: MARK_INK,
    icons: [
      ...ICON_SIZES.map((s) => ({ src: `/icons/${s}`, sizes: `${s}x${s}`, type: "image/png" })),
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
  };
}
