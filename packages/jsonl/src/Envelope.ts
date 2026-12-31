/**
 * Decoding, encoding and the envelope-level walk-back.
 *
 * @remarks
 * Every operation is synchronous and `Result`-based, so a hook script can read
 * a journal with no Effect runtime. Lift one into an `Effect` with
 * `Effect.fromResult` where a program needs it.
 *
 * @example
 * ```ts
 * import { Envelope, JsonlEvent } from "@effected/jsonl";
 * import { Option, Schema } from "effect";
 *
 * const events = [JsonlEvent.make("state", { data: Schema.Struct({ round: Schema.Number }) })] as const;
 *
 * declare const sourceText: string;
 *
 * // The whole read path for a snapshot journal, with no runtime.
 * const current = Envelope.lastValid(events, sourceText);
 * if (Option.isSome(current)) {
 *   current.value.data.round; // typed from the registered payload schema
 * }
 * ```
 *
 * @packageDocumentation
 */

// The envelope layer: the one opinion this package imposes.
//
// Every line is an envelope — `at`, `event`, an optional `scope`, and the
// payload under `data` — and the payload is validated by the schema registered
// for its tag.
//
// The read path is **two stages**, and the split is what makes the package's
// headline property true: the frame decodes first with `data` left untouched,
// filtering reads only frame fields, and the registered payload schema applies
// **to selected lines only**. The envelope union is a derived *type*, never a
// `Schema.Union` value on the read path, because discriminating through a
// union would decode every line's payload eagerly.

import type * as DateTime from "effect/DateTime";
import * as DateTimeValue from "effect/DateTime";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { completeResult, frameResult, indexRegistry } from "./internal/frame.js";
import { isBlank } from "./internal/isBlank.js";
import * as JsonlError from "./JsonlError.js";
import type * as JsonlEvent from "./JsonlEvent.js";
import * as Line from "./Line.js";
import type * as LineSlice from "./LineSlice.js";

/**
 * A decoded envelope: the frame, its validated payload, and where its line sits.
 *
 * A registry of event definitions derives a union of these discriminated on
 * `event`, so narrowing on the tag recovers the payload type registered for it.
 *
 * @public
 */
export interface Envelope<out Tag extends string, out Data> {
	/** UTC timestamp, assigned by the service at append time from the `Clock`. */
	readonly at: DateTime.Utc;
	/** The event tag: the union discriminant and the primary filter key. */
	readonly event: Tag;
	/** The partition key, with no further semantics. */
	readonly scope?: string | undefined;
	/** The payload, validated against the schema registered for `event`. */
	readonly data: Data;
	/** Where this envelope's line sits in the journal. `position.end` is the resume cursor. */
	readonly position: LineSlice.LinePosition;
}

/**
 * The envelope type derived from one event definition. Distributes over a union
 * of definitions, which is what turns a registry into a discriminated union.
 *
 * @public
 */
export type Of<E extends JsonlEvent.Any> =
	E extends JsonlEvent.JsonlEvent<infer Tag, infer Data extends JsonlEvent.DataSchema, boolean, boolean>
		? Envelope<Tag, Data["Type"]>
		: never;

/**
 * The discriminated union of every envelope a registry can carry.
 *
 * @public
 */
export type Union<R extends JsonlEvent.Registry> = Of<JsonlEvent.Events<R>>;

/**
 * The envelope variant carrying a given tag — the type a slice narrows to.
 *
 * @public
 */
export type WithTag<R extends JsonlEvent.Registry, T extends string> = Extract<Union<R>, { readonly event: T }>;

/**
 * Decode one line into a fully validated envelope.
 *
 * @param events - The registry defining which tags are legal and what their
 *   payloads must look like.
 * @param line - A slice from `Line.split`.
 * @returns The envelope, or why the line is not one.
 *
 * @public
 */
export const decodeResult = <const R extends JsonlEvent.Registry>(
	events: R,
	line: LineSlice.LineSlice,
): Result.Result<Union<R>, JsonlError.DecodeError> => {
	const frame = frameResult(line);
	return Result.isFailure(frame) ? Result.fail(frame.failure) : completeResult(events, line, frame.success);
};

