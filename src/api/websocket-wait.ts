/**
 * Waits for one event on a confirmed subscription and tells a quiet connection from a lost one.
 */
import type WebSocket from "ws";
import type { EventBuffer } from "./websocket-protocol.js";

/** A connection that waits longer than this is checked with a ping. */
export const CONNECTION_CHECK_MS = 30_000;

/** One event to wait for, and what to do once Home Assistant reports it. */
export interface EventWait {
  eventType: string;
  /** Tells the wanted event from all others, which are ignored. */
  matches: (event: unknown) => boolean;
  /** Runs once after Home Assistant confirmed the subscription. The time to wait starts when it is done. */
  onSubscribed: () => Promise<void>;
  waitMs: number;
  /** Ends the wait early; its reason is the rejection. */
  signal: AbortSignal;
}

/** The part of a connected client that the wait needs. */
export interface OpenConnection {
  socket: WebSocket;
  eventBuffers: Map<number, EventBuffer>;
  nextId: () => number;
  send: (id: number, type: string, payload?: Record<string, unknown>) => Promise<unknown>;
}

/**
 * Subscribe and return the matching event, or undefined when none came in time.
 * Home Assistant answers a ping after the events before it, so only a ping answered after the deadline proves that
 * no event came. A connection that closes or does not answer rejects.
 */
export async function waitOnSubscription(connection: OpenConnection, wait: EventWait): Promise<unknown> {
  wait.signal.throwIfAborted();
  const { socket, eventBuffers, nextId, send } = connection;
  const id = nextId();
  const events: unknown[] = [];
  const found = new Promise<void>((finish) => {
    eventBuffers.set(id, { events, maxEvents: 1, matches: wait.matches, finish });
  });
  let stopWaiting!: (reason: unknown) => void;
  const ended = new Promise<never>((_resolve, reject) => { stopWaiting = reject; });
  ended.catch(() => undefined); // It may reject while onSubscribed still runs; the race below reports it.
  const onClose = () => stopWaiting(new Error("WebSocket connection closed"));
  const onAbort = () => stopWaiting(wait.signal.reason);
  let timer: NodeJS.Timeout | undefined;
  let waiting = true;

  const untilDeadline = async (deadline: number): Promise<void> => {
    let over = false;
    while (waiting && !over) {
      const pause = Math.min(Math.max(deadline - Date.now(), 0), CONNECTION_CHECK_MS);
      await new Promise<void>((resolve) => { timer = setTimeout(resolve, pause); });
      over = Date.now() >= deadline;
      await send(nextId(), "ping");
    }
  };

  socket.once("close", onClose);
  wait.signal.addEventListener("abort", onAbort, { once: true });
  try {
    await send(id, "subscribe_events", { event_type: wait.eventType });
    await wait.onSubscribed();
    await Promise.race([found, ended, untilDeadline(Date.now() + wait.waitMs)]);
    return events[0];
  } finally {
    waiting = false;
    clearTimeout(timer);
    socket.removeListener("close", onClose);
    wait.signal.removeEventListener("abort", onAbort);
    eventBuffers.delete(id);
  }
}
