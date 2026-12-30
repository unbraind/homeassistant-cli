import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTtsCommand, createSayCommand } from "../src/commands/tts.js";

const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

vi.mock("../src/config/loader.js", () => ({
  getConfig: vi.fn(() => ({
    url: "http://localhost:8123",
    token: "test-token",
    outputFormat: "json",
    timeout: 30000,
    readOnly: false,
  })),
}));

vi.mock("undici", () => ({
  request: vi.fn(),
}));

const mockCall = vi.fn();
const mockClose = vi.fn();

vi.mock("../src/api/websocket.js", () => ({
  HomeAssistantWebSocketClient: vi.fn().mockImplementation(function () {
    return { call: mockCall, close: mockClose };
  }),
}));

import { request } from "undici";

const mockRequest = request as ReturnType<typeof vi.fn>;

const mockResponse = (data: unknown, status = 200) => ({
  statusCode: status,
  body: {
    text: () => Promise.resolve(JSON.stringify(data)),
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
  },
});

function captureLog(fn: () => Promise<void>): Promise<string> {
  const output: string[] = [];
  const originalLog = console.log;
  console.log = (msg: string) => output.push(msg);
  return fn().then(() => {
    console.log = originalLog;
    return output.join("\n");
  });
}

const engines = [
  { engine_id: "tts.google_translate", supported_languages: ["en", "de"] },
  { engine_id: "tts.cloud", supported_languages: ["en"] },
];

describe("tts command", () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockCall.mockReset();
    mockCall.mockResolvedValue({ providers: engines });
    mockClose.mockReset().mockResolvedValue(undefined);
    exitSpy.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it.each(["--engines", "--list-engines"])("lists TTS engines with %s", async (flag) => {
    mockCall.mockResolvedValueOnce({ providers: engines });
    const result = await captureLog(() =>
      createTtsCommand().parseAsync([flag], { from: "user" })
    );
    expect(JSON.parse(result)).toEqual({ tts_engines: engines });
  });

  it("prints an empty list when Home Assistant has no TTS engines", async () => {
    mockCall.mockResolvedValueOnce({ providers: [] });
    const result = await captureLog(() =>
      createTtsCommand().parseAsync(["--engines"], { from: "user" })
    );
    expect(JSON.parse(result)).toEqual({ tts_engines: [] });
  });

  it("fails without output when the engines cannot be read", async () => {
    mockCall.mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await expect(createTtsCommand().parseAsync(["--engines"], { from: "user" }))
        .rejects.toThrow("connect ECONNREFUSED");
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it("clears TTS cache with --clear-cache", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createTtsCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(["--clear-cache"], { from: "user" })
    );

    expect(result).toContain("success");
    expect(result).toContain("cleared");
  });

  it("gets TTS URL with --message and --engine", async () => {
    mockRequest.mockResolvedValueOnce(
      mockResponse({ url: "http://localhost:8123/tts/abc.mp3", path: "/tts/abc.mp3" })
    );

    const cmd = createTtsCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(["--message", "Hello world", "--engine", "tts.google_translate"], { from: "user" })
    );

    expect(result).toContain("url");
  });

  it("gets a localized TTS URL", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ url: "http://localhost/tts/de.mp3" }));
    await captureLog(() => createTtsCommand().parseAsync([
      "--message", "Hallo", "--engine", "tts.cloud", "--language", "de",
    ], { from: "user" }));
    const body = JSON.parse((mockRequest.mock.calls[0]?.[1] as { body: string }).body);
    expect(body.language).toBe("de");
  });

  it("speaks through player with --message and --player", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createTtsCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(
        ["--message", "Hello", "--player", "media_player.living_room"],
        { from: "user" }
      )
    );

    expect(result).toContain("success");
    expect(result).toContain("media_player.living_room");
  });

  it("speaks with engine and language options", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createTtsCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(
        ["--message", "Hallo", "--player", "media_player.living_room", "--engine", "tts.cloud", "--language", "de"],
        { from: "user" }
      )
    );

    // Should succeed and report the player entity
    expect(result).toContain("media_player.living_room");
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it("shows help when no TTS operation is supplied", async () => {
    await createTtsCommand().parseAsync([], { from: "user" });
    expect(exitSpy).toHaveBeenCalled();
  });
});

describe("say command", () => {
  beforeEach(() => {
    mockRequest.mockReset();
    mockCall.mockReset().mockResolvedValue({ providers: engines });
    mockClose.mockReset().mockResolvedValue(undefined);
    exitSpy.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("speaks a message through a player", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createSayCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(
        ["Good morning", "--player", "media_player.kitchen"],
        { from: "user" }
      )
    );

    expect(result).toContain("success");
    expect(result).toContain("media_player.kitchen");
  });

  it("speaks in the asked language and names the engine", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse([]));
    const result = await captureLog(() => createSayCommand().parseAsync(["Guten Morgen", "-p", "media_player.kitchen", "-l", "de"], { from: "user" }));
    expect(result).toContain("\"engine\": \"tts.google_translate\"");
    expect(JSON.parse((mockRequest.mock.calls[0]?.[1] as { body: string }).body)).toEqual({
      entity_id: "tts.google_translate", media_player_entity_id: "media_player.kitchen", message: "Guten Morgen", language: "de",
    });
  });

  it("passes engine to say command", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createSayCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(
        ["Hello", "--player", "media_player.kitchen", "--engine", "tts.cloud"],
        { from: "user" }
      )
    );

    // Should succeed even with engine option
    expect(result).toContain("media_player.kitchen");
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});
