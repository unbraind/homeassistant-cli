/**
 * Implements typed Home Assistant tts API transport operations.
 */
import type { Config } from "../types/options.js";
import { HomeAssistantClient } from "./client.js";
import { HomeAssistantWebSocketClient } from "./websocket.js";

/** One engine as `tts/engine/list` reports it. */
export interface HaTtsEngine {
  engine_id: string;
  /** Only legacy providers have a name; engines that are entities do not. */
  name?: string;
  supported_languages: string[] | null;
  /** Set when an entity of the same integration replaces this legacy provider. */
  deprecated?: boolean;
}

export class TtsApiClient extends HomeAssistantClient {
  private readonly config: Config;

  constructor(config: Config) {
    super(config);
    this.config = config;
  }

  /** List the engines through the WebSocket API; Home Assistant has no REST endpoint for them. */
  async getTtsEngines(): Promise<HaTtsEngine[]> {
    const websocket = new HomeAssistantWebSocketClient(this.config);
    try {
      const { providers } = await websocket.call("tts/engine/list") as { providers: HaTtsEngine[] };
      return providers;
    } finally {
      await websocket.close();
    }
  }

  /** Render a message and return the address of the sound file. */
  async getTtsUrl(
    engineId: string,
    message: string,
    options?: {
      language?: string;
      options?: Record<string, unknown>;
    }
  ): Promise<string> {
    const body: Record<string, unknown> = { engine_id: engineId, message };
    if (options?.language) body["language"] = options.language;
    if (options?.options) body["options"] = options.options;

    const result = await this.request<{ url: string; path: string }>("POST", "/tts_get_url", body);
    return result.url;
  }

  /**
   * Speak through a media player. The service `tts.speak` targets the engine and takes the player as data. Without an
   * engine the first one that knows the language is used, and the chosen one is returned.
   */
  async speak(
    mediaPlayerEntityId: string,
    message: string,
    options?: {
      engineId?: string;
      language?: string;
      cache?: boolean;
    }
  ): Promise<string> {
    const engineId = options?.engineId ?? await this.defaultEngine(options?.language);
    const data: Record<string, unknown> = {
      entity_id: engineId,
      media_player_entity_id: mediaPlayerEntityId,
      message,
    };
    if (options?.language) data["language"] = options.language;
    if (options?.cache !== undefined) data["cache"] = options.cache;

    await this.callService("tts", "speak", data);
    return engineId;
  }

  /** Pick the first engine entity that is not deprecated and knows the language, if one is asked for. */
  private async defaultEngine(language: string | undefined): Promise<string> {
    const base = language?.toLowerCase().split(/[-_]/)[0];
    const engine = (await this.getTtsEngines()).find((candidate) => candidate.engine_id.startsWith("tts.") && !candidate.deprecated
      && (base === undefined || candidate.supported_languages?.some((known) => known.toLowerCase().split(/[-_]/)[0] === base)));
    if (!engine) throw new Error(`No text-to-speech engine${language ? ` for the language ${language}` : ""} found. List them with: hassio tts --engines`);
    return engine.engine_id;
  }

  async clearTtsCache(): Promise<void> {
    await this.callService("tts", "clear_cache");
  }
}
