import { expect, it, vi } from "vitest";

// Importing src/cli.js runs the CLI, which calls the star prompt during import. Vitest 5 clears mock
// call history before each test (clearMocks defaults to true), so record the calls in a plain array
// that survives the clear instead of reading them from a vi.fn().
const { promptCalls, originalArgv } = vi.hoisted(() => {
  delete process.env["HASSIO_CLI_SKIP_AUTO_RUN"];
  const originalArgv = process.argv;
  process.argv = ["node", "hassio", "settings", "path"];
  return { promptCalls: [] as unknown[][], originalArgv };
});
vi.mock("../src/utils/github-star.js", () => ({
  maybePromptToStarRepo: async (...args: unknown[]) => {
    promptCalls.push(args);
  },
}));
vi.spyOn(process, "exit").mockImplementation(() => undefined as never);
import "../src/cli.js";

it("executes the production entrypoint by default", async () => {
  await new Promise<void>((resolve) => setImmediate(resolve));
  // runCli prompts before Commander parses; the `settings path` handler prompts again afterwards.
  expect(promptCalls[0]).toStrictEqual([undefined]);
  process.argv = originalArgv;
});
