// The two decode stages under `Envelope`: the frame, then the registered payload schema.

import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as Envelope from "../Envelope.js";
import type * as JsonlError from "../JsonlError.js";
import type * as JsonlEvent from "../JsonlEvent.js";
import * as Line from "../Line.js";
import type * as LineSlice from "../LineSlice.js";
import { InvalidDataError, UnknownEventError } from "./jsonlError.js";

/**
 * Stage one: the envelope with its payload left undecoded.
 *
 * A `Schema.Struct`, not a class: it runs for every line of every read,
 * including the lines a slice is about to discard. `data` is `Schema.Unknown`,
 * which passes the payload through without traversing it.
 */
const EnvelopeFrame = Schema.Struct({
	at: Schema.DateTimeUtcFromString,
	event: Schema.String,
	scope: Schema.optionalKey(Schema.String),
	data: Schema.Unknown,
});

/**
 * A decoded envelope frame — `data` still raw.
 */
export type Frame = typeof EnvelopeFrame.Type;

/**
 * The tag→definition lookup, built once per registry rather than once per line.
 *
 * A registry is an array declared at module scope and handed to every call, so
 * it is a legitimate cache key; `WeakMap` so a registry that goes out of scope
 * takes its index with it.
 */
const registryIndex = new WeakMap<JsonlEvent.Registry, Map<string, JsonlEvent.Any>>();

export const indexRegistry = (events: JsonlEvent.Registry): Map<string, JsonlEvent.Any> => {
	let index = registryIndex.get(events);
	if (index === undefined) {
		// The registry is typed `ReadonlyArray`; freezing it enforces only what the
		// type claims, and turns a mutation after this lookup — which the cache
		// would otherwise silently ignore — into a loud `TypeError`.
		Object.freeze(events);
		index = new Map(events.map((event) => [event.tag, event] as const));
		registryIndex.set(events, index);
	}
	return index;
};

const decodeFrame = Schema.decodeUnknownResult(EnvelopeFrame);

const positionOf = (line: LineSlice.LineSlice): LineSlice.LinePosition => ({ offset: line.offset, end: line.end });

/**
 * Stage one only: parse a line and decode its frame, leaving `data` untouched.
 */
export const frameResult = (line: LineSlice.LineSlice): Result.Result<Frame, JsonlError.DecodeError> => {
	const parsed = Line.parseResult(line);
	if (Result.isFailure(parsed)) {
		return Result.fail(parsed.failure);
	}
	const frame = decodeFrame(parsed.success);
	if (Result.isFailure(frame)) {
		return Result.fail(new InvalidDataError({ line, event: Option.none(), error: frame.failure }));
	}
	return Result.succeed(frame.success);
};

/**
 * Stage two: apply the registered payload schema to an already-decoded frame.
 *
 * The one payload-decode path; every decode, filtered or not, goes through it.
 */
export const completeResult = <R extends JsonlEvent.Registry>(
	events: R,
	line: LineSlice.LineSlice,
	frame: Frame,
): Result.Result<Envelope.Union<R>, JsonlError.DecodeError> => {
	const { at, event, scope, data } = frame;
	const definition = indexRegistry(events).get(event);
	if (definition === undefined) {
		return Result.fail(new UnknownEventError({ line, event, known: events.map((e) => e.tag) }));
	}
	const decoded = Schema.decodeUnknownResult(definition.data)(data);
	if (Result.isFailure(decoded)) {
		return Result.fail(new InvalidDataError({ line, event: Option.some(event), error: decoded.failure }));
	}
	return Result.succeed({
		at,
		event,
		// A conditional spread, never an explicit `undefined` on an optional key.
		...(scope === undefined ? {} : { scope }),
		data: decoded.success,
		position: positionOf(line),
	} as Envelope.Union<R>);
};
