import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";

test("SKILL.md is a Claude Code skill that covers the CLI and MCP", async () => {
  const text = await readFile(new URL("../SKILL.md", import.meta.url), "utf8");
  expect(text).toMatch(/^---\nname: tuesday\ndescription: .+\n---\n/);
  for (const phrase of ["tuesday login", "tuesday actions", "tuesday mcp", "claude mcp add", "confirm"]) expect(text).toContain(phrase);
});
