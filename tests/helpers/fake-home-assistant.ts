import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

export interface NotifyCall {
  service: string;
  message: string;
  title?: string;
  target?: string[];
  data: { tag: string; sticky?: string; actions?: { action: string; title: string; behavior?: string }[] };
}

/** A local Home Assistant with the REST notify services and the WebSocket event subscription. */
export class FakeHomeAssistant {
  /** What reached the server, in order: the subscription and each notify call. */
  readonly log: string[] = [];
  readonly notifications: NotifyCall[] = [];
  /** Runs after a notification was accepted, before its caller gets the response. */
  onNotify: (call: NotifyCall) => void = () => undefined;
  /** Status of the answer to a notify call. */
  status: (call: NotifyCall) => number = () => 200;
  /** Reject the subscription as Home Assistant does for a user who is not an administrator. */
  refuseSubscription = false;
  /** Stop answering pings, as a connection does whose network is gone. */
  silent = false;
  private readonly server: Server;
  private readonly sockets: WebSocketServer;
  private subscription: { socket: WebSocket; id: number } | undefined;

  constructor() {
    this.server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => { body += chunk.toString(); });
      request.on("end", () => {
        if (request.method !== "POST") return void response.end("[]");
        const service = String(request.url).split("/").at(-1) as string;
        const call = { service, ...JSON.parse(body) as Omit<NotifyCall, "service"> };
        this.notifications.push(call);
        this.log.push(call.message === "clear_notification" ? "clear" : "notify");
        response.statusCode = this.status(call);
        if (response.statusCode === 200) this.onNotify(call);
        response.end("[]");
      });
    });
    this.sockets = new WebSocketServer({ server: this.server });
    this.sockets.on("connection", (socket) => {
      socket.send(JSON.stringify({ type: "auth_required" }));
      socket.on("message", (raw) => this.answer(socket, JSON.parse(raw.toString()) as Record<string, unknown>));
    });
  }

  private answer(socket: WebSocket, message: Record<string, unknown>): void {
    const { id, type } = message as { id: number; type: string };
    if (type === "auth") return socket.send(JSON.stringify({ type: "auth_ok" }));
    if (type === "ping") return void (this.silent || socket.send(JSON.stringify({ id, type: "pong" })));
    if (type === "subscribe_events") {
      this.log.push(`subscribe ${String(message["event_type"])}`);
      if (this.refuseSubscription) {
        return socket.send(JSON.stringify({ id, type: "result", success: false, error: { code: "unauthorized" } }));
      }
      this.subscription = { socket, id };
    }
    socket.send(JSON.stringify({ id, type: "result", success: true, result: null }));
  }

  /** Send a mobile_app_notification_action event to the subscriber. */
  tap(data: unknown): void {
    const { socket, id } = this.subscription as { socket: WebSocket; id: number };
    socket.send(JSON.stringify({ id, type: "event", event: { event_type: "mobile_app_notification_action", data } }));
  }

  /** Cut the WebSocket connection without a closing handshake. */
  drop(): void {
    this.subscription?.socket.terminate();
  }

  async start(): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    for (const socket of this.sockets.clients) socket.terminate();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
}
