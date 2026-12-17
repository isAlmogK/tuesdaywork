import { TuesdayError } from "@tuesday/core/errors";
import { parseFlags } from "./args.ts";
import { createRestClient } from "./client.ts";
import { defaultConfigDir, loadConfig, saveConfig } from "./config.ts";
import { CliError } from "./errors.ts";
import { serveMcp } from "./mcp.ts";

export interface CliIO {
  fetch: typeof fetch;
  env: NodeJS.ProcessEnv;
  configDir: string;
  stdout(text: string): void;
  stderr(text: string): void;
}

export const USAGE = `tuesday: use Tuesday from the terminal

  tuesday login --url <base url> --token <tue_...>   save the server and a personal token
  tuesday actions                                   list every action
  tuesday <action> [--json '{...}'] [--key value]   run an action and print its JSON output
  tuesday mcp                                       run a stdio MCP server (for Claude Code and other agents)

Examples:
  tuesday workspaces.list
  tuesday items.update --itemId 6f1c... --json '{"values": {"<column id>": "<label id>"}}'
`;

export function defaultIO(): CliIO {
  return {
    fetch: globalThis.fetch,
    env: process.env,
    configDir: defaultConfigDir(process.env),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  };
}

function formatError(err: unknown): string {
  if (err instanceof TuesdayError) {
    const details = err.details === undefined ? "" : `\n${JSON.stringify(err.details, null, 2)}`;
    return `${err.code}: ${err.message}${details}\n`;
  }
  if (err instanceof CliError) return `${err.message}\n`;
  return `error: ${err instanceof Error ? err.message : String(err)}\n`;
}

async function login(args: string[], io: CliIO): Promise<number> {
  const flags = parseFlags(args);
  const url = typeof flags.url === "string" ? flags.url : "";
  const token = typeof flags.token === "string" ? flags.token : "";
  if (!/^https?:\/\//.test(url)) throw new CliError("--url must be the Tuesday base URL, for example https://tuesday.example.com");
  if (!token.startsWith("tue_")) throw new CliError("--token must be a personal token that starts with tue_");
  const { protocol, hostname } = new URL(url);
  if (protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(hostname)) {
    io.stderr("Warning: http:// sends your token unencrypted. Use https:// unless you trust the whole network.\n");
  }
  const path = await saveConfig(io.configDir, { url: url.replace(/\/+$/, ""), token });
  io.stdout(`Saved to ${path}. Try: tuesday workspaces.list\n`);
  return 0;
}

/** Runs the CLI and returns the exit code: 0 ok, 1 failed, 2 usage. */
export async function main(argv: string[], io: CliIO = defaultIO()): Promise<number> {
  const [command, ...rest] = argv;
  try {
    if (!command || command === "help" || command === "--help" || command === "-h") {
      io.stdout(USAGE);
      return command ? 0 : 2;
    }
    if (command === "login") return await login(rest, io);
    const config = await loadConfig(io.configDir, io.env);
    if (!config) {
      io.stderr("Not logged in. Run: tuesday login --url <url> --token tue_...\n");
      return 1;
    }
    const client = createRestClient(config, io.fetch);
    if (command === "actions") {
      for (const a of await client.actions()) io.stdout(`${a.name.padEnd(20)} ${a.kind.padEnd(11)} ${a.description}\n`);
      return 0;
    }
    if (command === "mcp") {
      await serveMcp(client);
      return 0;
    }
    if (!command.includes(".")) {
      io.stderr(`Unknown command "${command}".\n\n${USAGE}`);
      return 2;
    }
    io.stdout(`${JSON.stringify(await client.call(command, parseFlags(rest)), null, 2)}\n`);
    return 0;
  } catch (err) {
    io.stderr(formatError(err));
    return 1;
  }
}
