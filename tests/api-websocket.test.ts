import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "events";
import { HomeAssistantWebSocketClient } from "../src/api/websocket.js";
import { waitForWebSocketMessage } from "../src/api/websocket-handshake.js";
import type WebSocket from "ws";
import { parseWebsocketMessage } from "../src/api/websocket-protocol.js";
import type { Config } from "../src/types/options.js";

// ──────────────────────────────────────────────────────────────
// Fake WebSocket – EventEmitter that mimics the ws.WebSocket API
// ──────────────────────────────────────────────────────────────
class FakeWs extends EventEmitter {
  readyState: number;
  sentMessages: string[] = [];

  constructor(readyState = 1 /* OPEN */) {
    super();
    this.readyState = readyState;
  }

  send(data: string) {
    this.sentMessages.push(data);
  }

  close() {
    setImmediate(() => this.emit("close"));
  }
}

// ──────────────────────────────────────────────────────────────
// Configs
// ──────────────────────────────────────────────────────────────
const baseConfig: Config = {
  url: "http://localhost:8123",
  token: "test-token",
  outputFormat: "toon",
  timeout: 5000,
  readOnly: false,
};

const fastConfig: Config = { ...baseConfig, timeout: 100 };

// ──────────────────────────────────────────────────────────────
// Module-level ws mock.
// We use separate `wsHelpers` so setNextWs lives in the same
// closure as the factory implementation, avoiding any issues with
// vi.fn() property assignment.
// ──────────────────────────────────────────────────────────────
const { mockWsConstructor, wsHelpers } = vi.hoisted(() => {
  let nextWs: FakeWs | null = null;

  const ctor = vi.fn().mockImplementation(function () {
    if (!nextWs) throw new Error("WS-MOCK: setNextWs() was not called before connect()");
    const ws = nextWs;
    nextWs = null;
    return ws;
  });

  // Attach OPEN as direct property so WebSocket.OPEN === 1
  (ctor as unknown as { OPEN: number }).OPEN = 1;

  const helpers = {
    setNextWs(ws: FakeWs) { nextWs = ws; },
    clearNext() { nextWs = null; },
  };

  return { mockWsConstructor: ctor, wsHelpers: helpers };
});

vi.mock("ws", () => ({ default: mockWsConstructor }));

// ──────────────────────────────────────────────────────────────
// Helper – FakeWs whose auth handshake fires via setImmediate
// so events arrive AFTER connect() registers its handlers.
// ──────────────────────────────────────────────────────────────
function buildAuthWs(onReady?: (ws: FakeWs) => void): FakeWs {
  const ws = new FakeWs(1);
  const send = ws.send.bind(ws);
  ws.send = (data: string) => {
    send(data);
    const message = JSON.parse(data) as Record<string, unknown>;
    if (message["type"] === "supported_features") {
      setImmediate(() => ws.emit("message", Buffer.from(JSON.stringify({
        id: message["id"],
        type: "result",
        success: true,
        result: null,
      }))));
    }
  };
  setImmediate(() => {
    ws.emit("open");
    setImmediate(() => {
      ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok" })));
        if (onReady) onReady(ws);
      });
    });
  });
  return ws;
}

// ──────────────────────────────────────────────────────────────
// Types for private-member access
// ──────────────────────────────────────────────────────────────
type InternalClient = {
  socket: FakeWs | null;
  pending: Map<number, unknown>;
  eventBuffers: Map<number, { events: unknown[]; maxEvents: number; finish: () => void }>;
  sendAndWait: (id: number, type: string, payload?: Record<string, unknown>) => Promise<unknown>;
};

// ══════════════════════════════════════════════════════════════

describe("HomeAssistantWebSocketClient – constructor URL conversion", () => {
  it("converts http to ws://", () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    expect((client as unknown as { wsUrl: string }).wsUrl).toBe("ws://localhost:8123/api/websocket");
  });

  it("converts https to wss://", () => {
    const client = new HomeAssistantWebSocketClient({ ...baseConfig, url: "https://ha.example.com:8123" });
    expect((client as unknown as { wsUrl: string }).wsUrl).toBe("wss://ha.example.com:8123/api/websocket");
  });

  it("strips existing path and search params", () => {
    const client = new HomeAssistantWebSocketClient({ ...baseConfig, url: "http://localhost:8123/path?q=1" });
    expect((client as unknown as { wsUrl: string }).wsUrl).toBe("ws://localhost:8123/api/websocket");
  });
});

