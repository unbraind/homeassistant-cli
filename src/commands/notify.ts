/**
 * Defines the notify command surface, options, help, and output behavior.
 */
import { Command } from "commander";
import { ListsApiClient } from "../api/lists.js";
import { formatOutput } from "../formatters/index.js";
import { withExit } from "../utils/exit.js";
import { resolveCommandOptions } from "../utils/command-helpers.js";
import { askAndWait, NO_ANSWER_EXIT_CODE, parseQuestion, questionData, type QuestionOptions } from "./notify-question.js";

/** Options of `hassio notify` as commander hands them over. */
interface NotifyOptions extends QuestionOptions {
  message?: string;
  title?: string;
  target?: string;
  data?: string;
  list?: boolean;
}

/** Print why the call is wrong and stop. */
function refuse(reason: string): void {
  console.error(`ERROR: ${reason}`);
  process.exit(1);
}

/** Send to a notify entity. An unknown one is an error, because Home Assistant accepts the call and sends nothing. */
async function sendToEntity(client: ListsApiClient, entityId: string, message: string, title: string | undefined): Promise<void> {
  await client.getState(entityId);
  await client.sendEntityNotification(entityId, message, title);
}

/** After a refused service call, name the notify entity of the same device or the way to find one. */
async function suggestEntity(client: ListsApiClient, service: string): Promise<void> {
  const { entities } = await client.getNotifyTargets();
  if (entities.length === 0) return;
  const same = `notify.${service.replace(/^mobile_app_/, "")}`;
  console.error(entities.includes(same)
    ? `HINT: the service notify.${service} failed. Try its notify entity: hassio notify ${same} -m <message>`
    : `HINT: the service notify.${service} failed. Home Assistant also has notify entities: hassio notify --list`);
}

/** Collect a repeated option. */
function addLabel(label: string, labels: string[] = []): string[] {
  return [...labels, label];
}

/** Build `hassio notify`, which sends to a notify entity or to one of the older services and lists both. */
export function createNotifyCommand(): Command {
  const command = new Command("notify")
    .description("Send notifications through Home Assistant")
    .argument("[target]", "Notify entity (e.g., 'notify.phone') or service (e.g., 'mobile_app_phone', 'email')")
    .option("-m, --message <message>", "Notification message")
    .option("-t, --title <title>", "Notification title")
    .option("--target <target>", "Notification target (can be comma-separated); services only")
    .option("-d, --data <json>", "Additional data as JSON string; services only")
    .option("--button <label>", "Add a button (repeatable); services of the Companion app only", addLabel)
    .option("--reply [label]", "Add a button that opens a text field; services of the Companion app only")
    .option("--wait <duration>", "Wait for the answer to --button or --reply, e.g. 90s, 20m or 1h; needs an administrator's token")
    .option("--list", "List the notify entities and services")
    .addHelpText("after", `
Ask a question and wait for the answer:
  hassio notify mobile_app_phone --title "Release" -m "Merge now?" --button Yes --button No --reply --wait 20m

Android shows at most three buttons, and --reply is one of them. Without --wait the question is only sent.
Exit codes with --wait: 0 answered, ${NO_ANSWER_EXIT_CODE} no answer in time, 1 error (also when the connection was lost).
`)
    .action(withExit(async (service: string | undefined, options: NotifyOptions, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      const { config, format } = resolveCommandOptions(globalOpts);
      const client = new ListsApiClient(config);

      if (options.list) {
        console.log(formatOutput(await client.getNotifyTargets(), format));
        return;
      }
      if (!service) return refuse("Name a notify entity or service. List them with: hassio notify --list");
      if (!options.message) return refuse("required option '-m, --message <message>' not specified");

      if (service.startsWith("notify.")) {
        if (options.button || options.reply !== undefined || options.wait !== undefined) {
          return refuse("A notify entity takes only a message and a title, so it cannot ask a question. "
            + "Use the notify service of the phone, such as mobile_app_phone. List the services with: hassio notify --list");
        }
        if (options.target !== undefined || options.data !== undefined) {
          return refuse("--target and --data belong to notify services. A notify entity takes only a message and a title");
        }
        await sendToEntity(client, service, options.message, options.title);
        console.log(formatOutput({ sent: true, entity_id: service, message: options.message }, format));
        return;
      }

      let parsedData: Record<string, unknown> | undefined;
      if (options.data) {
        try {
          parsedData = JSON.parse(options.data) as Record<string, unknown>;
        } catch {
          return refuse("Invalid JSON in --data");
        }
      }
      const question = parseQuestion(options);
      if (question) parsedData = questionData(question, parsedData);
      const { message } = options;
      const notifOptions: { title?: string; target?: string | string[]; data?: Record<string, unknown> } = {};
      if (options.title) notifOptions.title = options.title;
      if (options.target) notifOptions.target = options.target.split(",").map((name) => name.trim());
      if (parsedData) notifOptions.data = parsedData;

      const send = async (): Promise<void> => {
        try {
          await client.sendNotification(service, message, notifOptions);
        } catch (error) {
          await suggestEntity(client, service).catch(() => undefined);
          throw error;
        }
      };
      const result = { sent: true, service: `notify.${service}` };
      if (question?.waitMs !== undefined) {
        const { target } = notifOptions;
        await askAndWait(config, question, question.waitMs, {
          service,
          send,
          clear: () => client.sendNotification(service, "clear_notification", {
            ...(target ? { target } : {}),
            data: { tag: question.tag },
          }),
          report: (answer) => console.log(formatOutput({ ...result, ...answer }, format)),
        });
        return;
      }
      await send();
      console.log(formatOutput({ ...result, message, ...(question ? { tag: question.tag, actions: question.actions } : {}) }, format));
    }));

  return command;
}
