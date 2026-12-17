import { CliError } from "./errors.ts";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A flag value is JSON when it parses (numbers, true, arrays, objects), otherwise a plain string. */
function parseValue(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Reads `--key value`, `--key=value` and `--json '{...}'` into one input object. */
export function parseFlags(args: string[]): Record<string, unknown> {
  const input: Record<string, unknown> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith("--") || arg.length === 2) throw new CliError(`Unexpected argument "${arg}". Use --key value or --json '{...}'.`);
    const eq = arg.indexOf("=");
    const key = eq > 0 ? arg.slice(2, eq) : arg.slice(2);
    const raw = eq > 0 ? arg.slice(eq + 1) : args[++i];
    if (raw === undefined) throw new CliError(`Missing a value for --${key}`);
    if (key === "json") {
      const parsed = parseValue(raw);
      if (!isObject(parsed)) throw new CliError("--json must be a JSON object, for example --json '{\"itemId\": \"...\"}'");
      Object.assign(input, parsed);
    } else {
      input[key] = parseValue(raw);
    }
  }
  return input;
}