// ──────────────────────────────────────────────────────────────
describe("parseWebsocketMessage()", () => {
  it("returns null for invalid JSON", () => {
    expect(parseWebsocketMessage("not-json")).toBeNull();
  });

  it("returns parsed object for valid JSON", () => {
    expect(parseWebsocketMessage('{"type":"ping"}')).toEqual({ type: "ping" });
  });

  it("normalizes coalesced frames and discards invalid entries", () => {
    expect(parseWebsocketMessage('[{"id":2,"type":"pong"},null,7,[]]')).toEqual([
      { id: 2, type: "pong" },
    ]);
  });

  it("returns null for a valid JSON primitive", () => {
    expect(parseWebsocketMessage("7")).toBeNull();
  });

  it("parses empty object", () => {
    expect(parseWebsocketMessage("{}")).toEqual({});
  });
});

// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – close() without socket", () => {
  it("resolves immediately when socket is null", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.close()).resolves.toBeUndefined();
  });
});

// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – waitForMessage() error cases", () => {
  it("rejects when socket is null", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const ic = client as unknown as InternalClient;
    ic.socket = null;
    await expect(waitForWebSocketMessage(ic.socket as unknown as WebSocket, fastConfig.timeout)).rejects.toThrow("WebSocket not initialized");
  });

  it.each(["error", "close"])("cleans up a handshake interrupted by %s", async event => {
    const ws = new FakeWs(1);
    const result = waitForWebSocketMessage(ws as unknown as WebSocket, fastConfig.timeout);
    const rejection = expect(result).rejects.toThrow(event === "error" ? "ECONNRESET" : "closed during authentication");
    ws.emit(event, new Error("ECONNRESET"));
    await rejection;
    expect(ws.listenerCount("message")).toBe(0);
    expect(ws.listenerCount("error")).toBe(0);
    expect(ws.listenerCount("close")).toBe(0);
  });

  it("normalizes the transport timeout and retains its cause", async () => {
    const ws = new FakeWs(1);
    const cause = new Error("Opening handshake has timed out");
    const result = waitForWebSocketMessage(ws as unknown as WebSocket, fastConfig.timeout);
    ws.emit("error", cause);
    await expect(result).rejects.toMatchObject({ message: "WebSocket handshake timed out", cause });
    expect(ws.listenerCount("error")).toBe(0);
  });

  it("times out when no message arrives", async () => {
    const client = new HomeAssistantWebSocketClient(fastConfig);
    const ic = client as unknown as InternalClient;
    ic.socket = new FakeWs(1);
    await expect(waitForWebSocketMessage(ic.socket as unknown as WebSocket, fastConfig.timeout)).rejects.toThrow(/timed out/i);
  }, 5000);
});

// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – sendAndWait() error cases", () => {
  it("rejects when socket is null", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    (client as unknown as InternalClient).socket = null;
    await expect((client as unknown as InternalClient).sendAndWait(1, "ping")).rejects.toThrow("WebSocket not connected");
  });

  it("rejects when socket readyState is CLOSED", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    (client as unknown as InternalClient).socket = new FakeWs(3);
    await expect((client as unknown as InternalClient).sendAndWait(1, "ping")).rejects.toThrow("WebSocket not connected");
  });

  it("times out when socket is open but no reply arrives", async () => {
    const client = new HomeAssistantWebSocketClient(fastConfig);
    (client as unknown as InternalClient).socket = new FakeWs(1);
    await expect((client as unknown as InternalClient).sendAndWait(99, "ping")).rejects.toThrow(/timed out/i);
  }, 5000);
});

// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – connect()", () => {
  beforeEach(() => {
    mockWsConstructor.mockClear();
    wsHelpers.clearNext();
  });

  it("completes auth handshake and sends access_token", async () => {
    const ws = buildAuthWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await client.connect();

    const authMsg = ws.sentMessages
      .map(m => JSON.parse(m) as Record<string, unknown>)
      .find(m => m["type"] === "auth");
    expect(authMsg?.["access_token"]).toBe("test-token");
    expect(ws.sentMessages.map(m => JSON.parse(m) as Record<string, unknown>)).toContainEqual({
      id: 1,
      type: "supported_features",
      features: { coalesce_messages: 1 },
    });
    await client.close();
  });

  it("skips reconnect when socket is already OPEN", async () => {
    const ws = buildAuthWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await client.connect();

    const callsBefore = mockWsConstructor.mock.calls.length;
    await client.connect(); // second call — no-op
    expect(mockWsConstructor.mock.calls.length).toBe(callsBefore);
    await client.close();
  });

  it("rejects when auth_invalid is returned", async () => {
    const ws = new FakeWs(1);
    setImmediate(() => {
      ws.emit("open");
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
        setImmediate(() => {
          ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_invalid", message: "bad token" })));
        });
      });
    });
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.connect()).rejects.toThrow("bad token");
  });

  it("rejects with fallback error when auth_invalid has no message", async () => {
    const ws = new FakeWs(1);
    setImmediate(() => {
      ws.emit("open");
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
        setImmediate(() => {
          ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_invalid" })));
        });
      });
    });
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.connect()).rejects.toThrow("WebSocket authentication failed");
  });

  it("rejects when first message is not auth_required", async () => {
    const ws = new FakeWs(1);
    setImmediate(() => {
      ws.emit("open");
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ type: "unexpected_type" })));
      });
    });
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.connect()).rejects.toThrow("Unexpected WebSocket handshake response");
  });

  it("rejects when WebSocket emits an error event", async () => {
    const ws = new FakeWs(1);
    setImmediate(() => ws.emit("error", new Error("ECONNREFUSED")));
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.connect()).rejects.toThrow("ECONNREFUSED");
  });

  it("rejects malformed JSON during the authentication handshake", async () => {
    const ws = new FakeWs(1);
    setImmediate(() => {
      ws.emit("open");
      setImmediate(() => ws.emit("message", Buffer.from("not-json")));
    });
    wsHelpers.setNextWs(ws);
    await expect(new HomeAssistantWebSocketClient(baseConfig).connect()).rejects.toThrow();
  });

  it("resets the socket when feature negotiation fails so connect can retry", async () => {
    const ws = new FakeWs(1);
    const originalSend = ws.send.bind(ws);
    ws.send = (data: string) => {
      originalSend(data);
      const message = JSON.parse(data) as Record<string, unknown>;
      if (message["type"] === "supported_features") {
        setImmediate(() => ws.emit("message", Buffer.from(JSON.stringify({
          id: message["id"],
          type: "result",
          success: false,
          error: "unsupported",
        }))));
      }
    };
    setImmediate(() => {
      ws.emit("open");
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
        setImmediate(() => ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok" }))));
      });
    });
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await expect(client.connect()).rejects.toThrow("unsupported");
    expect((client as unknown as InternalClient).socket).toBeNull();

    wsHelpers.setNextWs(buildAuthWs());
    await expect(client.connect()).resolves.toBeUndefined();
    await client.close();
  });
});

// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – close() with socket", () => {
  beforeEach(() => {
    mockWsConstructor.mockClear();
    wsHelpers.clearNext();
  });

  it("nullifies socket and clears pending maps", async () => {
    const ws = buildAuthWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await client.connect();
    await client.close();

    const ic = client as unknown as InternalClient;
    expect(ic.socket).toBeNull();
    expect(ic.pending.size).toBe(0);
    expect(ic.eventBuffers.size).toBe(0);
  });

  it("resolves immediately on a second close call", async () => {
    const ws = buildAuthWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await client.connect();
    await client.close();
    await expect(client.close()).resolves.toBeUndefined();
  });

  it("uses the close timeout when the socket never emits close", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const ws = new FakeWs(1);
    ws.close = vi.fn();
    (client as unknown as InternalClient).socket = ws;
    const closing = client.close();
    await vi.advanceTimersByTimeAsync(250);
    await expect(closing).resolves.toBeUndefined();
    vi.useRealTimers();
  });
});

// ──────────────────────────────────────────────────────────────
// call() helpers
// ──────────────────────────────────────────────────────────────
async function connectedClient(): Promise<{ client: HomeAssistantWebSocketClient; ws: FakeWs }> {
  const ws = buildAuthWs();
  wsHelpers.setNextWs(ws);
  const client = new HomeAssistantWebSocketClient(baseConfig);
  await client.connect();
  return { client, ws };
}

function hookReply(ws: FakeWs, response: (id: number) => object) {
  const orig = ws.send.bind(ws);
  ws.send = (data: string) => {
    orig(data);
    const msg = JSON.parse(data) as Record<string, unknown>;
    if (msg["type"] !== "auth") {
      setImmediate(() => {
        ws.emit("message", Buffer.from(JSON.stringify({ id: msg["id"], ...response(msg["id"] as number) })));
      });
    }
  };
}

