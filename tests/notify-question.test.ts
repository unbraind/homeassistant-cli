import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNotifyCommand } from "../src/commands/notify.js";
import { getConfig } from "../src/config/loader.js";
import { FakeHomeAssistant, type NotifyCall } from "./helpers/fake-home-assistant.js";

vi.mock("../src/config/loader.js", () => ({ getConfig: vi.fn() }));

const ASK = ["mobile_app_phone", "-t", "Release", "-m", "Merge now?", "--button", "Yes", "--button", "No"];
const SENT = { sent: true, service: "notify.mobile_app_phone" };

describe("notify questions", () => {
  let home: FakeHomeAssistant;
  let url: string;
  const log = vi.spyOn(console, "log");
  const error = vi.spyOn(console, "error");
  const exit = vi.spyOn(process, "exit");

  const configure = (url: string, { timeout = 5000, readOnly = false } = {}) => vi.mocked(getConfig).mockReturnValue({
    url, token: "test-token", outputFormat: "json", timeout, readOnly,
  });
  const run = (...argv: string[]) => createNotifyCommand().parseAsync(argv, { from: "user" });
  const output = () => log.mock.calls.map(([text]) => JSON.parse(String(text)) as unknown);
  const actionNamed = (call: NotifyCall, title: string) => call.data.actions?.find((action) => action.title === title)?.action;

  beforeEach(async () => {
    log.mockReset();
    error.mockReset();
    exit.mockReset().mockImplementation(() => undefined as never);
    home = new FakeHomeAssistant();
    url = await home.start();
    configure(url);
  });

  afterEach(async () => {
    process.exitCode = undefined;
    await home.stop();
  });

  it("subscribes, asks, reports the button and clears the notification", async () => {
    // The answer comes before the caller even knows that the notification was sent.
    home.onNotify = (call) => { if (call.data.actions) home.tap({ action: actionNamed(call, "Yes"), tag: call.data.tag }); };
    await run(...ASK, "--wait", "20m");

    expect(output()).toEqual([{ ...SENT, answered: true, answer: "Yes", reply_text: null }]);
    expect(home.log).toEqual(["subscribe mobile_app_notification_action", "notify", "clear"]);
    const [question, clear] = home.notifications as [NotifyCall, NotifyCall];
    const { tag } = question.data;
    expect(tag).toMatch(/^ask_[0-9a-f-]{36}$/);
    expect(question).toEqual({
      service: "mobile_app_phone", title: "Release", message: "Merge now?",
      data: { sticky: "true", tag, actions: [{ action: `${tag}_1`, title: "Yes" }, { action: `${tag}_2`, title: "No" }] },
    });
    expect(clear).toEqual({ service: "mobile_app_phone", message: "clear_notification", data: { tag } });
    expect(process.exitCode).toBeUndefined();
    expect(process.listenerCount("SIGINT")).toBe(0);
  });

  it("returns the typed text and keeps the data and target of the caller", async () => {
    home.onNotify = (call) => {
      if (call.data.actions) home.tap({ action: actionNamed(call, "Other"), reply_text: "Tomorrow" });
    };
    await run(...ASK, "--reply", "Other", "--target", "a, b", "-d", '{"sticky":"false","channel":"ask"}', "--wait", "1h");

    expect(output()).toEqual([{ ...SENT, answered: true, answer: "Other", reply_text: "Tomorrow" }]);
    const [question, clear] = home.notifications as [NotifyCall, NotifyCall];
    expect(question.data).toMatchObject({ sticky: "false", channel: "ask" });
    expect(question.data.actions?.[2]).toEqual({ action: `${question.data.tag}_reply`, title: "Other", behavior: "textInput" });
    expect([question.target, clear.target]).toEqual([["a", "b"], ["a", "b"]]);
  });

  it("ignores answers to other questions and events without an action", async () => {
    home.onNotify = (call) => {
      if (!call.data.actions) return;
      const other = "ask_00000000-0000-4000-8000-000000000000";
      for (const data of [{ action: `${other}_1`, tag: other }, { action: "REPLY", reply_text: "Yes" }, { action: "Yes" }, {}, null]) home.tap(data);
      setTimeout(() => home.tap({ action: actionNamed(call, "No") }), 50);
    };
    await run(...ASK, "--wait", "10s");
    expect(output()).toEqual([{ ...SENT, answered: true, answer: "No", reply_text: null }]);
  });

  it("reports that no answer came with its own exit code and clears the question", async () => {
    await run("mobile_app_phone", "-m", "Merge now?", "--reply", "--wait", "1s");
    expect(output()).toEqual([{ ...SENT, answered: false, answer: null, reply_text: null }]);
    expect(process.exitCode).toBe(6);
    expect(home.notifications[0]?.data.actions?.[0]?.title).toBe("Reply");
    expect(home.log.at(-1)).toBe("clear");
  });

  it("keeps the result when clearing fails", async () => {
    home.status = (call) => call.message === "clear_notification" ? 400 : 200;
    home.onNotify = (call) => home.tap({ action: actionNamed(call, "Yes") });
    await run(...ASK, "--wait", "20m");
    expect(output()).toEqual([{ ...SENT, answered: true, answer: "Yes", reply_text: null }]);
    expect(String(error.mock.calls[0]?.[0])).toMatch(/^WARNING: the question may still be on the phone, .*400/);
    expect(process.exitCode).toBeUndefined();
  });

  it.each([
    ["the connection closes", (server: FakeHomeAssistant) => { server.drop(); }, "WebSocket connection closed"],
    ["the connection stops answering", (server: FakeHomeAssistant) => { server.silent = true; }, "timed out for type 'ping'"],
  ])("does not report 'no answer' when %s", async (_case, breakConnection, reason) => {
    configure(url, { timeout: 1000 }); // How long an unanswered ping takes to fail.
    home.onNotify = (call) => { if (call.data.actions) breakConnection(home); };
    const asked = run(...ASK, "--wait", "1s");
    await expect(asked).rejects.toThrow("Lost the connection to Home Assistant while waiting. An answer may have been missed");
    await expect(asked).rejects.toThrow(reason);
    expect(output()).toEqual([]);
    expect(process.exitCode).toBeUndefined();
    expect(home.log.at(-1)).toBe("clear");
  });

  it("sends nothing when the subscription is refused", async () => {
    home.refuseSubscription = true;
    await expect(run(...ASK, "--wait", "20m")).rejects.toThrow("unauthorized");
    expect(home.notifications).toEqual([]);
  });

  it("reports a refused notification and does not wait or clear", async () => {
    home.status = () => 400;
    await expect(run(...ASK, "--wait", "20m")).rejects.toThrow("API request failed: 400");
    expect(home.log).toEqual(["subscribe mobile_app_notification_action", "notify"]);
  });

  it.each([["SIGINT", 130], ["SIGTERM", 143]] as const)("clears the question and ends on %s", async (signal, code) => {
    home.onNotify = (call) => { if (call.data.actions) process.emit(signal, signal); };
    await run(...ASK, "--wait", "20m");
    expect(home.log.at(-1)).toBe("clear");
    expect(output()).toEqual([]);
    expect(error).toHaveBeenCalledWith("Interrupted before an answer came");
    expect(exit).toHaveBeenCalledWith(code);
  });

  it("only sends without --wait and names the actions, so that something else can listen", async () => {
    await run("mobile_app_phone", "-m", "Merge now?", "--button", "Yes", "--reply");
    const { data } = home.notifications[0] as NotifyCall;
    expect(output()).toEqual([{ ...SENT, message: "Merge now?", tag: data.tag, actions: data.actions }]);
    expect(data.sticky).toBeUndefined();
    expect(home.log).toEqual(["notify"]);
  });

  it("refuses in read-only mode before it connects", async () => {
    configure("http://127.0.0.1:1", { readOnly: true });
    await expect(run(...ASK, "--wait", "20m")).rejects.toThrow("Read-only mode blocked POST /api/services/notify/mobile_app_phone");
  });

  it.each([
    [[...ASK, "--wait", "20"], "Invalid --wait '20'"],
    [[...ASK, "--wait", "0s"], "Invalid --wait '0s'"],
    [[...ASK, "--wait", "1.5h"], "such as 90s, 20m or 1h"],
    [[...ASK, "--wait", "99999999999999999h"], "Invalid --wait"],
    [["mobile_app_phone", "-m", "Hi", "--wait", "20m"], "--wait needs a question"],
    [[...ASK, "--button", "Later", "--reply"], "at most 3 buttons, and --reply is one of them. Got 4"],
    [[...ASK, "--button", " "], "A button needs a label"],
    [[...ASK, "--reply", "Yes"], "Two buttons with the same label"],
    [[...ASK, "-d", '{"tag":"mine"}'], "--data must not contain 'actions' or 'tag'"],
    [[...ASK, "-d", '{"actions":[]}'], "--data must not contain 'actions' or 'tag'"],
    [[...ASK, "-d", "null"], "--data must be a JSON object"],
    [[...ASK, "-d", "[]"], "--data must be a JSON object"],
    [[...ASK, "-d", "1"], "--data must be a JSON object"],
  ])("refuses %j before it sends anything", async (argv, reason) => {
    await expect(run(...argv)).rejects.toThrow(reason);
    expect(home.log).toEqual([]);
  });

  it.each([["--button", "Yes"], ["--reply"], ["--wait", "20m"]])("refuses to ask a notify entity: %s", async (...option) => {
    await run("notify.phone", "-m", "Merge now?", ...option);
    expect(String(error.mock.calls[0]?.[0])).toContain("Use the notify service of the phone, such as mobile_app_phone");
    expect(exit).toHaveBeenCalledWith(1);
    expect(home.log).toEqual([]);
  });
});
