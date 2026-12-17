import { type ActionInfo, describeActions } from "@tuesday/core";
import { expect, test } from "vitest";
import { createLlmsTxtHandler, llmsTxt } from "../src/llms.ts";

const infos: ActionInfo[] = [
  { name: "items.update", description: "Rename an item and/or set column values.", kind: "write", role: "member", inputSchema: { type: "object", properties: { itemId: {}, name: {}, values: {} }, required: ["itemId"] }, outputSchema: { type: "object" } },
  { name: "items.delete", description: "Delete an item. Ask the user to confirm first.", kind: "destructive", role: "member", inputSchema: { type: "object", properties: { itemId: {} }, required: ["itemId"] }, outputSchema: { type: "object" } },
  { name: "tokens.list", description: "List API tokens.", kind: "read", role: "admin", inputSchema: { type: "object", properties: {} }, outputSchema: { type: "object" } },
];

test("llms.txt explains how to connect and lists every action by group", () => {
  const text = llmsTxt("https://tuesday.example.com", infos);
  expect(text.startsWith("# Tuesday\n\n> ")).toBe(true);
  expect(text).toContain("https://tuesday.example.com/mcp");
  expect(text).toContain("POST https://tuesday.example.com/api/v1/actions/{name}");
  expect(text).toContain("### items");
  expect(text).toContain("- `items.update` (write): Rename an item and/or set column values. Input: itemId, name?, values?.");
  expect(text).toContain("- `items.delete` (destructive): Delete an item. Ask the user to confirm first. Input: itemId.");
  expect(text).toContain("- `tokens.list` (read, admin only): List API tokens. Input: none.");
});

test("llms.txt built from describeActions doesn't offer tokens.*, and says where to get a token", () => {
  const text = llmsTxt("https://tuesday.example.com", describeActions());
  expect(text).toContain("`items.update`");
  expect(text).not.toMatch(/tokens\.(create|list|revoke)/);
  expect(text).toContain("Settings → Connected apps");
  expect(text).toContain("402 plan_required");
});

test("the handler serves text with the request's origin", async () => {
  const res = await createLlmsTxtHandler({ describe: () => infos })(new Request("http://localhost:3000/llms.txt"));
  expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
  expect(await res.text()).toContain("http://localhost:3000/api/v1/actions");
});

test("an about paragraph becomes a section before Connect, and leaves the output unchanged when unset", () => {
  const plain = llmsTxt("https://tuesday.example.com", infos);
  expect(plain).not.toContain("## What Tuesday is");
  expect(llmsTxt("https://tuesday.example.com", infos, {})).toBe(plain);
  const text = llmsTxt("https://tuesday.example.com", infos, { about: "Tuesday is work management." });
  expect(text).toContain("## What Tuesday is\n\nTuesday is work management.\n\n## Connect");
  expect(text.indexOf("## What Tuesday is")).toBeLessThan(text.indexOf("## Connect"));
  expect(text.indexOf("> ")).toBeLessThan(text.indexOf("## What Tuesday is"));
});

test("the handler passes about through", async () => {
  const res = await createLlmsTxtHandler({ describe: () => infos, about: "About text." })(new Request("http://localhost:3000/llms.txt"));
  expect(await res.text()).toContain("## What Tuesday is\n\nAbout text.");
});