describe("HomeAssistantWebSocketClient – call()", () => {
  beforeEach(() => {
    mockWsConstructor.mockClear();
    wsHelpers.clearNext();
  });

  it("resolves with the result field on success", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: true, result: { count: 42 }, id }));
    expect(await client.call("config/entity_registry/list")).toEqual({ count: 42 });
    await client.close();
  });

  it("rejects pending calls on a late transport error without an unhandled event", async () => {
    const { client, ws } = await connectedClient();
    const call = client.call("ping");
    const rejection = expect(call).rejects.toThrow("connection lost");
    await new Promise(resolve => setImmediate(resolve));
    ws.emit("error", new Error("connection lost"));
    await rejection;
    expect((client as unknown as InternalClient).pending.size).toBe(0);
    await client.close();
  });

  it("resolves null result correctly", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: true, result: null, id }));
    expect(await client.call("ping")).toBeNull();
    await client.close();
  });

  it("rejects when server returns success:false with string error", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: false, error: "not_found", id }));
    await expect(client.call("bad/command")).rejects.toThrow("not_found");
  });

  it("rejects when server returns success:false with object error", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: false, error: { code: "err_code", message: "bad" }, id }));
    await expect(client.call("bad/command")).rejects.toThrow(/err_code/);
  });

  it("resolves with full response when no result field present", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: true, id })); // no "result" key
    const resp = await client.call("ping") as Record<string, unknown>;
    expect(resp["type"]).toBe("result");
    expect(resp["success"]).toBe(true);
    await client.close();
  });

  it("ignores messages with unknown pending IDs", async () => {
    const { client, ws } = await connectedClient();
    ws.emit("message", Buffer.from(JSON.stringify({ id: 9999, type: "result", success: true, result: null })));
    await client.close();
  });

  it("ignores malformed, id-less, and orphan event messages after connection", async () => {
    const { client, ws } = await connectedClient();
    ws.emit("message", Buffer.from("not-json"));
    ws.emit("message", Buffer.from(JSON.stringify({ type: "pong" })));
    ws.emit("message", Buffer.from(JSON.stringify({ id: 999, type: "event", event: { value: 1 } })));
    await client.close();
  });

  it("dispatches coalesced result frames to their pending calls", async () => {
    const { client, ws } = await connectedClient();
    const first = client.call("get_config");
    const second = client.call("get_services");
    await new Promise(r => setImmediate(r));
    const calls = ws.sentMessages
      .map(message => JSON.parse(message) as Record<string, unknown>)
      .filter(message => message["type"] === "get_config" || message["type"] === "get_services");
    ws.emit("message", Buffer.from(JSON.stringify(calls.map(message => ({
      id: message["id"],
      type: "result",
      success: true,
      result: message["type"],
    })))));
    await expect(first).resolves.toBe("get_config");
    await expect(second).resolves.toBe("get_services");
    await client.close();
  });

  it("forwards payload fields to the wire message", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({ type: "result", success: true, result: null, id }));
    await client.call("call_service", { domain: "light", service: "turn_on" });
    const callMsg = ws.sentMessages
      .map(m => JSON.parse(m) as Record<string, unknown>)
      .find(m => m["type"] === "call_service");
    expect(callMsg?.["domain"]).toBe("light");
    expect(callMsg?.["service"]).toBe("turn_on");
    await client.close();
  });

  it("executes a typed service action with data, target, and response fields", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({
      type: "result",
      success: true,
      result: {
        context: { id: "ctx", parent_id: null, user_id: "user" },
        response: { accepted: true },
      },
      id,
    }));
    await expect(client.callService({
      domain: "light",
      service: "turn_on",
      serviceData: { brightness: 128 },
      target: { entity_id: ["light.kitchen"] },
      returnResponse: true,
    })).resolves.toEqual({
      context: { id: "ctx", parent_id: null, user_id: "user" },
      response: { accepted: true },
    });
    const callMsg = ws.sentMessages
      .map(message => JSON.parse(message) as Record<string, unknown>)
      .find(message => message["type"] === "call_service");
    expect(callMsg).toEqual(expect.objectContaining({
      domain: "light",
      service: "turn_on",
      service_data: { brightness: 128 },
      target: { entity_id: ["light.kitchen"] },
      return_response: true,
    }));
    await client.close();
  });

  it("omits empty optional service action payload sections", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({
      type: "result",
      success: true,
      result: { context: { id: "ctx", parent_id: null, user_id: null }, response: null },
      id,
    }));
    await client.callService({
      domain: "homeassistant",
      service: "reload_all",
      serviceData: {},
      target: {},
      returnResponse: false,
    });
    const callMsg = ws.sentMessages
      .map(message => JSON.parse(message) as Record<string, unknown>)
      .find(message => message["type"] === "call_service");
    expect(callMsg).not.toHaveProperty("service_data");
    expect(callMsg).not.toHaveProperty("target");
    await client.close();
  });

  it("blocks typed service actions before connecting in read-only mode", async () => {
    const client = new HomeAssistantWebSocketClient({ ...baseConfig, readOnly: true });
    await expect(client.callService({
      domain: "light",
      service: "turn_on",
      returnResponse: false,
    })).rejects.toThrow("Read-only mode blocked WEBSOCKET");
    expect(mockWsConstructor).not.toHaveBeenCalled();
  });

  it("executes an action sequence with variables", async () => {
    const { client, ws } = await connectedClient();
    hookReply(ws, (id) => ({
      type: "result",
      success: true,
      result: { context: { id: "ctx" }, response: { value: 2 } },
      id,
    }));
    await expect(client.executeScript({
      sequence: [{ action: "input_number.set_value", data: { value: "{{ value }}" } }],
      variables: { value: 2 },
    })).resolves.toEqual({ context: { id: "ctx" }, response: { value: 2 } });
    const message = ws.sentMessages
      .map(entry => JSON.parse(entry) as Record<string, unknown>)
      .find(entry => entry["type"] === "execute_script");
    expect(message).toEqual(expect.objectContaining({
      sequence: [{ action: "input_number.set_value", data: { value: "{{ value }}" } }],
      variables: { value: 2 },
    }));
    await client.close();
  });

  it("omits absent sequence variables and blocks read-only execution before connecting", async () => {
    const writable = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(writable, "call").mockResolvedValue({ context: { id: "ctx" }, response: null });
    await writable.executeScript({ sequence: { action: "light.turn_on" } });
    expect(writable.call).toHaveBeenCalledWith("execute_script", {
      sequence: { action: "light.turn_on" },
    });

    const readOnly = new HomeAssistantWebSocketClient({ ...baseConfig, readOnly: true });
    await expect(readOnly.executeScript({
      sequence: { action: "light.turn_on" },
    })).rejects.toThrow("Read-only mode blocked WEBSOCKET");
    expect(mockWsConstructor).not.toHaveBeenCalled();
  });
});

