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

  async getTtsUrl(
    engineId: string,
    message: string,
    options?: {
      language?: string;
      options?: Record<string, unknown>;
    }
  ): Promise<string> {
    const body: Record<string, unknown> = { message };
    if (options?.language) body["language"] = options.language;
    if (options?.options) body["options"] = options.options;
    
    const result = await this.request<{ url: string; path: string }>(
      "POST",
      `/tts_get_url/${engineId}`,
      body
    );
    return result.url;
  }

  async speak(
    mediaPlayerEntityId: string,
    message: string,
    options?: {
      engineId?: string;
      language?: string;
      cache?: boolean;
    }
  ): Promise<void> {
    const data: Record<string, unknown> = {
      entity_id: mediaPlayerEntityId,
      message,
    };
    if (options?.cache !== undefined) data["cache"] = options.cache;
    
    await this.callService("tts", "speak", data);
  }

  async clearTtsCache(): Promise<void> {
    await this.callService("tts", "clear_cache");
  }
}
