import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeHomeAssistant } from "./helpers/fake-home-assistant.js";

describe("exit codes of a question", () => {
  let home: FakeHomeAssistant;
  let url: string;
  let directory: string;

  beforeEach(async () => {
    home = new FakeHomeAssistant();
    url = await home.start();
    directory = await mkdtemp(join(tmpdir(), "ha-question-test-"));
  });

  afterEach(async () => {
    await home.stop();
    await rm(directory, { recursive: true, force: true });
  });

  /** Ask through the real CLI against the fake server. */
  const ask = (wait: string, onStart: (kill: (signal: NodeJS.Signals) => void) => void = () => undefined) =>
    new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
      const child = spawn(process.execPath, [
        "--import", "tsx", "src/cli.ts", "notify", "mobile_app_phone", "-m", "Merge now?", "--button", "Yes", "--wait", wait,
        "--url", url, "--config", join(directory, "settings.json"), "--format", "json-compact",
      ], { env: { ...process.env, HOME: directory, HASSIO_TOKEN: "test-token", HASSIO_CLI_SKIP_AUTO_RUN: "0", NO_PROXY: "*", no_proxy: "*" } });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk: Buffer) => { stdout += chunk.toString(); });
      child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
      child.on("close", (code) => resolve({ code, stdout, stderr }));
      onStart((signal) => child.kill(signal));
    });
  const result = (answered: boolean, answer: string | null) =>
    `${JSON.stringify({ sent: true, service: "notify.mobile_app_phone", answered, answer, reply_text: null })}\n`;

  it("is 0 for an answer", async () => {
    home.onNotify = ({ data }) => { if (data.actions) home.tap({ action: data.actions[0]?.action }); };
    expect(await ask("1m")).toEqual({ code: 0, stdout: result(true, "Yes"), stderr: "" });
    expect(home.log.at(-1)).toBe("clear");
  }, 15_000);

  it("is 6 when no answer came in time", async () => {
    expect(await ask("1s")).toEqual({ code: 6, stdout: result(false, null), stderr: "" });
    expect(home.log.at(-1)).toBe("clear");
  }, 15_000);

  it("is 1 when the connection was lost", async () => {
    home.onNotify = ({ data }) => { if (data.actions) home.drop(); };
    const { code, stdout, stderr } = await ask("1m");
    expect({ code, stdout }).toEqual({ code: 1, stdout: "" });
    expect(stderr).toContain("Error: Lost the connection to Home Assistant while waiting");
  }, 15_000);

  it("is 130 after Ctrl+C", async () => {
    const asked = ask("1m", (kill) => { home.onNotify = ({ data }) => { if (data.actions) setTimeout(() => kill("SIGINT"), 50); }; });
    expect(await asked).toEqual({ code: 130, stdout: "", stderr: "Interrupted before an answer came\n" });
    expect(home.log.at(-1)).toBe("clear");
  }, 15_000);
});