// ──────────────────────────────────────────────────────────────
// subscribeEvents() – real timers with short waitMs
// ──────────────────────────────────────────────────────────────
describe("HomeAssistantWebSocketClient – subscribeEvents()", () => {
  beforeEach(() => {
    mockWsConstructor.mockClear();
    wsHelpers.clearNext();
  });

  async function setupSubscribedClient(opts?: {
    eventType?: string;
    maxEvents?: number;
    waitMs?: number;
  }): Promise<{
    client: HomeAssistantWebSocketClient;
    ws: FakeWs;
    promise: Promise<unknown[]>;
    deliverEvent: (event: unknown) => void;
  }> {
    let subscribeId: number | undefined;

    const ws = buildAuthWs((socket) => {
      const orig = socket.send.bind(socket);
      socket.send = (data: string) => {
        orig(data);
        const msg = JSON.parse(data) as Record<string, unknown>;
        if (msg["type"] === "subscribe_events") {
          subscribeId = msg["id"] as number;
          setImmediate(() => {
            socket.emit("message", Buffer.from(JSON.stringify({
              id: subscribeId, type: "result", success: true, result: null,
            })));
          });
        } else if (msg["type"] === "unsubscribe_events") {
          setImmediate(() => {
            socket.emit("message", Buffer.from(JSON.stringify({
              id: msg["id"], type: "result", success: true, result: null,
            })));
          });
        }
      };
    });

    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const promise = client.subscribeEvents(opts) as Promise<unknown[]>;

    // Yield several times to allow auth handshake + subscribe to complete
    for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));

    function deliverEvent(event: unknown) {
      ws.emit("message", Buffer.from(JSON.stringify({
        id: subscribeId, type: "event", event,
      })));
    }

    return { client, ws, promise, deliverEvent };
  }

  it("returns empty array when no events arrive within waitMs", async () => {
    const { promise } = await setupSubscribedClient({ maxEvents: 5, waitMs: 20 });
    const events = await promise;
    expect(events).toEqual([]);
  });

  it("collects events emitted during the wait window", async () => {
    const { deliverEvent, promise } = await setupSubscribedClient({ maxEvents: 10, waitMs: 50 });
    deliverEvent({ event_type: "state_changed", data: { n: 0 } });
    deliverEvent({ event_type: "state_changed", data: { n: 1 } });
    deliverEvent({ event_type: "state_changed", data: { n: 2 } });
    const events = await promise;
    expect(events).toHaveLength(3);
  });

  it("preserves the full event envelope when no event payload is present", async () => {
    const { ws, promise } = await setupSubscribedClient({ waitMs: 30 });
    const subscription = ws.sentMessages
      .map((message) => JSON.parse(message) as { id?: number; type?: string })
      .find((message) => message.type === "subscribe_events")?.id;
    ws.emit("message", Buffer.from(JSON.stringify({ id: subscription, type: "event" })));
    expect(await promise).toEqual([expect.objectContaining({ type: "event" })]);
  });

  it("caps returned events at maxEvents", async () => {
    const { client, deliverEvent, promise } = await setupSubscribedClient({ maxEvents: 3, waitMs: 50 });
    for (let i = 0; i < 10; i++) deliverEvent({ n: i });
    const buffers = (client as unknown as InternalClient).eventBuffers;
    expect([...buffers.values()][0]?.events).toHaveLength(3);
    const events = await promise;
    expect(events).toHaveLength(3);
  });

  it("includes event_type in subscribe message when eventType provided", async () => {
    const { ws, promise } = await setupSubscribedClient({ eventType: "state_changed", waitMs: 20 });
    await promise;
    const sub = ws.sentMessages
      .map(m => JSON.parse(m) as Record<string, unknown>)
      .find(m => m["type"] === "subscribe_events");
    expect(sub?.["event_type"]).toBe("state_changed");
  });

  it("omits event_type when no eventType option is given", async () => {
    const { ws, promise } = await setupSubscribedClient({ waitMs: 20 });
    await promise;
    const sub = ws.sentMessages
      .map(m => JSON.parse(m) as Record<string, unknown>)
      .find(m => m["type"] === "subscribe_events");
    expect(sub?.["event_type"]).toBeUndefined();
  });

  it("uses default maxEvents (10) when not specified", async () => {
    const { deliverEvent, promise } = await setupSubscribedClient({ waitMs: 20 });
    for (let i = 0; i < 15; i++) deliverEvent({ n: i });
    const events = await promise;
    expect(events.length).toBeLessThanOrEqual(10);
  });

  it("uses all subscription defaults when options are omitted", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    (client as unknown as InternalClient).sendAndWait = vi.fn(async () => null);
    vi.spyOn(client, "call").mockResolvedValue(null);
    const promise = client.subscribeEvents();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toEqual([]);
    vi.useRealTimers();
  });
});

