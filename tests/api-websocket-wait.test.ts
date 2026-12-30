import { EventEmitter } from "node:events";
import type WebSocket from "ws";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dispatchWebsocketMessage, type EventBuffer } from "../src/api/websocket-protocol.js";
import { CONNECTION_CHECK_MS, waitOnSubscription } from "../src/api/websocket-wait.js";

describe("waitOnSubscription()", () => {
  const socket = new EventEmitter();
  const eventBuffers = new Map<number, EventBuffer>();
  const send = vi.fn<(id: number, type: string, payload?: Record<string, unknown>) => Promise<unknown>>();
  const onSubscribed = vi.fn<() => Promise<void>>();
  let ids = 0;
  let abort: AbortController;

  const wait = (waitMs: number) => waitOnSubscription(
    { socket: socket as WebSocket, eventBuffers, nextId: () => ++ids, send },
    { eventType: "tap", matches: (event) => event === "mine", onSubscribed, waitMs, signal: abort.signal },
  );
  const deliver = (event: string) => {
    dispatchWebsocketMessage(JSON.stringify({ id: 1, type: "event", event }), new Map(), eventBuffers);
  };
  const pings = () => send.mock.calls.filter(([, type]) => type === "ping").length;

  beforeEach(() => {
    vi.useFakeTimers();
    ids = 0;
    abort = new AbortController();
    send.mockReset().mockResolvedValue(null);
    onSubscribed.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    expect(vi.getTimerCount()).toBe(0);
    expect(eventBuffers.size).toBe(0);
    expect(socket.listenerCount("close")).toBe(0);
    vi.useRealTimers();
  });

  it("checks the connection while it waits and once more after the deadline", async () => {
    const result = wait(2 * CONNECTION_CHECK_MS + 1000);
    await vi.advanceTimersByTimeAsync(CONNECTION_CHECK_MS - 1);
    expect(pings()).toBe(0);
    await vi.advanceTimersByTimeAsync(CONNECTION_CHECK_MS + 1);
    expect(pings()).toBe(2);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toBeUndefined();
    expect(send.mock.calls).toEqual([[1, "subscribe_events", { event_type: "tap" }], [2, "ping"], [3, "ping"], [4, "ping"]]);
  });

  it("does not run onSubscribed before Home Assistant confirmed the subscription", async () => {
    let confirm!: (value: unknown) => void;
    send.mockReturnValueOnce(new Promise((resolve) => { confirm = resolve; }));
    const result = wait(1000);
    await vi.advanceTimersByTimeAsync(5000);
    expect(onSubscribed).not.toHaveBeenCalled();
    confirm(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(onSubscribed).toHaveBeenCalledOnce();
    deliver("other");
    deliver("mine");
    deliver("mine");
    await expect(result).resolves.toBe("mine");
  });

  it("returns an event that arrives while the last check is still unanswered, and stops checking", async () => {
    let pong!: (value: unknown) => void;
    send.mockImplementation((_id, type) => type === "ping" ? new Promise((resolve) => { pong = resolve; }) : Promise.resolve(null));
    const result = wait(2 * CONNECTION_CHECK_MS);
    await vi.advanceTimersByTimeAsync(CONNECTION_CHECK_MS);
    deliver("mine");
    await expect(result).resolves.toBe("mine");
    pong(null);
    await vi.advanceTimersByTimeAsync(2 * CONNECTION_CHECK_MS);
    expect(pings()).toBe(1);
  });

  it.each([
    ["closes", () => { socket.emit("close"); }, "WebSocket connection closed"],
    ["is aborted", () => { abort.abort(new Error("stopped")); }, "stopped"],
  ])("rejects after onSubscribed is done when it %s meanwhile", async (_case, end, reason) => {
    let finish!: () => void;
    onSubscribed.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const settled = vi.fn();
    const result = wait(1000);
    result.catch(settled);
    await vi.advanceTimersByTimeAsync(0);
    end();
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).not.toHaveBeenCalled();
    finish();
    await expect(result).rejects.toThrow(reason);
  });

  it("rejects when a check is not answered", async () => {
    send.mockImplementation((_id, type) => type === "ping" ? Promise.reject(new Error("no pong")) : Promise.resolve(null));
    const result = expect(wait(1000)).rejects.toThrow("no pong");
    await vi.advanceTimersByTimeAsync(1000);
    await result;
  });

  it("does not subscribe when it is already aborted", async () => {
    abort.abort(new Error("stopped"));
    await expect(wait(1000)).rejects.toThrow("stopped");
    expect(send).not.toHaveBeenCalled();
  });
});
