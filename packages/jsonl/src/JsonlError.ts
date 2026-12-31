/**
 * The errors of the line layer, the envelope layer and the journal.
 *
 * @packageDocumentation
 */

// Every tag names a distinct recovery a caller would actually make, and every
// cause is carried structurally rather than stringified. Core's `PlatformError`
// passes through untranslated rather than being wrapped.

import * as CauseMessage from "@effected/telemetry/CauseMessage";
import * as Schema from "effect/Schema";
import type {
	InvalidDataError,
	JournalClosedError,
	JournalNotFoundError,
	JournalResyncError,
	TerminalViolationError,
	UnknownEventError,
} from "./internal/jsonlError.js";
import * as LineSlice from "./LineSlice.js";

export {
	InvalidDataError,
	JournalClosedError,
	JournalNotFoundError,
	JournalResyncError,
	TerminalViolationError,
	UnknownEventError,
} from "./internal/jsonlError.js";

/**
 * A journal line that is not valid JSON.
 *
 * **This is the expected steady state at the tail of a live journal**, not
 * necessarily corruption: a writer caught mid-`write` leaves a partial final
 * line, and `LineSlice.terminated` is what distinguishes the two cases. An
 * unterminated malformed line is a torn tail that the next append completes; a
 * *terminated* malformed line is a hole in the history that will never heal.
 *
 * Malformed input always fails through this typed channel — never as a defect,
 * and never by being silently dropped from a read.
 *
 * @example
 * ```ts
 * import { Line } from "@effected/jsonl";
 * import { Result } from "effect";
 *
 * const [line] = Line.split('{"a":');
 * const parsed = Line.parseResult(line!);
 * if (Result.isFailure(parsed)) {
 *   parsed.failure.line.terminated; // false — a torn tail, not a hole
 * }
 * ```
 *
 * @public
 */
export class MalformedLineError extends Schema.TaggedError<MalformedLineError>()("MalformedLineError", {
	/** The offending line, with its byte offsets into the source. */
	line: LineSlice.LineSlice,
}) {
	override get message(): string {
		const kind = this.line.terminated ? "malformed line" : "unterminated final line";
		return `JSONL ${kind} at byte offset ${this.line.offset}`;
	}
}

/**
 * A payload that validated against its schema but cannot be serialized to JSON.
 *
 * The two reachable causes are a `bigint` anywhere in the encoded value and a
 * reference cycle; `JSON.stringify` throws a `TypeError` for both. A payload
 * schema is free to permit either — `Schema.Unknown` permits everything — so
 * schema validity does not imply serializability and the encode path has to
 * treat them as separate questions.
 *
 * This is its own tag rather than a flavour of {@link InvalidDataError} because the
 * recovery differs: `InvalidDataError` means the value is wrong and the caller
 * should fix the value, while this means the value is fine but unrepresentable
 * in this format and the caller must change the *shape* they are journaling.
 *
 * The thrown value is carried as-is under `cause` — never stringified, and
 * never re-thrown. A raw `TypeError` escaping the encode path would be
 * especially bad here: `Effect.fromResult` evaluates its argument eagerly, so
 * an unguarded throw happens at **construction** of the `Effect`, before any
 * fiber exists, where not even `Effect.runSyncExit` can catch it.
 *
 * @public
 */
export class UnserializableDataError extends Schema.TaggedError<UnserializableDataError>()("UnserializableDataError", {
	/** The event tag whose payload could not be serialized. */
	event: Schema.String,
	/** The value `JSON.stringify` threw, carried structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		// Deliberately does not render `cause` itself: it may be the very cyclic
		// value that could not be serialized in the first place. Only a message
		// it carries is read, through the bounded guarded walk.
		const detail = CauseMessage.fromUnknown(this.cause) ?? "value is not JSON-serializable";
		return `cannot serialize payload for event ${JSON.stringify(this.event)}: ${detail}`;
	}
}

/**
 * Why one line could not be decoded into an envelope: not JSON, not an
 * envelope (or a bad payload), or a tag the registry does not define.
 *
 * @public
 */
export type DecodeError = MalformedLineError | InvalidDataError | UnknownEventError;

/**
 * Every error this package raises from the pure core and the journal service.
 *
 * Core's `PlatformError` is deliberately **not** a member: IO failures pass
 * through untranslated rather than being wrapped in a taxonomy that would add
 * no recovery information.
 *
 * @public
 */
export type JsonlError =
	| MalformedLineError
	| UnknownEventError
	| InvalidDataError
	| UnserializableDataError
	| TerminalViolationError
	| JournalClosedError
	| JournalNotFoundError
	| JournalResyncError;
