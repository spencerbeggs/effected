import { causeMessage } from "@effected/telemetry";

/** A step error's message: its summary, then the cause's text when it has any. */
export const withCause = (head: string, cause: unknown): string => {
	const detail = causeMessage(cause);
	return detail === undefined ? head : `${head}: ${detail}`;
};