/**
 * Decode every non-blank line, reporting failures rather than dropping them.
 *
 * A line that is not a legal envelope is a `Result` in the array, never a gap
 * in it: whether a hole is tolerable is the caller's decision.
 *
 * @param events - The registry to validate against.
 * @param text - JSONL source text.
 * @param base - The byte offset `text` starts at in its file.
 * @returns One `Result` per non-blank line, in file order.
 *
 * @public
 */
export const decodeAllResult = <const R extends JsonlEvent.Registry>(
	events: R,
	text: string,
	base = 0,
): ReadonlyArray<Result.Result<Union<R>, JsonlError.DecodeError>> =>
	Line.split(text, base)
		.filter((line) => !isBlank(line))
		.map((line) => decodeResult(events, line));

/**
 * Walk back from the end to the last valid **envelope** — the journal's
 * current state.
 *
 * A torn tail is stepped over, and so is any number of malformed, foreign or
 * blank trailing lines. Validity is judged at the envelope, not merely as
 * JSON: a torn *scalar* (`42` cut mid-write leaves `4`) parses cleanly as a
 * different value, but is not an envelope. Decoding stops at the first
 * success, so the cost tracks the damage at the tail, not the file's age.
 *
 * @param events - The registry to validate against.
 * @param text - JSONL source text — the whole file, or a tail of it that
 *   begins at a line boundary.
 * @param base - The byte offset `text` starts at in its file.
 * @returns The last valid envelope, or `Option.none()` if there is none.
 *
 * @public
 */
export const lastValid = <const R extends JsonlEvent.Registry>(
	events: R,
	text: string,
	base = 0,
): Option.Option<Union<R>> => {
	const lines = Line.split(text, base);
	for (let index = lines.length - 1; index >= 0; index--) {
		const line = lines[index] as LineSlice.LineSlice;
		if (isBlank(line)) {
			continue;
		}
		const decoded = decodeResult(events, line);
		if (Result.isSuccess(decoded)) {
			return Option.some(decoded.success);
		}
	}
	return Option.none();
};

/**
 * Encode one envelope into a complete JSONL line, terminator included.
 *
 * The trailing `\n` is part of the returned string on purpose: the
 * cooperative-writer contract is one write of a *complete line*, and an API
 * returning the text without its terminator would invite writing the two
 * separately.
 *
 * @param events - The registry to validate against.
 * @param envelope - The event tag, its payload, the timestamp, and an
 *   optional scope.
 * @returns The encoded line, or `InvalidDataError` when the payload does not
 *   satisfy its schema, `UnserializableDataError` when the encoded payload is not
 *   JSON (a bigint or a reference cycle), or `UnknownEventError` for a tag the
 *   registry does not define.
 *
 * @public
 */
export const encodeResult = <const R extends JsonlEvent.Registry, const T extends JsonlEvent.Tag<R>>(
	events: R,
	envelope: {
		readonly event: T;
		readonly data: JsonlEvent.Data<R, T>;
		readonly at: DateTime.Utc;
		readonly scope?: string | undefined;
	},
): Result.Result<
	string,
	JsonlError.UnknownEventError | JsonlError.InvalidDataError | JsonlError.UnserializableDataError
> => {
	const definition = indexRegistry(events).get(envelope.event);
	if (definition === undefined) {
		return Result.fail(new JsonlError.UnknownEventError({ event: envelope.event, known: events.map((e) => e.tag) }));
	}
	const data = Schema.encodeUnknownResult(definition.data)(envelope.data);
	if (Result.isFailure(data)) {
		return Result.fail(new JsonlError.InvalidDataError({ event: Option.some(envelope.event), error: data.failure }));
	}
	// `JSON.stringify` throws on a bigint or a reference cycle, and a payload
	// schema is free to admit both; caught here so it stays in the typed
	// channel instead of escaping as a defect.
	try {
		const text = JSON.stringify({
			at: DateTimeValue.formatIso(envelope.at),
			event: envelope.event,
			...(envelope.scope === undefined ? {} : { scope: envelope.scope }),
			// `data` is required on the frame. `Schema.Void` encodes to
			// `undefined`, which `JSON.stringify` would drop with its key; `null`
			// is JSON's spelling of absence.
			data: data.success === undefined ? null : data.success,
		});
		return Result.succeed(`${text}\n`);
	} catch (cause) {
		return Result.fail(new JsonlError.UnserializableDataError({ event: envelope.event, cause }));
	}
};