describe("HomeAssistantWebSocketClient – subscribeTrigger()", () => {
  it("cleans the buffer and attempts unsubscribe when setup fails", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    (client as unknown as InternalClient).sendAndWait = vi.fn(async () => {
      throw new Error("setup failed");
    });
    const call = vi.spyOn(client, "call").mockRejectedValue(new Error("cleanup failed"));

    await expect(client.subscribeTrigger({
      trigger: { trigger: "event", event_type: "doorbell" },
      waitMs: 20,
      maxEvents: 2,
    })).rejects.toThrow("setup failed");
    expect(call).toHaveBeenCalledWith("unsubscribe_events", { subscription: 1 });
    expect((client as unknown as InternalClient).eventBuffers.size).toBe(0);
  });

  it("sends trigger variables and applies explicit collection bounds", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    const call = vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeTrigger({
      trigger: { trigger: "event", event_type: "doorbell" },
      variables: { source: "test" },
      waitMs: 20,
      maxEvents: 2,
    });
    await vi.advanceTimersByTimeAsync(20);

    await expect(promise).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_trigger", {
      trigger: { trigger: "event", event_type: "doorbell" },
      variables: { source: "test" },
    });
    expect(call).toHaveBeenCalledWith("unsubscribe_events", { subscription: 1 });
    vi.useRealTimers();
  });

  it("uses default bounds and omits absent variables", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeTrigger({
      trigger: [{ trigger: "event", event_type: "doorbell" }],
    });
    await vi.advanceTimersByTimeAsync(5000);

    await expect(promise).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_trigger", {
      trigger: [{ trigger: "event", event_type: "doorbell" }],
    });
    vi.useRealTimers();
  });
});

