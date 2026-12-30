import { EventEmitter } from "node:events";
import type WebSocket from "ws";
import { describe, expect, it } from "vitest";
import { waitForWebSocketMessage } from "../src/api/websocket-handshake.js";
import { describeError } from "../src/utils/describe-error.js";

/** Build what Node throws when each address of a host refuses: the group has a code but no message. */
function refusedOnBoth(): AggregateError {
  const reasons = ["::1:8123", "127.0.0.1:8123"].map((address) => new Error(`connect ECONNREFUSED ${address}`));
  return Object.assign(new AggregateError(reasons), { code: "ECONNREFUSED" });
}

describe("describeError", () => {
  it.each([
    ["a plain error", new Error("broken"), "broken"],
    ["a refused host with two addresses", refusedOnBoth(), "connect ECONNREFUSED ::1:8123; connect ECONNREFUSED 127.0.0.1:8123"],
    ["the same reason twice", new AggregateError([new Error("offline"), new Error("offline")]), "offline"],
    ["an empty group", new AggregateError([]), "AggregateError"],
    ["an event with a message", { type: "error", message: "refused" }, "refused"],
    ["an event with an error", { type: "error", message: "", error: new Error("reset") }, "reset"],
    ["an event without a reason", { type: "error", error: null }, "error"],
    ["only a code", Object.assign(new Error(""), { code: "ECONNRESET" }), "ECONNRESET"],
    ["an empty object", {}, "Unknown error"],
    ["a text", "offline", "offline"],
    ["null", null, "null"],
  ])("names the reason of %s", (_name, error, expected) => {
    expect(describeError(error)).toBe(expected);
  });
});

describe("waitForWebSocketMessage", () => {
  it.each([["a group of refused addresses", refusedOnBoth(), "127.0.0.1:8123"], ["an event", { type: "error", message: "refused" }, "refused"]])("rejects with an Error that names the reason for %s", async (_name, failure, expected) => {
    const socket = new EventEmitter();
    const waiting = waitForWebSocketMessage(socket as unknown as WebSocket, 1_000);
    socket.emit("error", failure);
    const error = await waiting.catch((reason: unknown) => reason) as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(expected);
    expect(error.cause).toBe(failure);
  });
});
