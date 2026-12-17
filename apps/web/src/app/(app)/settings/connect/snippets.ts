/**
 * Copy-paste setup for each app. Checked against each app's docs on 2026-11-15:
 * Claude Code (code.claude.com/docs/en/mcp), Cursor (cursor.com/docs/context/mcp/install-links),
 * VS Code (code.visualstudio.com/docs/agents/reference/mcp-configuration), Codex (learn.chatgpt.com/docs/extend/mcp).
 */
const base = (appUrl: string) => appUrl.replace(/\/+$/, "");

export function mcpUrl(appUrl: string): string {
  return `${base(appUrl)}/mcp`;
}

// With a token: shown once in the token guide.
export function cliLoginCommand(appUrl: string, token: string): string {
  return `tuesday login --url ${base(appUrl)} --token ${token}`;
}

export function claudeMcpAddCommand(appUrl: string, token: string): string {
  return `claude mcp add --transport http tuesday ${mcpUrl(appUrl)} --header "Authorization: Bearer ${token}"`;
}

/** The `.mcp.json` entry for Claude Code (project-scoped MCP config). */
export function claudeCodeMcpJson(appUrl: string, token: string): string {
  const config = { mcpServers: { tuesday: { type: "http", url: mcpUrl(appUrl), headers: { Authorization: `Bearer ${token}` } } } };
  return JSON.stringify(config, null, 2);
}

// OAuth: the guides. No token needed.
export function claudeCodeAddCommand(appUrl: string): string {
  return `claude mcp add --transport http --scope user tuesday ${mcpUrl(appUrl)}`;
}

export const CLAUDE_CODE_LOGIN = "claude mcp login tuesday";

/** Claude Code loads personal skills from ~/.claude/skills/<name>/SKILL.md. Run from a Tuesday checkout. */
export const SKILL_INSTALL = "mkdir -p ~/.claude/skills/tuesday && cp packages/cli/SKILL.md ~/.claude/skills/tuesday/SKILL.md";

export function cursorInstallLink(appUrl: string): string {
  const config = btoa(JSON.stringify({ url: mcpUrl(appUrl) }));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=tuesday&config=${encodeURIComponent(config)}`;
}

export function cursorMcpJson(appUrl: string): string {
  return JSON.stringify({ mcpServers: { tuesday: { url: mcpUrl(appUrl) } } }, null, 2);
}

export function vscodeInstallLink(appUrl: string): string {
  return `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: "tuesday", type: "http", url: mcpUrl(appUrl) }))}`;
}

export function vscodeMcpJson(appUrl: string): string {
  return JSON.stringify({ servers: { tuesday: { type: "http", url: mcpUrl(appUrl) } } }, null, 2);
}

export function codexAddCommand(appUrl: string): string {
  return `codex mcp add tuesday --url ${mcpUrl(appUrl)}`;
}

export const CODEX_LOGIN = "codex mcp login tuesday";

export function codexConfigToml(appUrl: string): string {
  return `[mcp_servers.tuesday]\nurl = "${mcpUrl(appUrl)}"`;
}

export const BEARER_HEADER = "Authorization: Bearer tue_…";
