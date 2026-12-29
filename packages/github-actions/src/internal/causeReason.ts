// A log entry's cause as the text written after its message.
//
// `@effected/cli-kit`'s `CliLogger` reads the same text with `ErrorText.of` from `@effected/kit`. This package takes no
// edge to `kit`, so the reading is written again here, and the root `__test__/log-cause-copies.test.ts` holds the two
// loggers to the same lines.

import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Cause from "effect/Cause";
import * as Exit from "effect/Exit";
import * as Predicate from "effect/Predicate";

/** A value with no message anywhere along its `cause` chain, as text. Never throws. */
const describe = (value: unknown): string => {
	if (!Predicate.isObjectKeyword(value)) return String(value);
	if (Cause.isCause(value)) return value.reasons.length === 0 ? "[empty cause]" : reasons(value);
	if (Exit.isExit(value)) {
		if (Exit.isFailure(value)) return describe(value.cause);
		return value.value === undefined ? "succeeded" : `succeeded: ${text(value.value)}`;
	}
	try {
		if (Predicate.hasProperty(value, "message") && Predicate.isString(value.message)) {
			// An error declared with no message says more by its tag.
			const tag = Predicate.hasProperty(value, "_tag") ? value._tag : undefined;
			return value.message === "" && Predicate.isString(tag) ? tag : value.message;
		}
	} catch {
		// A throwing getter: describe the value some other way.
	}
	try {
		const json = JSON.stringify(value);
		if (json !== undefined) return json;
	} catch {
		// A cycle or a bigint.
	}
	try {
		return String(value);
	} catch {
		return "[unprintable value]";
	}
};

const text = (value: unknown): string => CauseMessage.fromUnknown(value) ?? describe(value);

/** Each reason's text, in order, joined with `; `. */
const reasons = (cause: Cause.Cause<unknown>): string =>
	cause.reasons
		.map((reason) =>
			Cause.isFailReason(reason) ? text(reason.error) : Cause.isDieReason(reason) ? text(reason.defect) : "interrupted",
		)
		.join("; ");

/**
 * What `cause` adds to a log line: each failure's or defect's messages along its `cause` chain, never a stack trace,
 * with several reasons joined by `; `. `""` for an empty cause, or one that is only an interruption. Never throws.
 *
 * The text is whatever the failure said, line breaks and workflow commands included: escape or neutralize the line it
 * joins.
 */
export const causeReason = (cause: Cause.Cause<unknown>): string =>
	cause.reasons.every(Cause.isInterruptReason) ? "" : reasons(cause);
