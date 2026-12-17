import { ImageResponse } from "next/og";
import { MARK_INK, MARK_WHITE } from "@/components/site/mark-shape";
import { CardBrand, OG_SIZE, cardFonts } from "@/components/site/og-image";
import type { FormCardText } from "./share-card";

/** Long titles stop at about three lines. */
const clip = (s: string, max = 90) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/**
 * A form link's share card (opengraph-image and twitter-image under /f/[token]): the mark and name, the title large,
 * the subtitle, and the form's accent as a 12px bar along the bottom, on the ink field. No screenshot.
 */
export async function formCard(text: FormCardText): Promise<ImageResponse> {
  const title = clip(text.title);
  const fonts = await cardFonts(`Tuesday${title}${text.subtitle}`);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: MARK_INK, ...(fonts.length ? { fontFamily: "Hanken Grotesk" } : {}) }}>
        <div style={{ flexGrow: 1, display: "flex", flexDirection: "column", paddingTop: 56, paddingLeft: 64, paddingRight: 64 }}>
          <CardBrand />
          <div style={{ marginTop: "auto", width: 1040, display: "flex", color: MARK_WHITE, fontSize: 72, lineHeight: 1.08, fontWeight: 600, letterSpacing: -1.5 }}>
            {title}
          </div>
          <div style={{ marginTop: 20, marginBottom: 72, display: "flex", color: MARK_WHITE, opacity: 0.75, fontSize: 28, fontWeight: 400 }}>
            {text.subtitle}
          </div>
        </div>
        <div style={{ height: 12, flexShrink: 0, display: "flex", background: text.accent }} />
      </div>
    ),
    { ...OG_SIZE, ...(fonts.length ? { fonts } : {}) },
  );
}
