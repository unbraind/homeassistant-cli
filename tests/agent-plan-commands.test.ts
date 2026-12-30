import type { Command } from "commander";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env["HASSIO_CLI_SKIP_AUTO_RUN"] = "1";
});

import { createProgram } from "../src/cli.js";
import { buildAgentPlan, type CapabilityReportSnapshot } from "../src/commands/capabilities-agent-plan.js";

/** Say what the real command tree does not know about a command line, or nothing when it fits. */
function problemOf(line: string): string | undefined {
  const [, ...words] = line.match(/"[^"]*"|\S+/g) ?? [];
  let command: Command = createProgram();
  const known = [...command.options];
  let operands = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i] as string;
    if (word.startsWith("-")) {
      const option = known.find((candidate) => candidate.is(word));
      if (!option) return `unknown option ${word}`;
      if (option.required) i++;
      continue;
    }
    const next = operands === 0 ? command.commands.find((candidate) => candidate.name() === word || candidate.aliases().includes(word)) : undefined;
    if (next) {
      command = next;
      known.push(...next.options);
    } else if (++operands > command.registeredArguments.length && !command.registeredArguments.at(-1)?.variadic) {
      return `unexpected word ${word}`;
    }
  }
  return undefined;
}

describe("agent plan", () => {
  it("names only commands and options that exist", () => {
    const lines = (["available", "unavailable"] as const).flatMap((status) => {
      const probe = { status, endpoint: "/api/test" };
      const capabilities = { rest_api: probe, websocket: probe, config_entries: probe, supervisor: probe, conversation: probe, tts: probe };
      const plan = buildAgentPlan({ hints: [], capabilities } satisfies CapabilityReportSnapshot);
      return [...plan.recommended_commands, ...plan.avoid_commands];
    });
    expect(lines.length).toBeGreaterThan(10);
    expect(lines.map((line) => [line, problemOf(line)]).filter(([, problem]) => problem)).toEqual([]);
  });

  it("notices a command that does not exist", () => {
    expect(problemOf("hassio tts engines --format json")).toBe("unexpected word engines");
    expect(problemOf("hassio tts --voices")).toBe("unknown option --voices");
  });
});
