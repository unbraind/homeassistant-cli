/**
 * Decides whether an option belongs to the command that it follows or to the CLI as a whole.
 */
import type { Command, Option } from "commander";

/** Find the declared option that an argument names, as `-t`, `-tvalue`, `--title` or `--title=value`. */
function findOption(options: readonly Option[], argument: string): Option | undefined {
  if (argument.startsWith("--")) return options.find(({ long }) => long === argument.split("=", 1)[0]);
  return options.find((option) => option.short === argument.slice(0, 2) && (argument.length === 2 || !option.isBoolean()));
}

/** Say whether the value of an option is the next argument and not part of this one. */
function takesNext(option: Option, argument: string, next: string | undefined): boolean {
  if (next === undefined || (argument.startsWith("--") ? argument.includes("=") : argument.length > 2)) return false;
  return option.required || (option.optional && !next.startsWith("-"));
}

/**
 * Separate the global options from the rest of a command line. They may stand before or after the command. An option that
 * the command declares itself belongs to the command: `notify -t` is a title and not the access token.
 */
export function splitGlobalOptions(program: Command, args: readonly string[]): { global: string[]; rest: string[] } {
  const global: string[] = [];
  const rest: string[] = [];
  const own: Option[] = [];
  let command = program;
  let named = true;
  for (let i = 0; i < args.length; i++) {
    const argument = args[i] as string;
    if (argument === "--") {
      rest.push(...args.slice(i));
      break;
    }
    if (argument.startsWith("-") && argument.length > 1) {
      const local = findOption(own, argument);
      const option = local ?? findOption(program.options, argument);
      const target = option && !local ? global : rest;
      target.push(argument);
      if (option && takesNext(option, argument, args[i + 1])) target.push(args[++i] as string);
      continue;
    }
    rest.push(argument);
    const next: Command | undefined = named ? command.commands.find((candidate) => candidate.name() === argument || candidate.aliases().includes(argument)) : undefined;
    // The first word that names no subcommand is an operand, and so is every word after it.
    named = next !== undefined;
    if (next) {
      command = next;
      own.push(...next.options);
    }
  }
  return { global, rest };
}

/** Let the program read only its own options, and leave the others to the command they follow. */
export function giveCommandsTheirOptions(program: Command): void {
  const parse = program.parseOptions.bind(program);
  program.enablePositionalOptions();
  program.parseOptions = (args) => {
    const { global, rest } = splitGlobalOptions(program, args);
    return parse([...global, ...rest]);
  };
}
