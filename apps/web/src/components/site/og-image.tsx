import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { HERO } from "./content";
import { MARK_INK, MARK_WHITE, markDataUri } from "./mark-shape";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_ALT = `Tuesday: ${HERO.title} A board in Tuesday, the open-source work-management app.`;

type CardFont = { name: "Hanken Grotesk"; data: ArrayBuffer; style: "normal"; weight: 400 | 600 };

/**
 * Hanken Grotesk Regular and SemiBold from Google Fonts, cut to the card's text. Empty (the default font) when the
 * fetch fails.
 */
export async function cardFonts(text: string): Promise<CardFont[]> {
  try {
    // No user agent asked for, so Google answers with TTFs, which is what ImageResponse reads.
    const css = await (await fetch(`https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;600&text=${encodeURIComponent(text)}`)).text();
    const faces = [...css.matchAll(/font-weight: (400|600);[^}]*?src: url\((https:[^)]+)\) format\('(?:truetype|opentype)'\)/g)];
    const fonts = await Promise.all(faces.map(async ([, weight, url]) => {
      const res = await fetch(url!);
      return res.ok ? { name: "Hanken Grotesk" as const, data: await res.arrayBuffer(), style: "normal" as const, weight: Number(weight) as 400 | 600 } : null;
    }));
    return fonts.filter((f) => f !== null);
  } catch {
    return [];
  }
}

/** The mark (flipped for the ink field, as the logo flips in dark mode) and "Tuesday", top-left on every card. */
export function CardBrand() {
  return (
    <div style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 16, color: MARK_WHITE, fontSize: 32, fontWeight: 600, letterSpacing: -0.5 }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img elements */}
      <img src={markDataUri({ square: MARK_WHITE, cells: MARK_INK })} width={48} height={48} alt="" />
      Tuesday
    </div>
  );
}

/**
 * The site's card for opengraph-image and twitter-image (the landing page and each /vs page): the mark and name, the
 * title and an optional subtitle, over the hero board, on the ink field.
 */
export async function ogImage({ title, subtitle }: { title: string; subtitle?: string }): Promise<ImageResponse> {
  const board = await readFile(join(process.cwd(), "public/site/board.png"));
  const fonts = await cardFonts(`Tuesday${title}${subtitle ?? ""}`);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", paddingTop: 48, paddingLeft: 64, paddingRight: 64, background: MARK_INK, ...(fonts.length ? { fontFamily: "Hanken Grotesk" } : {}) }}>
        <CardBrand />
        <div style={{ flexShrink: 0, marginTop: 32, width: 960, display: "flex", color: MARK_WHITE, fontSize: 56, lineHeight: 1.08, fontWeight: 600, letterSpacing: -1.5 }}>
          {title}
        </div>
        {subtitle ? (
          <div style={{ flexShrink: 0, marginTop: 16, width: 1040, display: "flex", color: MARK_WHITE, opacity: 0.75, fontSize: 24, lineHeight: 1.35, fontWeight: 400 }}>
            {subtitle}
          </div>
        ) : null}
        <div style={{ marginTop: 32, flexGrow: 1, flexBasis: 0, minHeight: 0, width: 1072, display: "flex", overflow: "hidden", borderTopLeftRadius: 14, borderTopRightRadius: 14, background: MARK_WHITE }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img elements */}
          <img src={`data:image/png;base64,${board.toString("base64")}`} width={1072} height={670} alt="" />
        </div>
      </div>
    ),
    { ...OG_SIZE, ...(fonts.length ? { fonts } : {}) },
  );
}
