import { EventEmitter } from "node:events";
import type { ClientRequest } from "node:http";
import { Socket } from "node:net";
import { Duplex } from "node:stream";
import { finished } from "node:stream/promises";
import tls from "node:tls";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HttpsProxyAgent } from "https-proxy-agent";
import { websocketProxyAgent } from "../src/api/websocket-proxy.js";

const proxyVariables = [
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY",
  "http_proxy", "https_proxy", "all_proxy", "no_proxy",
];

beforeEach(() => {
  for (const key of proxyVariables) vi.stubEnv(key, "");
});
afterEach(() => vi.unstubAllEnvs());

describe("WebSocket environment proxy selection", () => {
  it("uses an explicit direct agent when no proxy is configured", () => {
    expect(websocketProxyAgent("ws://ha.example.test/api/websocket")).toBe(false);
    expect(websocketProxyAgent("wss://ha.example.test/api/websocket")).toBe(false);
  });

  it.each([
    ["HTTP_PROXY", "ws://ha.example.test/api/websocket"],
    ["HTTPS_PROXY", "wss://ha.example.test/api/websocket"],
    ["ALL_PROXY", "wss://ha.example.test/api/websocket"],
  ])("selects %s for %s without NODE_USE_ENV_PROXY", (key, target) => {
    vi.stubEnv("NODE_USE_ENV_PROXY", "0");
    vi.stubEnv(key, "http://proxy.example.test:8080");
    const agent = websocketProxyAgent(target);
    expect(agent).toBeInstanceOf(HttpsProxyAgent);
    expect((agent as HttpsProxyAgent<string>).proxy.href).toBe("http://proxy.example.test:8080/");
  });

  it("prefers lowercase variables and protocol-specific proxies", () => {
    vi.stubEnv("HTTPS_PROXY", "http://upper.example.test:8080");
    vi.stubEnv("https_proxy", "https://lower.example.test:8443");
    vi.stubEnv("ALL_PROXY", "http://fallback.example.test:8080");
    expect((websocketProxyAgent("wss://ha.example.test") as HttpsProxyAgent<string>).proxy.href)
      .toBe("https://lower.example.test:8443/");
  });

  it.each([
    ["ha.example.test", "wss://ha.example.test"],
    [".example.test", "ws://ha.example.test:8123"],
    ["*.example.test", "wss://ha.example.test:8123"],
    ["ha.example.test:443", "wss://ha.example.test"],
    ["ha.example.test:80", "ws://ha.example.test"],
    ["other.test, HA.EXAMPLE.TEST:8123", "ws://ha.example.test:8123"],
    ["[::1]:8123", "ws://[::1]:8123"],
    ["*", "wss://ha.example.test"],
  ])("bypasses proxy for NO_PROXY=%s and %s", (bypass, target) => {
    vi.stubEnv("ALL_PROXY", "http://proxy.example.test:8080");
    vi.stubEnv("NO_PROXY", bypass);
    expect(websocketProxyAgent(target)).toBe(false);
  });

  it("does not bypass different ports or hostname suffix lookalikes", () => {
    vi.stubEnv("ALL_PROXY", "http://proxy.example.test:8080");
    vi.stubEnv("NO_PROXY", "ha.example.test:8123,.example.test");
    expect(websocketProxyAgent("wss://notexample.test:8123")).toBeInstanceOf(HttpsProxyAgent);
    vi.stubEnv("NO_PROXY", "ha.example.test:8123");
    expect(websocketProxyAgent("wss://ha.example.test:443")).toBeInstanceOf(HttpsProxyAgent);
  });

  it("prefers lowercase no_proxy", () => {
    vi.stubEnv("HTTP_PROXY", "http://proxy.example.test:8080");
    vi.stubEnv("NO_PROXY", "other.test");
    vi.stubEnv("no_proxy", "ha.example.test");
    expect(websocketProxyAgent("ws://ha.example.test")).toBe(false);
  });

  it.each([
    ["user:p%40ss", "user:p@ss"],
    [":password", ":password"],
    ["user", "user:"],
  ])("keeps %s credentials out of agent diagnostics", (userinfo, decoded) => {
    vi.stubEnv("HTTPS_PROXY", `http://${userinfo}@proxy.example.test:8080`);
    const agent = websocketProxyAgent("wss://ha.example.test") as HttpsProxyAgent<string>;
    expect(agent.proxy.href).toBe("http://proxy.example.test:8080/");
    expect(agent.proxyHeaders).toEqual({ "Proxy-Authorization": `Basic ${Buffer.from(decoded).toString("base64")}` });
  });

  it.each(["http://user:secret@[invalid", "socks5://user:secret@proxy.test", "http://user:%ZZ@proxy.test"])(
    "rejects invalid proxy configuration without echoing it", (proxy) => {
      vi.stubEnv("HTTP_PROXY", proxy);
      expect(() => websocketProxyAgent("ws://ha.example.test"))
        .toThrow("Invalid WebSocket proxy configuration: expected an HTTP(S) proxy URL");
    },
  );
});

