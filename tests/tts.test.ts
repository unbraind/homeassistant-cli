import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { TtsApiClient } from "../src/api/tts.js";

const mockResponse = (data: unknown, status = 200) => ({
  statusCode: status,
  body: {
    text: () => Promise.resolve(JSON.stringify(data)),
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
  },
});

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

describe("TtsApiClient", () => {
  let client: TtsApiClient;

  beforeEach(() => {
    client = new TtsApiClient({
      url: "http://localhost:8123",
      token: "test-token",
      outputFormat: "toon",
      timeout: 30000,
      readOnly: false,
    });
    mockRequest.mockReset();
    mockCall.mockReset();
    mockClose.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("getTtsEngines", () => {
    it("lists entity engines and legacy providers through the WebSocket API", async () => {
      const providers = [
        { engine_id: "tts.cloud", supported_languages: ["en"] },
        { engine_id: "example_legacy", name: "Example Legacy", supported_languages: ["de"], deprecated: true },
      ];
      mockCall.mockResolvedValueOnce({ providers });
      await expect(client.getTtsEngines()).resolves.toEqual(providers);
      expect(mockCall.mock.calls).toEqual([["tts/engine/list"]]);
      expect(mockClose).toHaveBeenCalledTimes(1);
      expect(mockRequest).not.toHaveBeenCalled();
    });

    it("passes a failed request on and closes the connection", async () => {
      const failure = new Error("WebSocket authentication failed");
      mockCall.mockRejectedValueOnce(failure);
      await expect(client.getTtsEngines()).rejects.toBe(failure);
      expect(mockClose).toHaveBeenCalledTimes(1);
    });
  });

  describe("getTtsUrl", () => {
    it("should get TTS URL", async () => {
      mockRequest.mockResolvedValueOnce(
        mockResponse({ url: "http://localhost:8123/tts/test.mp3", path: "/tts/test.mp3" })
      );
      const result = await client.getTtsUrl("tts.cloud", "Hello world");
      expect(result).toBe("http://localhost:8123/tts/test.mp3");
      expect(String(mockRequest.mock.calls[0]?.[0])).toMatch(/\/api\/tts_get_url$/);
      expect(JSON.parse((mockRequest.mock.calls[0]?.[1] as { body: string }).body)).toEqual({ engine_id: "tts.cloud", message: "Hello world" });
    });

    it("passes language and engine options", async () => {
      mockRequest.mockResolvedValueOnce(mockResponse({ url: "http://ha/voice.mp3", path: "/voice.mp3" }));
      await client.getTtsUrl("tts.cloud", "Hello", { language: "en", options: { voice: "Jenny" } });
      expect(mockRequest.mock.calls[0]?.[1]?.body).toContain('"language":"en"');
      expect(mockRequest.mock.calls[0]?.[1]?.body).toContain('"voice":"Jenny"');
    });
  });

  describe("speak", () => {
    const providers = [
      { engine_id: "old_engine", supported_languages: ["de"] },
      { engine_id: "tts.old", supported_languages: ["de"], deprecated: true },
      { engine_id: "tts.english", supported_languages: ["en-US"] },
      { engine_id: "tts.german", supported_languages: ["de-AT", "de-DE"] },
    ];
    /** Read the body of the service call. */
    const sent = () => JSON.parse((mockRequest.mock.calls[0]?.[1] as { body: string }).body) as Record<string, unknown>;

    it("targets the engine and names the player as data", async () => {
      mockRequest.mockResolvedValueOnce(mockResponse([]));
      expect(await client.speak("media_player.living_room", "Hello", { engineId: "tts.cloud", language: "en", cache: true })).toBe("tts.cloud");
      expect(String(mockRequest.mock.calls[0]?.[0])).toMatch(/\/api\/services\/tts\/speak$/);
      expect(sent()).toEqual({ entity_id: "tts.cloud", media_player_entity_id: "media_player.living_room", message: "Hello", language: "en", cache: true });
      expect(mockCall).not.toHaveBeenCalled();
    });

    it.each([[undefined, "tts.english"], ["de", "tts.german"], ["de-CH", "tts.german"]])("without an engine and with language %s it takes %s", async (language, engine) => {
      mockCall.mockResolvedValueOnce({ providers });
      mockRequest.mockResolvedValueOnce(mockResponse([]));
      expect(await client.speak("media_player.kitchen", "Hallo", language ? { language } : undefined)).toBe(engine);
      expect(sent()["entity_id"]).toBe(engine);
    });

    it("says so when no engine fits", async () => {
      mockCall.mockResolvedValueOnce({ providers });
      await expect(client.speak("media_player.kitchen", "Bonjour", { language: "fr" })).rejects.toThrow("for the language fr found");
      mockCall.mockResolvedValueOnce({ providers: [] });
      await expect(client.speak("media_player.kitchen", "Hello")).rejects.toThrow("No text-to-speech engine found");
      expect(mockRequest).not.toHaveBeenCalled();
    });
  });

  describe("clearTtsCache", () => {
    it("should call tts.clear_cache service", async () => {
      mockRequest.mockResolvedValueOnce(
        mockResponse({ context: { id: "123" } })
      );
      await client.clearTtsCache();
      expect(mockRequest).toHaveBeenCalledWith(
        expect.stringContaining("/services/tts/clear_cache"),
        expect.any(Object)
      );
    });
  });
});
