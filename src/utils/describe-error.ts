/**
 * Turns any thrown value into a sentence that names the reason.
 */

/**
 * Describe a failure. Node reports a host with several addresses as an AggregateError without a message of its own, and
 * Bun hands WebSocket failures over as events, which are no Error at all.
 */
export function describeError(error: unknown): string {
  if (typeof error !== "object" || error === null) return String(error);
  const { message, errors, error: nested, code, name, type } = error as Record<string, unknown>;
  if (typeof message === "string" && message !== "") return message;
  if (Array.isArray(errors) && errors.length > 0) return [...new Set(errors.map(describeError))].join("; ");
  if (nested !== undefined && nested !== null) return describeError(nested);
  return String([code, name, type].find((part) => typeof part === "string" && part !== "") ?? "Unknown error");
}
