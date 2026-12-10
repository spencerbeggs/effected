import { Stream } from "effect";

/**
 * What a piece of a cut line starts with: every piece after the first, so a reader sees where the line was cut and that
 * the piece continues the line above it.
 *
 * @remarks
 * U+21AA is not whitespace and nothing the runner's comparisons skip, so a piece that begins `::` reads `↪ ::` and is
 * no workflow command to the runner. Each piece is still its own log line, and every log line is neutralized on the
 * way out, so the safety does not rest on the mark.
 */
export const CONTINUATION = "↪ ";

/** A splitter's state across chunks: the text of the line not yet ended, and how the last chunk ended. */
export interface LineSplitter {
	/** The current line's text since its last piece, never longer than the limit once a chunk is fed. */
	pending: string;
	/** The last chunk ended with a CR, so an LF that opens the next chunk is the same line break. */
	midCRLF: boolean;
	/** The current line has been cut at least once, so its next piece is a continuation. */
	cut: boolean;
	/** The most UTF-16 code units one piece carries, its mark aside. */
	readonly limit: number;
}

/** A fresh splitter. A limit below 2 is raised to 2, so a cut can always keep a surrogate pair whole. */
export const make = (limit: number): LineSplitter => ({
	pending: "",
	midCRLF: false,
	cut: false,
	limit: Math.max(2, Math.floor(limit)),
});

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/** Emit one piece of the current line, marked when it continues a cut. */
const piece = (state: LineSplitter, text: string, out: Array<string>): void => {
	out.push(state.cut ? `${CONTINUATION}${text}` : text);
};

/**
 * Add text with no line break in it to the current line, emitting a piece each time the line outgrows the limit.
 *
 * @remarks
 * The concatenation is bounded by the limit plus the segment, never by the line. A cut never separates the two halves
 * of a surrogate pair: when it would, it falls one code unit short, so a piece is a well-formed string. The text
 * arrives decoded, so a cut never falls inside a UTF-8 sequence either.
 */
const append = (state: LineSplitter, segment: string, out: Array<string>): void => {
	let rest = segment;
	while (state.pending.length + rest.length > state.limit) {
		const held = state.pending.length;
		const at = (index: number): number =>
			index < held ? state.pending.charCodeAt(index) : rest.charCodeAt(index - held);
		let cut = state.limit;
		if (isHighSurrogate(at(cut - 1)) && isLowSurrogate(at(cut))) cut -= 1;
		if (cut >= held) {
			piece(state, state.pending + rest.slice(0, cut - held), out);
			rest = rest.slice(cut - held);
			state.pending = "";
		} else {
			piece(state, state.pending.slice(0, cut), out);
			state.pending = state.pending.slice(cut);
		}
		state.cut = true;
	}
	state.pending += rest;
};

/** End the current line: emit what is left of it, a continuation when it was cut. */
const endLine = (state: LineSplitter, out: Array<string>): void => {
	piece(state, state.pending, out);
	state.pending = "";
	state.cut = false;
};

const BREAK = /[\r\n]/g;

/**
 * Feed one decoded chunk, returning the lines and pieces it completes.
 *
 * @remarks
 * Splits as core's `Stream.splitLines` does: at LF, CRLF and a lone CR, with a CRLF split across two chunks read as
 * one break, and an empty line kept. Past the limit a line is cut into pieces, the first as written and each later one
 * marked with {@link CONTINUATION}.
 */
export const feed = (state: LineSplitter, chunk: string): Array<string> => {
	const out: Array<string> = [];
	if (chunk.length === 0) return out;
	let from = 0;
	if (state.midCRLF && chunk.charCodeAt(0) === 0x0a) from = 1;
	state.midCRLF = false;
	BREAK.lastIndex = from;
	for (let match = BREAK.exec(chunk); match !== null; match = BREAK.exec(chunk)) {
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
		BREAK.lastIndex = from;
	}
	if (from < chunk.length) append(state, chunk.slice(from), out);
	return out;
};

/** The end of the stream: the last line, when it had text and no break after it. */
export const flush = (state: LineSplitter): Array<string> => {
	if (state.pending.length === 0) return [];
	const out: Array<string> = [];
	endLine(state, out);
	return out;
};

/**
 * Split a stream of decoded text into lines, cutting any line longer than `limit` UTF-16 code units into marked
 * pieces, so the text held for one line never outgrows the limit, whatever the child writes.
 */
export const splitLines =
	(limit: number) =>
	<E, R>(self: Stream.Stream<string, E, R>): Stream.Stream<string, E, R> =>
		Stream.mapAccum(
			self,
			() => make(limit),
			(state, chunk: string) => [state, feed(state, chunk)] as const,
			{
				onHalt: flush,
			},
		);