describe("WebSocket CONNECT tunnel handoff", () => {
  it.each([
    { host: "ha.example.test", servername: undefined, expectedServername: "ha.example.test" },
    { host: "127.0.0.1", servername: undefined, expectedServername: undefined },
    { host: "ha.example.test", servername: "override.example.test", expectedServername: "override.example.test" },
  ])("layers verified target TLS over a stream for $host (SNI $servername)", async ({
    host, servername, expectedServername,
  }) => {
    vi.stubEnv("HTTPS_PROXY", "https://127.0.0.1:8080");
    const agent = websocketProxyAgent("wss://ha.example.test") as HttpsProxyAgent<string>;
    const request = new EventEmitter() as ClientRequest;
    const tunnel = new Socket();
    const secure = new tls.TLSSocket();
    const connect = vi.spyOn(HttpsProxyAgent.prototype, "connect").mockImplementation(async (req) => {
      req.emit("proxyConnect", { statusCode: 200 });
      return tunnel;
    });
    const upgrade = vi.spyOn(tls, "connect").mockReturnValue(secure);

    try {
      const options = { host, port: 443, secureEndpoint: true, servername, rejectUnauthorized: true };
      await expect(agent.connect(request, options)).resolves.toBe(secure);
      expect(connect).toHaveBeenCalledWith(request, { ...options, secureEndpoint: false });
      expect(upgrade).toHaveBeenCalledWith(expect.objectContaining({
        host, servername: expectedServername, rejectUnauthorized: true, socket: expect.any(Duplex),
      }));
      expect(upgrade.mock.calls[0]?.[0]).not.toEqual(expect.objectContaining({ socket: expect.any(Socket) }));
      expect(request.listenerCount("proxyConnect")).toBe(0);
    } finally {
      const tlsOptions = upgrade.mock.calls[0]?.[0] as tls.ConnectionOptions | undefined;
      if (tlsOptions?.socket) {
        const closed = finished(tlsOptions.socket).catch(() => undefined);
        tlsOptions.socket.destroy();
        await closed;
      }
      upgrade.mockRestore();
      connect.mockRestore();
      agent.destroy();
      secure.destroy();
      tunnel.destroy();
    }
  });

  it.each([
    { statusCode: 200, secureEndpoint: false },
    { statusCode: 407, secureEndpoint: true },
  ])("preserves the agent response for CONNECT $statusCode (target TLS $secureEndpoint)", async ({
    statusCode, secureEndpoint,
  }) => {
    vi.stubEnv("ALL_PROXY", "https://127.0.0.1:8080");
    const agent = websocketProxyAgent("wss://ha.example.test") as HttpsProxyAgent<string>;
    const request = new EventEmitter() as ClientRequest;
    const socket = new Socket();
    const connect = vi.spyOn(HttpsProxyAgent.prototype, "connect").mockImplementation(async (req) => {
      req.emit("proxyConnect", { statusCode });
      return socket;
    });
    const upgrade = vi.spyOn(tls, "connect");

    try {
      await expect(agent.connect(request, { host: "ha.example.test", port: 443, secureEndpoint })).resolves.toBe(socket);
      expect(upgrade).not.toHaveBeenCalled();
      expect(request.listenerCount("proxyConnect")).toBe(0);
    } finally {
      upgrade.mockRestore();
      connect.mockRestore();
      agent.destroy();
      socket.destroy();
    }
  });
});
