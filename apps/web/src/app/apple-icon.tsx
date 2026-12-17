import { markImage } from "@/components/site/mark-image";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The Apple touch icon: the mark on white with a little padding. */
export default function AppleIcon() {
  return markImage(size.width, 16);
}
