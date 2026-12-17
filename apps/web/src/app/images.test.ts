import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { OG_ALT } from "@/components/site/og-image";
import SiteCard from "./(site)/opengraph-image";
import SiteTwitterCard from "./(site)/twitter-image";
import VsCard, { generateImageMetadata as vsCardMetadata } from "./(site)/vs/[slug]/opengraph-image";
import VsTwitterCard from "./(site)/vs/[slug]/twitter-image";
import AppleIcon from "./apple-icon";
import FormCard from "./f/[token]/opengraph-image";
import FormTwitterCard from "./f/[token]/twitter-image";
import { GET as iconPng } from "./icons/[size]/route";

// The form cards read the form through lib/core; here a stub answers instead of the database.
const loadPublicForm = vi.hoisted(() => vi.fn());
vi.mock("@/lib/core", () => ({ loadPublicForm }));

// Smoke tests: each image route renders a PNG of its size. How they look is checked by eye on the dev server.
async function png(res: Response): Promise<{ width: number; height: number }> {
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("image/png");
  const bytes = new Uint8Array(await res.arrayBuffer());
  expect(String.fromCharCode(...bytes.slice(1, 4))).toBe("PNG");
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

const sized = (size: string) => ({ params: Promise.resolve({ size }) });
const slug = (s: string) => ({ params: Promise.resolve({ slug: s }) });

// The cards ask Google Fonts for Hanken Grotesk. Offline here: they fall back to the default font.
const realFetch = globalThis.fetch;
beforeEach(() => {
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).startsWith("https://fonts.") ? Promise.reject(new Error("offline")) : realFetch(input, init));
});
afterEach(() => { vi.unstubAllGlobals(); });

test("the Apple icon is a 180px PNG", async () => {
  expect(await png(AppleIcon())).toEqual({ width: 180, height: 180 });
});

test("the manifest's icons are 192px and 512px PNGs; other sizes are 404", async () => {
  expect(await png(await iconPng(new Request("http://localhost/icons/192"), sized("192")))).toEqual({ width: 192, height: 192 });
  expect(await png(await iconPng(new Request("http://localhost/icons/512"), sized("512")))).toEqual({ width: 512, height: 512 });
  expect((await iconPng(new Request("http://localhost/icons/64"), sized("64"))).status).toBe(404);
});

test("the site card and its Twitter twin are 1200x630 PNGs, alt led by the name", async () => {
  expect(await png(await SiteCard())).toEqual({ width: 1200, height: 630 });
  expect(await png(await SiteTwitterCard())).toEqual({ width: 1200, height: 630 });
  expect(OG_ALT.startsWith("Tuesday: ")).toBe(true);
});

test("each comparison page has a card with the page title as alt; an unknown slug has none", async () => {
  expect(vsCardMetadata({ params: { slug: "monday" } })).toEqual([
    { id: "card", alt: "Tuesday vs monday.com: an open-source alternative", size: { width: 1200, height: 630 }, contentType: "image/png" },
  ]);
  expect(vsCardMetadata({ params: { slug: "nope" } })).toEqual([]);
  expect(await png(await VsCard(slug("monday")))).toEqual({ width: 1200, height: 630 });
  expect(await png(await VsTwitterCard(slug("clickup")))).toEqual({ width: 1200, height: 630 });
  await expect(VsCard(slug("nope"))).rejects.toThrow();
});

test("a form link's card renders for a public form and for an unknown token, reading without a session", async () => {
  loadPublicForm.mockResolvedValueOnce({
    status: "ok",
    form: { token: "t".repeat(32), title: "Bug report", intro: "", access: "public", design: { accent: "teal", band: true }, questions: [], hidden: [] },
  });
  expect(await png(await FormCard({ params: Promise.resolve({ token: "t".repeat(32) }) }))).toEqual({ width: 1200, height: 630 });
  expect(loadPublicForm).toHaveBeenLastCalledWith("t".repeat(32), null);
  loadPublicForm.mockResolvedValueOnce({ status: "unavailable" });
  expect(await png(await FormTwitterCard({ params: Promise.resolve({ token: "nope" }) }))).toEqual({ width: 1200, height: 630 });
});
