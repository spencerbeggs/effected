// A byte-level line splitter with a length bound: `Run.stream`'s replacement for core's `Stream.splitLines`, which
// holds a line until its break arrives however long it grows.
//
// Two siblings bound their own line splitters over decoded text, in UTF-16 code units: `@effected/mcp-kit`'s
// `internal/boundedLines.ts` (an over-long frame is reported and dropped) and `@effected/github-actions`'
// `internal/cappedLines.ts` (an over-long log line is cut into marked pieces). This one splits the raw bytes and counts
// them before decoding, as the collected `Run` members count `maxOutputBytes`, and an over-long line fails typed, as
// an overflow there does. The break rules are core's and the siblings': LF, CRLF and a lone CR, a CRLF split across
// chunks read as one break, and an empty line kept. LF and CR never occur inside a UTF-8 sequence, so a split at
// either byte never cuts a character, and each line decodes whole.
import { Effect, Stream } from "effect";
import { OutputTooLarge } from "./capture.js";

const LF = 0x0a;
const CR = 0x0d;

/** Decodes one whole line. `ignoreBOM` keeps a U+FEFF that opens a later line; the stream's own BOM goes by hand. */
const decoder = new TextDecoder("utf-8", { ignoreBOM: true });

/** A splitter's state across chunks. */
export interface LineState {
	/** The current line's bytes so far, copied out of their chunks. */
	parts: Array<Uint8Array>;
	/** How many bytes `parts` holds; never more than `limit`. */
	held: number;
	/** The last chunk ended with a CR, so an LF that opens the next chunk is the same line break. */
	midCRLF: boolean;
	/** No line has ended yet, so a UTF-8 BOM opening the current line opens the stream. */
	first: boolean;
	/** A line outgrew the limit: the stream fails, and nothing after it is read as a line. */
	over: boolean;
	readonly limit: number;
}

/** Add bytes with no break in them to the current line; `false` when the line outgrows the limit. */
const append = (state: LineState, segment: Uint8Array): boolean => {
	if (segment.length === 0) return true;
	if (state.held + segment.length > state.limit) return false;
	state.parts.push(segment.slice());
	state.held += segment.length;
	return true;
};

const EMPTY = new Uint8Array(0);

/**
 * End the current line with `tail`, the bytes before its break in the chunk being read, and decode it, dropping a BOM
 * that opens the stream as core's text decoder does. A line wholly inside one chunk is decoded from that chunk with no
 * copy: a chunk of many short lines allocates only their strings.
 */
const endLine = (state: LineState, tail: Uint8Array): string => {
	let bytes: Uint8Array;
	if (state.parts.length === 0) {
		bytes = tail;
	} else if (state.parts.length === 1 && tail.length === 0) {
		bytes = state.parts[0] as Uint8Array;
	} else {
		bytes = new Uint8Array(state.held + tail.length);
		let offset = 0;
		for (const part of state.parts) {
			bytes.set(part, offset);
			offset += part.length;
		}
		bytes.set(tail, offset);
	}
	if (state.first && bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
		bytes = bytes.subarray(3);
	}
	state.parts = [];
	state.held = 0;
	state.first = false;
	return bytes.length === 0 ? "" : decoder.decode(bytes);
};

/**
 * Feed one chunk, returning the lines it completes, and an `OutputTooLarge` after them when a line outgrew the limit.
 */
export const feed = (state: LineState, chunk: Uint8Array): Array<string | OutputTooLarge> => {
	const out: Array<string | OutputTooLarge> = [];
	if (state.over || chunk.length === 0) return out;
	let from = state.midCRLF && chunk[0] === LF ? 1 : 0;
	state.midCRLF = false;
	for (let index = from; index < chunk.length; index++) {
		const byte = chunk[index];
		if (byte !== LF && byte !== CR) continue;
		const tail = chunk.subarray(from, index);
		if (state.held + tail.length > state.limit) return overflow(state, out);
		out.push(endLine(state, tail));
		if (byte === CR) {
			if (index + 1 === chunk.length) state.midCRLF = true;
			else if (chunk[index + 1] === LF) index++;
		}
		from = index + 1;
	}
	if (from < chunk.length && !append(state, chunk.subarray(from))) return overflow(state, out);
	return out;
};

/** Mark the stream over its limit and report it after the lines already completed. */
const overflow = (state: LineState, out: Array<string | OutputTooLarge>): Array<string | OutputTooLarge> => {
	state.over = true;
	state.parts = [];
	state.held = 0;
	out.push(new OutputTooLarge({ limit: state.limit, line: true }));
	return out;
};

/** The end of the stream: the last line, when it had bytes and no break after it. */
export const flush = (state: LineState): Array<string | OutputTooLarge> =>
	state.over || state.held === 0 ? [] : [endLine(state, EMPTY)];

/** A fresh splitter, bounded at `limit` bytes per line. */
export const make = (limit: number): LineState => ({
	parts: [],
	held: 0,
	midCRLF: false,
	first: true,
	over: false,
	limit,
});

/**
 * Split a byte stream into decoded lines, failing with `OutputTooLarge` the moment a line passes `limit` bytes, before
 * those bytes are kept, so the bytes held for one line never outgrow the limit whatever the child writes. The lines
 * completed before the over-long one are emitted first.
 */
export const boundedLines =
	(limit: number) =>
	<E, R>(self: Stream.Stream<Uint8Array, E, R>): Stream.Stream<string, E | OutputTooLarge, R> =>
		Stream.mapAccum(
			self,
			() => make(limit),
			(state, chunk: Uint8Array) => [state, feed(state, chunk)] as const,
			{ onHalt: flush },
		).pipe(
			Stream.mapEffect((element) => (typeof element === "string" ? Effect.succeed(element) : Effect.fail(element))),
		);
