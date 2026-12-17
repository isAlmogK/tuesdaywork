import { expect, test } from "vitest";
import { readFormData } from "./upload";

const form = (file?: File) => {
  const f = new FormData();
  if (file) f.set("file", file);
  f.set("folderId", "abc");
  return f;
};
const post = (body: FormData | string) => new Request("http://localhost/api/files", { method: "POST", body });

test("a body without Content-Length is cut off once it passes the limit", async () => {
  const multipart = new Response(form(new File(["x".repeat(200 * 1024)], "big.txt")));
  const bytes = new Uint8Array(await multipart.arrayBuffer());
  let sent = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (sent >= bytes.length) return controller.close();
      const chunk = bytes.subarray(sent, sent + 8 * 1024);
      sent += chunk.byteLength;
      controller.enqueue(chunk);
    },
  });
  // Chunked: the request says nothing about its size.
  const request = new Request("http://localhost/api/files", {
    method: "POST", body, duplex: "half", headers: { "content-type": multipart.headers.get("content-type")! },
  } as RequestInit);
  expect(request.headers.get("content-length")).toBeNull();
  const tooBig = { ok: false as const, code: "invalid" as const, message: "too big" };
  expect(await readFormData(request, 1024, { tooBig, unreadable: { ...tooBig, message: "unreadable" } })).toBe(tooBig);
  expect(sent).toBeLessThan(200 * 1024);
});


test("readFormData reads any multipart form and refuses one over its limit", async () => {
  const failures = { tooBig: { ok: false as const, code: "invalid" as const, message: "too big" }, unreadable: { ok: false as const, code: "invalid" as const, message: "unreadable" } };
  const answers = new FormData();
  answers.set("q_name", "Acme");
  answers.append("q_docs", new File(["hello"], "a.txt"));
  const res = await readFormData(post(answers), 1024, failures);
  if (!res.ok) throw new Error(res.message);
  expect(res.form.get("q_name")).toBe("Acme");
  expect((res.form.get("q_docs") as File).name).toBe("a.txt");
  expect(await readFormData(post(form(new File(["x".repeat(2000)], "big.txt"))), 1024, failures)).toMatchObject({ message: "too big" });
  expect(await readFormData(post("plain text"), 1024, failures)).toMatchObject({ message: "unreadable" });
});