describe("HomeAssistantWebSocketClient – optimized subscriptions", () => {
  it("builds complete entity subscription filters and bounds", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeEntities({
      entityIds: ["light.kitchen"],
      includeDomains: ["light"],
      excludeEntityIds: ["light.hidden"],
      excludeDomains: ["sensor"],
      maxEvents: 3,
      waitMs: 20,
    });
    await vi.advanceTimersByTimeAsync(20);

    await expect(promise).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_entities", {
      entity_ids: ["light.kitchen"],
      include: { domains: ["light"] },
      exclude: { entities: ["light.hidden"], domains: ["sensor"] },
    });
    vi.useRealTimers();
  });

  it("uses entity subscription defaults without empty filters", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeEntities({});
    await vi.advanceTimersByTimeAsync(5000);

    await expect(promise).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_entities", {});
    vi.useRealTimers();
  });

  it.each(["trigger", "condition"] as const)("subscribes to %s platform catalogs", async (kind) => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeAutomationPlatforms({ kind, maxEvents: 2, waitMs: 20 });
    await vi.advanceTimersByTimeAsync(20);

    await expect(promise).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, `${kind}_platforms/subscribe`, undefined);
    vi.useRealTimers();
  });

  it("uses automation platform subscription defaults", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    (client as unknown as InternalClient).sendAndWait = vi.fn(async () => null);
    vi.spyOn(client, "call").mockResolvedValue(null);

    const promise = client.subscribeAutomationPlatforms({ kind: "trigger" });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(promise).resolves.toEqual([]);
    vi.useRealTimers();
  });

  it("subscribes to bootstrap integration snapshots with explicit and default bounds", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const explicit = client.subscribeBootstrapIntegrations({ maxEvents: 2, waitMs: 20 });
    await vi.advanceTimersByTimeAsync(20);
    await expect(explicit).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_bootstrap_integrations", undefined);

    const defaults = client.subscribeBootstrapIntegrations({});
    await vi.advanceTimersByTimeAsync(5000);
    await expect(defaults).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(2, "subscribe_bootstrap_integrations", undefined);
    vi.useRealTimers();
  });

  it("subscribes to condition changes with explicit and default bounds", async () => {
    vi.useFakeTimers();
    const client = new HomeAssistantWebSocketClient(baseConfig);
    vi.spyOn(client, "connect").mockResolvedValue(undefined);
    const sendAndWait = vi.fn(async () => null);
    (client as unknown as InternalClient).sendAndWait = sendAndWait;
    vi.spyOn(client, "call").mockResolvedValue(null);

    const explicit = client.subscribeCondition({
      condition: { condition: "template", value_template: "{{ true }}" },
      maxEvents: 2,
      waitMs: 20,
    });
    await vi.advanceTimersByTimeAsync(20);
    await expect(explicit).resolves.toEqual([]);
    expect(sendAndWait).toHaveBeenCalledWith(1, "subscribe_condition", {
      condition: { condition: "template", value_template: "{{ true }}" },
    });

    const defaults = client.subscribeCondition({ condition: { condition: "sun", after: "sunrise" } });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(defaults).resolves.toEqual([]);
    vi.useRealTimers();
  });
});

/** Let a connection continuation settle without an arbitrary sleep. */
async function nextTurn(): Promise<void> {
  await new Promise<void>(resolve => setImmediate(resolve));
}

/** Complete a manually controlled authentication and feature negotiation. */
async function authenticate(ws: FakeWs): Promise<void> {
  ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
  await nextTurn();
  ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok" })));
  await nextTurn();
  const feature = ws.sentMessages.map(value => JSON.parse(value)).find(message => message.type === "supported_features");
  ws.emit("message", Buffer.from(JSON.stringify({ id: feature.id, type: "result", success: true, result: null })));
  await nextTurn();
}

