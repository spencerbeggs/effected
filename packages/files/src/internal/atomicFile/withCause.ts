import * as CauseMessage from "@effected/telemetry/CauseMessage";

/** A step error's message: its summary, then the cause's text when it has any. */
export const withCause = (head: string, cause: unknown): string => {
	const detail = CauseMessage.fromUnknown(cause);
	return detail === undefined ? head : `${head}: ${detail}`;
};
