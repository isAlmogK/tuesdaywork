import { expect, test } from "vitest";
import {
  BEARER_HEADER, CLAUDE_CODE_LOGIN, CODEX_LOGIN, claudeCodeAddCommand, claudeCodeMcpJson, claudeMcpAddCommand, cliLoginCommand,
  codexAddCommand, codexConfigToml, cursorInstallLink, cursorMcpJson, mcpUrl, vscodeInstallLink, vscodeMcpJson,
} from "./snippets";

const APP = "https://tuesday.example.com/";
const URL_ = "https://tuesday.example.com/mcp";

test("token snippets for the token guide are unchanged", () => {
  expect(mcpUrl(APP)).toBe(URL_);
  expect(cliLoginCommand(APP, "tue_abc")).toBe("tuesday login --url https://tuesday.example.com --token tue_abc");
  expect(claudeMcpAddCommand(APP, "tue_abc")).toBe(`claude mcp add --transport http tuesday ${URL_} --header "Authorization: Bearer tue_abc"`);
  expect(JSON.parse(claudeCodeMcpJson(APP, "tue_abc"))).toEqual({
    mcpServers: { tuesday: { type: "http", url: URL_, headers: { Authorization: "Bearer tue_abc" } } },
  });
});

test("Claude Code adds Tuesday for every project and signs in with OAuth", () => {
  expect(claudeCodeAddCommand(APP)).toBe(`claude mcp add --transport http --scope user tuesday ${URL_}`);
  expect(CLAUDE_CODE_LOGIN).toBe("claude mcp login tuesday");
});

test("Cursor's install link carries the base64 server entry; its JSON uses url", () => {
  const link = new URL(cursorInstallLink(APP));
  expect(`${link.protocol}//${link.host}${link.pathname}`).toBe("cursor://anysphere.cursor-deeplink/mcp/install");
  expect(link.searchParams.get("name")).toBe("tuesday");
  expect(JSON.parse(atob(link.searchParams.get("config")!))).toEqual({ url: URL_ });
  expect(JSON.parse(cursorMcpJson(APP))).toEqual({ mcpServers: { tuesday: { url: URL_ } } });
});

test("VS Code's install link holds the named http server; its JSON uses servers", () => {
  const link = vscodeInstallLink(APP);
  expect(link.startsWith("vscode:mcp/install?")).toBe(true);
  expect(JSON.parse(decodeURIComponent(link.slice("vscode:mcp/install?".length)))).toEqual({ name: "tuesday", type: "http", url: URL_ });
  expect(JSON.parse(vscodeMcpJson(APP))).toEqual({ servers: { tuesday: { type: "http", url: URL_ } } });
});

test("Codex adds the URL and signs in", () => {
  expect(codexAddCommand(APP)).toBe(`codex mcp add tuesday --url ${URL_}`);
  expect(CODEX_LOGIN).toBe("codex mcp login tuesday");
  expect(codexConfigToml(APP)).toBe(`[mcp_servers.tuesday]\nurl = "${URL_}"`);
});

test("the bearer header shows the token format, not a real token", () => {
  expect(BEARER_HEADER).toBe("Authorization: Bearer tue_…");
});