describe("WebSocket concurrent connection lifecycle", () => {
  beforeEach(() => { mockWsConstructor.mockClear(); wsHelpers.clearNext(); });

  it("coalesces concurrent connect calls", async () => {
    const ws = buildAuthWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await Promise.all([client.connect(), client.connect(), client.connect()]);
    expect(mockWsConstructor).toHaveBeenCalledTimes(1);
    expect(ws.sentMessages.map(value => JSON.parse(value)).filter(message => message.type === "auth")).toHaveLength(1);
    await client.close();
  });

  it("does not send calls on an OPEN but unauthenticated socket", async () => {
    const ws = new FakeWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const connecting = client.connect();
    await nextTurn();
    const call = client.call("ping");
    await nextTurn();
    expect(ws.sentMessages).toEqual([]);
    await authenticate(ws);
    await connecting;
    const ping = ws.sentMessages.map(value => JSON.parse(value)).find(message => message.type === "ping");
    expect(ping).toBeDefined();
    ws.emit("message", Buffer.from(JSON.stringify({ id: ping.id, type: "result", result: "pong" })));
    await expect(call).resolves.toBe("pong");
    expect(mockWsConstructor).toHaveBeenCalledTimes(1);
    await client.close();
  });

  it("shares authentication failure and permits a fresh retry", async () => {
    const ws = new FakeWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const outcomes = Promise.allSettled([client.connect(), client.connect()]);
    await nextTurn();
    ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
    await nextTurn();
    ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_invalid", message: "denied" })));
    expect(await outcomes).toEqual([
      { status: "rejected", reason: new Error("denied") }, { status: "rejected", reason: new Error("denied") },
    ]);
    wsHelpers.setNextWs(buildAuthWs());
    await client.connect();
    expect(mockWsConstructor).toHaveBeenCalledTimes(2);
    await client.close();
  });

  it.each(["greeting", "authentication", "features"])("cancels %s, coalesces close, and queues a safe reconnect", async stage => {
    const ws = new FakeWs();
    ws.close = vi.fn();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const outcome = client.connect().catch(error => error);
    await nextTurn();
    if (stage !== "greeting") {
      ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
      await nextTurn();
    }
    if (stage === "features") {
      ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok" })));
      await nextTurn();
    }
    const closing = Promise.all([client.close(), client.close()]);
    const fresh = new FakeWs();
    wsHelpers.setNextWs(fresh);
    const reconnecting = client.connect();
    await nextTurn();
    expect(mockWsConstructor).toHaveBeenCalledTimes(1);
    expect(ws.close).toHaveBeenCalledTimes(1);
    ws.emit("close");
    await closing;
    expect(await outcome).toEqual(new Error("WebSocket connection closed"));
    await nextTurn();
    await authenticate(fresh);
    await reconnecting;
    expect((client as unknown as InternalClient).socket).toBe(fresh);
    expect(mockWsConstructor).toHaveBeenCalledTimes(2);
    await client.close();
  });

  it.each(["auth_required", "auth_ok", "supported_features"])("cancels when close races a just-received %s frame", async stage => {
    const ws = new FakeWs();
    wsHelpers.setNextWs(ws);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const outcome = client.connect().catch(error => error);
    await nextTurn();
    if (stage !== "auth_required") {
      ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_required" })));
      await nextTurn();
    }
    if (stage === "supported_features") {
      ws.emit("message", Buffer.from(JSON.stringify({ type: "auth_ok" })));
      await nextTurn();
      const feature = ws.sentMessages.map(value => JSON.parse(value)).find(message => message.type === stage);
      ws.emit("message", Buffer.from(JSON.stringify({ id: feature.id, type: "result", success: true, result: null })));
    } else {
      ws.emit("message", Buffer.from(JSON.stringify({ type: stage })));
    }
    await client.close();
    expect(await outcome).toEqual(new Error("WebSocket connection closed"));
    expect((client as unknown as InternalClient).socket).toBeNull();
    expect((client as unknown as InternalClient).pending.size).toBe(0);
  });

  it("cancels a connection before its socket is created", async () => {
    const client = new HomeAssistantWebSocketClient(baseConfig);
    const outcome = client.connect().catch(error => error);
    await client.close();
    expect(await outcome).toEqual(new Error("WebSocket connection closed"));
    expect(mockWsConstructor).not.toHaveBeenCalled();
    wsHelpers.setNextWs(buildAuthWs());
    await client.connect();
    await client.close();
  });

  it("ignores stale messages and errors after disposing a previous connection", async () => {
    const old = buildAuthWs();
    wsHelpers.setNextWs(old);
    const client = new HomeAssistantWebSocketClient(baseConfig);
    await client.connect();
    old.readyState = 3;
    const close = vi.spyOn(old, "close");
    const fresh = buildAuthWs();
    wsHelpers.setNextWs(fresh);
    await client.connect();
    expect(close).toHaveBeenCalledTimes(1);
    let settled = false;
    const call = client.call("ping").then(value => { settled = true; return value; });
    await nextTurn();
    const ping = fresh.sentMessages.map(value => JSON.parse(value)).find(message => message.type === "ping");
    old.emit("error", new Error("obsolete connection error"));
    old.emit("message", Buffer.from(JSON.stringify({ id: ping.id, type: "result", result: "stale" })));
    await nextTurn();
    expect(settled).toBe(false);
    fresh.emit("message", Buffer.from(JSON.stringify({ id: ping.id, type: "result", result: "current" })));
    await expect(call).resolves.toBe("current");
    await client.close();
  });
});
