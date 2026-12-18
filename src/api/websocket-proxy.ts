/**
 * Selects an explicit HTTP CONNECT agent for environment-proxied WebSockets.
 */
import type { ClientRequest } from "node:http";
import { isIP, type Socket } from "node:net";
import { Duplex } from "node:stream";
import tls from "node:tls";
import { HttpsProxyAgent } from "https-proxy-agent";
import { getProxyForUrl } from "proxy-from-env";

/** Cancel pending CONNECT sockets as well as sockets already owned by the agent. */
class WebSocketProxyAgent extends HttpsProxyAgent<string> {
  private readonly controller: AbortController;

  constructor(proxy: URL, headers: Record<string, string>) {
    const controller = new AbortController();
    super(proxy, { headers, signal: controller.signal });
    this.controller = controller;
  }

  /** Layer target TLS over the tunnel as a stream, keeping encrypted records out of HTTP's socket probe. */
  override async connect(
    request: ClientRequest, options: Parameters<HttpsProxyAgent<string>["connect"]>[1],
  ): Promise<Socket> {
    if (!options.secureEndpoint) return super.connect(request, options);

    let established = false;
    const onProxyConnect = ({ statusCode }: { statusCode: number }) => {
      established = statusCode === 200;
    };
    request.once("proxyConnect", onProxyConnect);
    try {
      const tunnel = await super.connect(request, { ...options, secureEndpoint: false });
      if (!established) return tunnel;

      // Node #68144 can mistake pending TLS records on a fresh CONNECT tunnel
      // for an unsolicited HTTP response. A Duplex has no raw TCP handle to probe.
      const { host, servername, ...tlsOptions } = options;
      return tls.connect({
        ...tlsOptions,
        host,
        servername: servername ?? (host && !isIP(host) ? host : undefined),
        socket: Duplex.from({ readable: tunnel, writable: tunnel }),
      });
    } finally {
      request.removeListener("proxyConnect", onProxyConnect);
    }
  }

  override destroy(): void {
    this.controller.abort();
    super.destroy();
  }
}

/** Honor HTTP(S)_PROXY, ALL_PROXY, and NO_PROXY without exposing proxy credentials. */
export function websocketProxyAgent(wsUrl: string): HttpsProxyAgent<string> | false {
  const target = new URL(wsUrl);
  target.protocol = target.protocol === "wss:" ? "https:" : "http:";
  const proxyUrl = getProxyForUrl(target.toString());
  if (!proxyUrl) return false;

  try {
    const proxy = new URL(proxyUrl);
    if (proxy.protocol !== "http:" && proxy.protocol !== "https:") {
      throw new Error("Unsupported proxy protocol");
    }
    const headers: Record<string, string> = {};
    if (proxy.username || proxy.password) {
      const credentials = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`;
      headers["Proxy-Authorization"] = `Basic ${Buffer.from(credentials).toString("base64")}`;
      // The agent's debug diagnostics include proxy.href. Keep credentials out of it.
      proxy.username = "";
      proxy.password = "";
    }
    return new WebSocketProxyAgent(proxy, headers);
  } catch {
    throw new Error("Invalid WebSocket proxy configuration: expected an HTTP(S) proxy URL");
  }
}
