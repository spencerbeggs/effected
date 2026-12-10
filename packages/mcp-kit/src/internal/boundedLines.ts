// A line splitter for a child's stdout with a length bound: the test clients' replacement for core's
// `Stream.splitLines`, which holds a line until its break arrives however long it grows.
//
// `@effected/github-actions` has a bounded splitter of its own (`src/internal/cappedLines.ts`) with the same break
// rules and a different over-cap policy: it cuts a long log line into marked pieces, because a log line is shown,
// while here an over-cap line is a frame no MCP peer reads, so it is reported once and dropped. The two share no
// package today (mcp-kit depends on `effect` and `@effected/kit` alone), so the break rules live twice; keep them
// in step with core's `Stream.splitLines` (LF, CRLF and a lone CR; a CRLF split across chunks is one break).
import { Stream } from "effect";
import { ToolFailure } from "../ToolFailure.js";
import { MAX_FRAME_LENGTH } from "./StdinFrames.js";

/**
 * A stdout line that outgrew the limit, in place of the line itself. Emitted once, as soon as the held text passes the
 * limit, so a child writing one endless line is reported without waiting for its break; the rest of the line, up to
 * its break, is dropped.
 *
 * @internal
 */
export interface LineOverflow {
	readonly _tag: "LineOverflow";
	/** The line's first code units, at most {@link OVERFLOW_HEAD} of them, for the report. */
	readonly head: string;
	/** The limit the line outgrew, in UTF-16 code units. */
	readonly limit: number;
}

/** How much of an over-long line a {@link LineOverflow} keeps for its report. */
export const OVERFLOW_HEAD = 200;

/** A splitter's state across chunks. */
export interface BoundedLineState {
	/** The current line's text, never longer than `limit`. */
	pending: string;
	/** The last chunk ended with a CR, so an LF that opens the next chunk is the same line break. */
	midCRLF: boolean;
	/** The current line outgrew the limit and was reported: its text up to the next break is dropped. */
	discarding: boolean;
	/** The most UTF-16 code units a line may hold (`length > limit` overflows, as core's stdio decoder reads it). */
	readonly limit: number;
}

/** A fresh splitter, bounded at `limit` UTF-16 code units (default core's stdio frame cap, 16 Mi). */
export const make = (limit: number = MAX_FRAME_LENGTH): BoundedLineState => ({
	pending: "",
	midCRLF: false,
	discarding: false,
	limit: Math.max(1, Math.floor(limit)),
});

/** The first {@link OVERFLOW_HEAD} code units of `pending + segment`, never ending on half a surrogate pair. */
const headOf = (pending: string, segment: string): string => {
	const head =
		pending.length >= OVERFLOW_HEAD
			? pending.slice(0, OVERFLOW_HEAD)
			: pending + segment.slice(0, OVERFLOW_HEAD - pending.length);
	const last = head.charCodeAt(head.length - 1);
	return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
};

/** Add text with no break in it to the current line, reporting the line once when it outgrows the limit. */
const append = (state: BoundedLineState, segment: string, out: Array<string | LineOverflow>): void => {
	if (state.discarding || segment.length === 0) return;
	if (state.pending.length + segment.length > state.limit) {
		out.push({ _tag: "LineOverflow", head: headOf(state.pending, segment), limit: state.limit });
		state.pending = "";
		state.discarding = true;
		return;
	}
	state.pending += segment;
};

/** End the current line: emit it, unless it overflowed and was reported already. */
const endLine = (state: BoundedLineState, out: Array<string | LineOverflow>): void => {
	if (!state.discarding) out.push(state.pending);
	state.pending = "";
	state.discarding = false;
};

/**
 * Feed one decoded chunk, returning the lines and overflows it completes.
 *
 * @remarks
 * Splits as core's `Stream.splitLines` does: at LF, CRLF and a lone CR, a CRLF split across two chunks read as one
 * break, and an empty line kept. The text held between chunks is bounded by the limit, whatever the child writes.
 */
export const feed = (state: BoundedLineState, chunk: string): Array<string | LineOverflow> => {
	const out: Array<string | LineOverflow> = [];
	if (chunk.length === 0) return out;
	let from = 0;
	if (state.midCRLF && chunk.charCodeAt(0) === 0x0a) from = 1;
	state.midCRLF = false;
	const breaks = /[\r\n]/g;
	breaks.lastIndex = from;
	for (let match = breaks.exec(chunk); match !== null; match = breaks.exec(chunk)) {
		const index = match.index;
		append(state, chunk.slice(from, index), out);
		endLine(state, out);
		if (chunk.charCodeAt(index) === 0x0d) {
			if (index + 1 === chunk.length) {
				state.midCRLF = true;
				from = chunk.length;
				break;
			}
			from = chunk.charCodeAt(index + 1) === 0x0a ? index + 2 : index + 1;
		} else {
			from = index + 1;
		}
		breaks.lastIndex = from;
	}
	if (from < chunk.length) append(state, chunk.slice(from), out);
	return out;
};

/** The end of the stream: the last line, when it had text, no break after it, and did not overflow. */
export const flush = (state: BoundedLineState): Array<string | LineOverflow> =>
	state.discarding || state.pending.length === 0 ? [] : [state.pending];

/**
 * Split a stream of decoded text into lines, emitting a {@link LineOverflow} in place of any line longer than `limit`
 * UTF-16 code units, so the text held for one line never outgrows the limit.
 */
export const splitLines =
	(limit: number = MAX_FRAME_LENGTH) =>
	<E, R>(self: Stream.Stream<string, E, R>): Stream.Stream<string | LineOverflow, E, R> =>
		Stream.mapAccum(
			self,
			() => make(limit),
			(state, chunk: string) => [state, feed(state, chunk)] as const,
			{ onHalt: flush },
		);

/** Whether a split element is an overflow rather than a line. */
export const isOverflow = (element: string | LineOverflow): element is LineOverflow => typeof element !== "string";

/** The sentence a test client reports an overflow with. */
export const overflowMessage = (overflow: LineOverflow): string =>
	`the server wrote a stdout line longer than ${overflow.limit} UTF-16 code units, which no MCP peer reads as a frame; it began: ${ToolFailure.truncate(overflow.head)}`;
