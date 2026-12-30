/**
 * Turns a notification into a question with buttons or a text reply and waits for its answer.
 */
import { randomUUID } from "node:crypto";
import { HomeAssistantReadOnlyError } from "../api/errors.js";
import { HomeAssistantWebSocketClient } from "../api/websocket.js";
import type { Config } from "../types/index.js";

/** Exit code when nobody answered in time. */
export const NO_ANSWER_EXIT_CODE = 6;

/** Android shows three actions and drops the rest. The CLI cannot see which phone it writes to, so this holds for all. */
const MAX_ACTIONS = 3;

const UNIT_MS = { s: 1000, m: 60_000, h: 3_600_000 } as const;
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143 } as const;

/** The options that make a notification a question, as commander hands them over. */
export interface QuestionOptions {
  button?: string[];
  reply?: string | true;
  wait?: string;
}

interface QuestionAction {
  action: string;
  title: string;
  behavior?: "textInput";
}

/** A question whose tag and action names carry an id that no other question has. */
export interface Question {
  tag: string;
  actions: QuestionAction[];
  waitMs?: number;
}

/** What came back; `answer` is the label of the chosen button or of the text reply. */
export interface Answer {
  answered: boolean;
  answer: string | null;
  reply_text: string | null;
}

/** Read a duration such as 90s, 20m or 1h. */
function parseDuration(value: string): number {
  const [, amount, unit] = /^([1-9]\d*)([smh])$/.exec(value) ?? [];
  const waitMs = Number(amount) * UNIT_MS[unit as keyof typeof UNIT_MS];
  if (!Number.isSafeInteger(waitMs)) {
    throw new Error(`Invalid --wait '${value}'. Use a whole number with s, m or h, such as 90s, 20m or 1h`);
  }
  return waitMs;
}

/** Check the question options and give the question its id. Without --button and --reply there is no question. */
export function parseQuestion(options: QuestionOptions): Question | undefined {
  const buttons = options.button ?? [];
  const reply = options.reply === true ? "Reply" : options.reply;
  const labels = reply === undefined ? buttons : [...buttons, reply];
  const waitMs = options.wait === undefined ? undefined : parseDuration(options.wait);
  if (labels.length === 0) {
    if (waitMs !== undefined) throw new Error("--wait needs a question: add --button <label> or --reply");
    return undefined;
  }
  if (labels.length > MAX_ACTIONS) {
    throw new Error(`Android shows at most ${MAX_ACTIONS} buttons, and --reply is one of them. Got ${labels.length}`);
  }
  if (labels.some((label) => label.trim() === "")) throw new Error("A button needs a label");
  if (new Set(labels).size < labels.length) throw new Error("Two buttons with the same label cannot be told apart");

  const tag = `ask_${randomUUID()}`;
  const actions = buttons.map((title, index): QuestionAction => ({ action: `${tag}_${index + 1}`, title }));
  // The name REPLY alone would open the text field too, but on iOS its event does not say which question it answers.
  if (reply !== undefined) actions.push({ action: `${tag}_reply`, title: reply, behavior: "textInput" });
  return { tag, actions, ...(waitMs === undefined ? {} : { waitMs }) };
}

/** Add the question to the data of the notification. */
export function questionData(question: Question, data: unknown = {}): Record<string, unknown> {
  if (data === null || typeof data !== "object" || Array.isArray(data)) throw new Error("--data must be a JSON object");
  if ("actions" in data || "tag" in data) {
    throw new Error("--data must not contain 'actions' or 'tag' together with --button or --reply, which set them");
  }
  // Without sticky, a tap beside the buttons removes the question from an Android phone while its answer is awaited.
  const sticky = question.waitMs === undefined ? {} : { sticky: "true" };
  return { ...sticky, ...data, tag: question.tag, actions: question.actions };
}

/** Read the action name and the typed text of a mobile_app_notification_action event. */
function readEvent(event: unknown): { action?: unknown; reply_text?: unknown } {
  return (event as { data?: { action?: unknown; reply_text?: unknown } }).data ?? {};
}

/** What the wait needs from the command that sends the question. */
export interface QuestionDelivery {
  service: string;
  send: () => Promise<void>;
  /** Remove the notification from the phone, so that an expired question cannot be answered. */
  clear: () => Promise<unknown>;
  report: (answer: Answer) => void;
}

/**
 * Subscribe, send the question, and report its answer or that none came in time.
 * The notification is cleared however the wait ends, after the result is printed.
 */
export async function askAndWait(
  config: Config, question: Question, waitMs: number, delivery: QuestionDelivery,
): Promise<void> {
  if (config.readOnly) throw new HomeAssistantReadOnlyError("POST", `/services/notify/${delivery.service}`);
  const titles = new Map<unknown, string>(question.actions.map(({ action, title }) => [action, title]));
  const client = new HomeAssistantWebSocketClient(config);
  const interruption = new AbortController();
  const interrupt = (signal: NodeJS.Signals): void => { interruption.abort(signal); };
  let sent = false;
  let interruptedBy: keyof typeof SIGNAL_EXIT_CODES | undefined;
  try {
    const event = await client.waitForEvent({
      eventType: "mobile_app_notification_action",
      matches: (candidate) => titles.has(readEvent(candidate).action),
      waitMs,
      signal: interruption.signal,
      onSubscribed: async () => {
        // Before this point Ctrl+C may end the process at once, because nothing was sent.
        process.once("SIGINT", interrupt).once("SIGTERM", interrupt);
        await delivery.send();
        sent = true;
      },
    }).catch((error: Error) => {
      if (!sent || interruption.signal.aborted) throw error;
      const reason = `An answer may have been missed (${error.message})`;
      throw new Error(`Lost the connection to Home Assistant while waiting. ${reason}`, { cause: error });
    });
    const { action, reply_text } = readEvent(event ?? {});
    delivery.report({
      answered: event !== undefined,
      answer: titles.get(action) ?? null,
      reply_text: typeof reply_text === "string" ? reply_text : null,
    });
    if (event === undefined) process.exitCode = NO_ANSWER_EXIT_CODE;
  } catch (error) {
    if (!sent || !interruption.signal.aborted) throw error;
    interruptedBy = interruption.signal.reason as keyof typeof SIGNAL_EXIT_CODES;
  } finally {
    process.off("SIGINT", interrupt).off("SIGTERM", interrupt);
    if (sent) {
      await delivery.clear().catch((error: Error) => {
        console.error(`WARNING: the question may still be on the phone, clearing it failed: ${error.message}`);
      });
    }
    await client.close();
  }
  if (interruptedBy) {
    console.error("Interrupted before an answer came");
    process.exit(SIGNAL_EXIT_CODES[interruptedBy]);
  }
}
