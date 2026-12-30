/**
 * Defines internal Home Assistant WebSocket message and subscription contracts.
 */
export interface WsEnvelope {
  id?: number;
  type?: string;
  success?: boolean;
  error?: unknown;
  [key: string]: unknown;
}

export interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  timer: NodeJS.Timeout;
}

export interface EventBuffer {
  events: unknown[];
  maxEvents: number;
  /** Events it refuses are ignored and do not count. */
  matches?: (event: unknown) => boolean;
  finish: () => void;
}

export type WsSubscriptionType =
  | "condition_platforms/subscribe"
  | "subscribe_bootstrap_integrations"
  | "subscribe_condition"
  | "subscribe_entities"
  | "subscribe_events"
  | "subscribe_trigger"
  | "trigger_platforms/subscribe";

export interface WsConnectMessage {
  type: "auth_required" | "auth_ok" | "auth_invalid";
  message?: string;
}

/** Parse one ordinary or coalesced WebSocket frame without throwing. */
export function parseWebsocketMessage(raw: string): WsEnvelope | WsEnvelope[] | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (value): value is WsEnvelope => value !== null && typeof value === "object" && !Array.isArray(value),
      );
    }
    return parsed !== null && typeof parsed === "object" ? parsed as WsEnvelope : null;
  } catch {
    return null;
  }
}

/** Dispatch a parsed response only within the connection that received it. */
export function dispatchWebsocketMessage(
  raw: string, pendingCalls: Map<number, PendingCall>, eventBuffers: Map<number, EventBuffer>,
): void {
  const parsed = parseWebsocketMessage(raw);
  if (!parsed) return;
  const messages = Array.isArray(parsed) ? parsed : [parsed];

  for (const message of messages) {
    if (message.type === "event" && typeof message.id === "number") {
      const buffer = eventBuffers.get(message.id);
      if (buffer) {
        const event = message["event"] ?? message;
        if (buffer.events.length < buffer.maxEvents && (buffer.matches?.(event) ?? true)) {
          buffer.events.push(event);
          if (buffer.events.length === buffer.maxEvents) buffer.finish();
        }
        continue;
      }
    }

    if (typeof message.id !== "number") continue;
    const pending = pendingCalls.get(message.id);
    if (!pending) continue;
    clearTimeout(pending.timer);
    pendingCalls.delete(message.id);

    if (message.success === false) {
      pending.reject(new Error(
        typeof message.error === "string" ? message.error : JSON.stringify(message.error)
      ));
      continue;
    }

    if ("result" in message) {
      pending.resolve(message["result"]);
      continue;
    }

    pending.resolve(message);
  }
}

/** Settle and clear all outstanding calls when their connection is disposed. */
export function rejectWebsocketCalls(pending: Map<number, PendingCall>, error: Error): void {
  for (const call of pending.values()) {
    clearTimeout(call.timer);
    call.reject(error);
  }
  pending.clear();
}
