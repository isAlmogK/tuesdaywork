import { ImageResponse } from "next/og";
import { MARK_WHITE, markDataUri } from "./mark-shape";

/**
 * The mark as a square PNG: the manifest's icons fill the square; the Apple icon sits on white with `padding` around it
 * (iOS rounds the tile itself).
 */
export function markImage(size: number, padding = 0): ImageResponse {
  const inner = size - padding * 2;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: padding ? MARK_WHITE : "transparent" }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse renders plain img elements */}
        <img src={markDataUri()} width={inner} height={inner} alt="" />
      </div>
    ),
    { width: size, height: size },
  );
}
