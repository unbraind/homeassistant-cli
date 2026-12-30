import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createNotifyCommand } from "../src/commands/notify.js";

const exitSpy = vi.spyOn(process, "exit").mockImplementation(() => undefined as never);

vi.mock("../src/config/loader.js", () => ({
  getConfig: vi.fn(() => ({
    url: "http://localhost:8123",
    token: "test-token",
    outputFormat: "json",
    timeout: 30000,
    readOnly: false,
  })),
}));

vi.mock("undici", () => ({
  request: vi.fn(),
}));

import { request } from "undici";

const mockRequest = request as ReturnType<typeof vi.fn>;

const mockResponse = (data: unknown, status = 200) => ({
  statusCode: status,
  body: {
    text: () => Promise.resolve(JSON.stringify(data)),
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
  },
});

function captureLog(fn: () => Promise<void>): Promise<string> {
  const output: string[] = [];
  const originalLog = console.log;
  console.log = (msg: string) => output.push(msg);
  return fn().then(() => {
    console.log = originalLog;
    return output.join("\n");
  });
}

describe("notify command", () => {
  beforeEach(() => {
    mockRequest.mockReset();
    exitSpy.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("sends a basic notification", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createNotifyCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(["mobile_app_phone", "-m", "Hello world"], { from: "user" })
    );

    expect(result).toContain("sent");
    expect(result).toContain("notify.mobile_app_phone");
    expect(result).toContain("Hello world");
  });

  it("sends a notification with title", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createNotifyCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(["mobile_app_phone", "-m", "Test message", "-t", "Alert"], { from: "user" })
    );

    expect(result).toContain("sent");
    expect(result).toContain("Test message");
  });

  it("sends a notification with target", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createNotifyCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(["email", "-m", "Check this", "--target", "user@example.com"], { from: "user" })
    );

    expect(result).toContain("sent");
    expect(result).toContain("notify.email");
  });

  it("sends a notification with JSON data", async () => {
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createNotifyCommand();
    const result = await captureLog(() =>
      cmd.parseAsync(
        ["mobile_app_phone", "-m", "Alert", "-d", '{"priority":"high"}'],
        { from: "user" }
      )
    );

    expect(result).toContain("sent");
    const callBody = JSON.parse((mockRequest.mock.calls[0]?.[1] as { body: string }).body);
    expect(callBody.data).toBeDefined();
  });

  it("fails on invalid JSON data", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(function () {});
    mockRequest.mockResolvedValueOnce(mockResponse({ context: { id: "ctx" } }));

    const cmd = createNotifyCommand();
    await cmd.parseAsync(
      ["mobile_app_phone", "-m", "Test", "-d", "not-json"],
      { from: "user" }
    );

    expect(errorSpy).toHaveBeenCalledWith("ERROR: Invalid JSON in --data");
    errorSpy.mockRestore();
  });

  /** Read method, path and body of each request. */
  const calls = () => mockRequest.mock.calls.map(([url, init]) => {
    const { method, body } = init as { method: string; body?: string };
    return { method, path: new URL(String(url)).pathname, body: body ? JSON.parse(body) as unknown : undefined };
  });
  const states = [{ entity_id: "notify.phone" }, { entity_id: "light.kitchen" }, { entity_id: "notify.display" }];
  const services = [{ domain: "light", services: { turn_on: {} } }, { domain: "notify", services: { send_message: {}, mobile_app_phone: {}, email: {} } }];
  /** Answer by path, so that the order of parallel requests does not matter. */
  const answer = (routes: Record<string, unknown>) => mockRequest.mockImplementation(async (url: unknown) => {
    const path = new URL(String(url)).pathname;
    return path in routes ? mockResponse(routes[path]) : mockResponse({ message: "401: Unauthorized" }, 401);
  });

  it("sends to a notify entity through notify.send_message", async () => {
    answer({ "/api/states/notify.phone": states[0], "/api/services/notify/send_message": [] });
    const result = await captureLog(() => createNotifyCommand().parseAsync(["notify.phone", "-m", "Door open", "-t", "Alert"], { from: "user" }));
    expect(JSON.parse(result)).toEqual({ sent: true, entity_id: "notify.phone", message: "Door open" });
    expect(calls()).toEqual([
      { method: "GET", path: "/api/states/notify.phone", body: undefined },
      { method: "POST", path: "/api/services/notify/send_message", body: { entity_id: "notify.phone", message: "Door open", title: "Alert" } },
    ]);
  });

  it("leaves the title out when there is none", async () => {
    answer({ "/api/states/notify.phone": states[0], "/api/services/notify/send_message": [] });
    await captureLog(() => createNotifyCommand().parseAsync(["notify.phone", "-m", "Door open"], { from: "user" }));
    expect(calls()[1]?.body).toEqual({ entity_id: "notify.phone", message: "Door open" });
  });

  it("does not report an unknown entity as sent", async () => {
    mockRequest.mockResolvedValue(mockResponse({ message: "Entity not found." }, 404));
    await expect(createNotifyCommand().parseAsync(["notify.nobody", "-m", "Hello"], { from: "user" })).rejects.toThrow("404");
    expect(calls().every(({ method }) => method === "GET")).toBe(true);
  });

  it.each([
    [["notify.phone", "-m", "Hi", "--target", "a"], "--target and --data belong to notify services"],
    [["notify.phone", "-m", "Hi", "-d", "{}"], "--target and --data belong to notify services"],
    [["notify.phone"], "'-m, --message <message>' not specified"],
    [["-m", "Hi"], "hassio notify --list"],
  ])("refuses %j without a request", async (argv, reason) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(function () {});
    await createNotifyCommand().parseAsync(argv, { from: "user" });
    expect(String(errorSpy.mock.calls[0]?.[0])).toContain(reason);
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(mockRequest).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("lists entities and services", async () => {
    answer({ "/api/states": states, "/api/services": services });
    const result = await captureLog(() => createNotifyCommand().parseAsync(["--list"], { from: "user" }));
    expect(JSON.parse(result)).toEqual({ entities: ["notify.display", "notify.phone"], services: ["email", "mobile_app_phone"] });
  });

  it("lists nothing when Home Assistant has no notify service", async () => {
    answer({ "/api/states": [], "/api/services": [] });
    expect(JSON.parse(await captureLog(() => createNotifyCommand().parseAsync(["--list"], { from: "user" })))).toEqual({ entities: [], services: [] });
  });

  it.each([
    ["mobile_app_phone", { "/api/states": states, "/api/services": services }, "hassio notify notify.phone -m <message>"],
    ["email", { "/api/states": states, "/api/services": services }, "hassio notify --list"],
    ["email", { "/api/states": [], "/api/services": services }, undefined],
    ["email", {}, undefined],
  ])("keeps the error of a refused service %s and hints at entities if there are any", async (service, routes, hint) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(function () {});
    answer(routes);
    await expect(createNotifyCommand().parseAsync([service, "-m", "Hi"], { from: "user" })).rejects.toThrow("401");
    if (hint) expect(String(errorSpy.mock.calls[0]?.[0])).toContain(hint);
    else expect(errorSpy).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
