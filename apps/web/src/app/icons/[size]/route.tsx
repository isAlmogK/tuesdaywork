import { markImage } from "@/components/site/mark-image";
import { ICON_SIZES } from "@/components/site/mark-shape";

// The manifest's PNG icons: /icons/192 and /icons/512, built once. Any other size is a 404.
export const dynamicParams = false;
export function generateStaticParams() {
  return ICON_SIZES.map((s) => ({ size: String(s) }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ size: string }> }) {
  const n = Number((await params).size);
  if (!(ICON_SIZES as readonly number[]).includes(n)) return new Response("Not found", { status: 404 });
  return markImage(n);
}
