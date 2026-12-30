/**
 * Provides shared command helpers behavior for the Home Assistant CLI runtime.
 */
import type { Command } from "commander";
import { HomeAssistantClient } from "../api/index.js";
import { HomeAssistantWebSocketClient } from "../api/websocket.js";
import { getConfig } from "../config/index.js";
import { formatOutput } from "../formatters/index.js";
import type { Config, OutputFormat } from "../types/index.js";

export type GlobalOptions = {
  url?: string;
  token?: string;
  format?: OutputFormat;
  timeout?: number;
  readOnly?: boolean | string;
  config?: string;
};

export type BoundedListOptions = {
  all?: boolean;
  count?: boolean;
  limit?: string;
};

/**
 * Resolves CLI global options into a typed Config and output format.
 * Calls getConfig once and returns both the full config (for client construction)
 * and the resolved output format, eliminating the need for separate getClient/getFormat helpers.
 */
export function resolveCommandOptions(options: GlobalOptions): { config: Config; format: OutputFormat } {
  const config = getConfig(options);
  return { config, format: config.outputFormat };
}

/** Resolves the global options of a running command and opens a REST client with them. */
export function openCommandClient(command: Command): { client: HomeAssistantClient; config: Config; format: OutputFormat } {
  const { config, format } = resolveCommandOptions(command.optsWithGlobals());
  return { client: new HomeAssistantClient(config), config, format };
}

/**
 * Parses a string limit value into a positive integer, or returns undefined.
 * Throws if the value is not a valid positive integer.
 */
export function parseLimit(value?: string): number | undefined {
  if (!value) {
    return undefined;
  }

  const limit = Number(value);
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(limit)) {
    throw new Error(`Invalid limit '${value}'. Must be a positive integer.`);
  }

  return limit;
}

/** Format deterministic rows with count metadata and an optional positive bound. */
export function formatBoundedRows(
  rows: Record<string, unknown>[],
  options: BoundedListOptions,
  collectionKey: string,
): Record<string, unknown> {
  if (options.count) return { count: rows.length };
  const limit = options.all ? undefined : parseLimit(options.limit);
  const visible = limit === undefined ? rows : rows.slice(0, limit);
  return {
    count: rows.length,
    returned_count: visible.length,
    truncated: visible.length < rows.length,
    [collectionKey]: visible,
  };
}

/** Execute a typed WebSocket request, format its normalized result, and always close the client. */
export async function callWebsocketAndOutput(
  command: Command,
  type: string,
  payload: Record<string, unknown> | undefined,
  normalize: (result: unknown) => Record<string, unknown>,
): Promise<void> {
  const { config, format } = resolveCommandOptions(command.optsWithGlobals());
  const client = new HomeAssistantWebSocketClient(config);
  try {
    console.log(formatOutput(normalize(await client.call(type, payload)), format));
  } finally {
    await client.close();
  }
}

const GLOBAL_FLAGS_HELP = `
Global flags:
  -u, --url <url>          Home Assistant URL (or HASSIO_URL)
  -t, --token <token>      Long-lived access token (or HASSIO_TOKEN)
  -f, --format <format>    Output format: toon|json|json-compact|yaml|table|markdown
      --timeout <ms>       Request timeout in milliseconds (or HASSIO_TIMEOUT)
      --read-only          Block all state-changing API calls (or HASSIO_READONLY=true)
  -c, --config <path>      Path to settings file (or HASSIO_CONFIG)
`;

/** Describe the global flags for one command. A flag that the command uses itself is global only before the command. */
function globalFlagsHelp(command: Command): string {
  const taken = new Set(command.options.flatMap(({ short, long }) => [short, long]));
  return GLOBAL_FLAGS_HELP.split("\n").map((line) => {
    const short = /^ {2}(-\w), /.exec(line)?.[1];
    const long = /--[\w-]+/.exec(line)?.[0];
    if (long && taken.has(long)) return `${line}; before the command`;
    return short && taken.has(short) ? line.replace(`${short}, `, "    ") : line;
  }).join("\n");
}

/** Add the global flags to the help of every command. */
export function attachGlobalFlagsHelp(program: Command): void {
  const stack: Command[] = [program];

  while (stack.length > 0) {
    // The non-empty stack condition guarantees pop returns a command.
    const command = stack.pop() as Command;

    if (command.parent) {
      command.addHelpText("after", globalFlagsHelp(command));
    }

    for (const child of command.commands) {
      stack.push(child);
    }
  }
}
