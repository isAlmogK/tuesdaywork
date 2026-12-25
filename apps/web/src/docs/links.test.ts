import { expect, test, vi } from "vitest";
import { withAllLinks } from "./links";

const id = (n: number) => `5f0c2b8e-0000-4000-8000-${String(n).padStart(12, "0")}`;
const body = (n: number) => Array.from({ length: n }, (_, i) => `[Item ${i}](tuesday://item/${id(i)})`).join(" ");
const link = (itemId: string) => ({ itemId, boardId: "b" });

test("links not looked up yet are fetched 100 at a time", async () => {
  const load = vi.fn(async (ids: string[]) => ids.map(link));
  const known = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [id(i), link(id(i))]));
  const all = await withAllLinks(body(250), known, load);
  expect(load.mock.calls.map(([ids]) => ids.length)).toEqual([100, 50]);
  expect(Object.keys(all)).toHaveLength(250);
});

test("nothing is fetched when every link is known, also one known to be gone", async () => {
  const load = vi.fn(async () => []);
  expect(await withAllLinks(body(2), { [id(0)]: link(id(0)), [id(1)]: null }, load)).toEqual({ [id(0)]: link(id(0)), [id(1)]: null });
  expect(load).not.toHaveBeenCalled();
});
