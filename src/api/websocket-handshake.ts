/**
 * Reads one authentication frame and cleans up bounded handshake listeners.
 */
import type WebSocket from "ws";
import { describeError } from "../utils/describe-error.js";

const HANDSHAKE_TIMEOUT = "WebSocket handshake timed out";

/** Await the next frame without retaining timers or listeners after a failure. */
export async function waitForWebSocketMessage<T>(socket: WebSocket | null, timeout: number, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted();
  if (!socket) throw new Error("WebSocket not initialized");
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      socket.removeListener("message", onMessage);
      socket.removeListener("error", onSocketError);
      socket.removeListener("close", onClose);
      signal?.removeEventListener("abort", onAbort);
    };
    const onError = (error: Error) => { cleanup(); reject(error); };
    // The WebSocket transport's opening timer can fire before the authentication timer.
    const onSocketError = (error: unknown) => {
      const reason = describeError(error);
      if (reason === "Opening handshake has timed out") onError(new Error(HANDSHAKE_TIMEOUT, { cause: error }));
      else onError(error instanceof Error && error.message ? error : new Error(reason, { cause: error }));
    };
    const onAbort = () => onError(signal!.reason as Error);
    const onClose = () => onError(new Error("WebSocket closed during authentication"));
    const onMessage = (raw: WebSocket.RawData) => {
      cleanup();
      try {
        resolve(JSON.parse(raw.toString()) as T);
      } catch (error) {
        reject(error);
      }
    };
    const timer = setTimeout(() => onError(new Error(HANDSHAKE_TIMEOUT)), timeout);
    socket.once("message", onMessage);
    socket.once("error", onSocketError);
    socket.once("close", onClose);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
