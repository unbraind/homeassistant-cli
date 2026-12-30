import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocketServer } from "ws";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** Run the real `tts --engines` against a synthetic server with an isolated configuration. */
function runTtsEngines(url: string, configDirectory: string): Promise<{
  code: string | number;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve) => {
    execFile(process.execPath, [
      "--import", "tsx", "src/cli.ts", "tts", "--engines",
      "--url", url,
      "--config", join(configDirectory, "settings.json"),
      "--format", "json-compact", "--timeout", "1000",
    ], {
      env: {
        ...process.env,
        HOME: configDirectory,
        HASSIO_TOKEN: "synthetic-tts-token",
        HASSIO_CLI_SKIP_AUTO_RUN: "0",
        HASSIO_READONLY: "true",
        NO_PROXY: "*",
        no_proxy: "*",
      },
      timeout: 5000,
    }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }));
  });
}

describe("tts --engines against a WebSocket server", () => {
  let directory: string;
  let server: WebSocketServer;
  let url: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "ha-tts-cli-test-"));
    server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (typeof address === "string" || address === null) throw new Error("Expected test server port");
    url = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    for (const client of server.clients) client.terminate();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });

  /** Answer the login with one message and every later command with its result. */
  function serve(login: Record<string, unknown>, results: Record<string, unknown> = {}): void {
    server.on("connection", (socket) => {
      socket.on("message", (data) => {
        const message = JSON.parse(data.toString()) as { id?: number; type: string };
        socket.send(JSON.stringify(message.type === "auth" ? login : {
          id: message.id, type: "result", success: true, result: results[message.type] ?? null,
        }));
      });
      socket.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.0" }));
    });
  }

  it("prints the engines in read-only mode", async () => {
    const providers = [{ engine_id: "tts.example", supported_languages: ["en"] }];
    serve({ type: "auth_ok" }, { "tts/engine/list": { providers } });
    const result = await runTtsEngines(url, directory);
    expect(result).toMatchObject({ code: 0, stderr: "" });
    expect(JSON.parse(result.stdout)).toEqual({ tts_engines: providers });
  }, 10_000);

  it("exits 1 when the server refuses the token", async () => {
    serve({ type: "auth_invalid", message: "Invalid access token or password" });
    await expect(runTtsEngines(url, directory)).resolves.toEqual({
      code: 1, stdout: "", stderr: "Error: Invalid access token or password\n",
    });
  }, 10_000);

  it("exits 1 when the server is unreachable", async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const result = await runTtsEngines(url, directory);
    expect(result).toMatchObject({ code: 1, stdout: "" });
    expect(result.stderr).toContain("Error: connect ECONNREFUSED");
  }, 10_000);
});
