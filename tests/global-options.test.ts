import type { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env["HASSIO_CLI_SKIP_AUTO_RUN"] = "1";
});
vi.mock("undici", () => ({ request: vi.fn() }));

import { request } from "undici";
import { createProgram, getConfigPathFromArgv } from "../src/cli.js";
import { splitGlobalOptions } from "../src/utils/global-options.js";

const mockRequest = request as ReturnType<typeof vi.fn>;

/** Every option of a command that a global option also claims, with the path of the command. */
function clashes(program: Command): { path: string[]; flag: string }[] {
  const global = new Set(program.options.flatMap(({ short, long }) => [short, long]));
  const found: { path: string[]; flag: string }[] = [];
  const queue = program.commands.map((command) => ({ command, path: [command.name()] }));
  for (const { command, path } of queue) {
    for (const flag of command.options.flatMap(({ short, long }) => [short, long])) {
      if (flag && global.has(flag)) found.push({ path, flag });
    }
    queue.push(...command.commands.map((child) => ({ command: child, path: [...path, child.name()] })));
  }
  return found;
}

describe("splitGlobalOptions", () => {
  it.each([
    ["before the command", ["-t", "secret", "--format", "json", "states", "list"], ["-t", "secret", "--format", "json"], ["states", "list"]],
    ["after the command", ["states", "light.kitchen", "--format=json", "-tsecret", "--read-only"], ["--format=json", "-tsecret", "--read-only"], ["states", "light.kitchen"]],
    ["a title and not the token", ["-t", "secret", "notify", "phone", "-t", "Title", "-m", "Text", "-f", "json"], ["-t", "secret", "-f", "json"], ["notify", "phone", "-t", "Title", "-m", "Text"]],
    ["a value that looks like an option", ["notify", "phone", "-m", "-f", "--url", "http://ha"], ["--url", "http://ha"], ["notify", "phone", "-m", "-f"]],
    ["a message and not the config file", ["notifications", "-c", "Text", "--config", "file.json"], ["--config", "file.json"], ["notifications", "-c", "Text"]],
    ["an operand with the name of a subcommand", ["settings", "other", "set", "--read-only"], ["--read-only"], ["settings", "other", "set"]],
    ["a switch with letters attached, which is no global option", ["states", "-Vx"], [], ["states", "-Vx"]],
    ["everything after --", ["states", "--", "-t", "x"], [], ["states", "--", "-t", "x"]],
    ["unknown options and a missing value", ["states", "--unknown", "-x", "-", "--token"], ["--token"], ["states", "--unknown", "-x", "-"]],
  ])("keeps %s", (_name, args, global, rest) => {
    expect(splitGlobalOptions(createProgram(), args)).toEqual({ global, rest });
  });

  it("leaves an optional value alone when the next word is an option", () => {
    const program = createProgram().option("--trace [level]");
    expect(splitGlobalOptions(program, ["states", "--trace", "2", "x"])).toEqual({ global: ["--trace", "2"], rest: ["states", "x"] });
    expect(splitGlobalOptions(program, ["states", "--trace", "--all"])).toEqual({ global: ["--trace"], rest: ["states", "--all"] });
  });

  it("gives every command the options that it shares with the CLI", () => {
    const found = clashes(createProgram());
    expect(found).toContainEqual({ path: ["notify"], flag: "-t" });
    for (const { path, flag } of found) {
      expect(splitGlobalOptions(createProgram(), [...path, flag, "value"]), `${path.join(" ")} ${flag}`).toEqual({ global: [], rest: [...path, flag, "value"] });
    }
  });
});

describe("options of a command that the CLI also has", () => {
  beforeEach(() => {
    vi.stubEnv("HASSIO_URL", "http://localhost:8123");
    vi.stubEnv("HASSIO_TOKEN", "configured");
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    mockRequest.mockReset();
    mockRequest.mockResolvedValue({ statusCode: 200, body: { text: async () => "[]", arrayBuffer: async () => new ArrayBuffer(0) } });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    [["notify", "phone", "-m", "Text", "-t", "Title"], "/api/services/notify/phone", { message: "Text", title: "Title" }],
    [["notifications", "-c", "Text", "-t", "Title"], "/api/services/persistent_notification/create", { message: "Text", title: "Title" }],
  ])("sends the title of %j as the title and keeps the token", async (args, path, body) => {
    await createProgram().parseAsync(["node", "hassio", ...args]);
    const [url, init] = mockRequest.mock.calls[0] as [string, { body: string; headers: Record<string, string> }];
    expect(new URL(String(url)).pathname).toBe(path);
    expect(JSON.parse(init.body)).toEqual(body);
    expect(Object.values(init.headers)).toContain("Bearer configured");
    expect(JSON.stringify(init)).not.toContain("Bearer Title");
  });

  it("does not take a message for the config file", () => {
    expect(getConfigPathFromArgv(["node", "hassio", "notifications", "-c", "Text"])).toBeUndefined();
    expect(getConfigPathFromArgv(["node", "hassio", "states", "-cfile.json"])).toBe("file.json");
    expect(getConfigPathFromArgv(["node", "hassio", "states", "-t", "x", "-c", "file.json"])).toBe("file.json");
  });

  it("names a shared short flag in the help of the command only once", () => {
    const program = createProgram();
    /** Render the help of one command with the text added after it. */
    const help = (name: string, child?: string) => {
      const command = program.commands.find((candidate) => candidate.name() === name) as Command;
      const target = child ? command.commands.find((candidate) => candidate.name() === child) as Command : command;
      let text = "";
      target.configureOutput({ writeOut: (part) => { text += part; } }).outputHelp();
      return text;
    };
    expect(help("notify").match(/^ +-t, /gm)).toHaveLength(1);
    expect(help("notify")).toContain("--token <token>");
    expect(help("settings", "set")).toMatch(/--read-only +Block all.*; before the command/);
    expect(help("states")).toContain("-t, --token <token>");
  });
});
