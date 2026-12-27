/**
 * A bounded line splitter over the chunks of a stream, as a plain state machine.
 *
 * @packageDocumentation
 */

import { ByteOrderMark } from "./ByteOrderMark.js";
import type { LineBreaks } from "./LineIndex.js";

/**
 * A line that outgrew the limit, in the place of the line itself. Emitted once, as soon as the line passes the limit,
 * so a stream that never ends its line is reported without waiting for the break.
 *
 * @public
 */
export interface LineOverflow {
	/** The discriminant, to tell it from a line, which is a string. */
	readonly _tag: "LineOverflow";
	/**
	 * The start of the line, at most {@link LineSplitterReportOptions.head} units of it and never ending inside a
	 * character. Empty unless `head` asked for it.
	 */
	readonly head: string;
	/** The limit the line outgrew, in the splitter's units. */
	readonly limit: number;
}

/**
 * A line of bytes that is not UTF-8, in the place of the line itself. Only a splitter made with
 * {@link LineSplitterStrictOptions.invalidUtf8} emits one.
 *
 * @public
 */
export interface LineNotUtf8 {
	/** The discriminant, to tell it from a line, which is a string. */
	readonly _tag: "LineNotUtf8";
}

/**
 * What every {@link LineSplitter} takes.
 *
 * @public
 */
export interface LineSplitterOptions {
	/**
	 * The most units one line may hold, its line break not counted: UTF-16 code units for
	 * {@link LineSplitter.(text:1) | LineSplitter.text}, bytes for
	 * {@link LineSplitter.(bytes:1) | LineSplitter.bytes}. A line of exactly this length is within it. A fraction is
	 * rounded down, `Infinity` bounds nothing, and `NaN` throws a `RangeError`.
	 */
	readonly limit: number;
	/**
	 * What ends a line, in the terms of {@link LineIndexOptions.lineBreaks}: `"lsp"`, the default, is `\n`, `\r\n` and
	 * a bare `\r`, with a `\r\n` split across two chunks read as one break. `"lf"` is `\n` only, and a `\r` before it
	 * stays in the line.
	 */
	readonly lineBreaks?: Exclude<LineBreaks, "unicode">;
}

/**
 * The options of a splitter that reports a line over the limit instead of passing any of it on.
 *
 * @public
 */
export interface LineSplitterReportOptions extends LineSplitterOptions {
	/**
	 * What happens to a line over the limit.
	 *
	 * - `"fail"`: a {@link LineOverflow} is emitted and the splitter is finished. It reads nothing more, so the caller
	 *   can fail with an error of its own after the lines that came before.
	 * - `"drop"`: a {@link LineOverflow} is emitted, the rest of the line up to its break is dropped, and splitting
	 *   resumes at the next line.
	 */
	readonly overflow: "fail" | "drop";
	/**
	 * How much of an over-long line its {@link LineOverflow} quotes, in the splitter's units. `0` by default: what a
	 * stream carried can be a secret, so nothing of it is kept unless asked for.
	 */
	readonly head?: number;
}

/**
 * {@link LineSplitterReportOptions} for a splitter over bytes that also reports a line that is not UTF-8.
 *
 * @public
 */
export interface LineSplitterStrictOptions extends LineSplitterReportOptions {
	/**
	 * A line that is not UTF-8 is emitted as a {@link LineNotUtf8} instead of with U+FFFD in it, and the lines around
	 * it are untouched.
	 */
	readonly invalidUtf8: "report";
}

/**
 * The options of a splitter that cuts a line over the limit into pieces and loses nothing.
 *
 * @public
 */
export interface LineSplitterTruncateOptions extends LineSplitterOptions {
	/**
	 * Each piece is as long as the limit, or up to three units shorter where the cut would fall inside a character,
	 * and is emitted as soon as it is full. The limit is raised to one whole character (2 code units, or 4 bytes) when
	 * it is less.
	 */
	readonly overflow: "truncate";
	/**
	 * What every piece after the first starts with, so a reader sees that it continues the line above. It is not
	 * counted in the limit. Empty by default.
	 */
	readonly continuation?: string;
}

/**
 * A splitter's state across the chunks of one stream. It is mutable: make one per stream.
 *
 * @typeParam Chunk - what it is fed: `string` or `Uint8Array`
 * @typeParam Line - what it emits: a line as a string, or a report in the place of one
 *
 * @public
 */
export interface ChunkSplitter<Chunk, Line> {
	/** How many units of the line not yet ended are held. Never more than the limit. */
	readonly held: number;
	/**
	 * Feed one chunk.
	 *
	 * @param chunk - the next chunk, copied where it has to be kept, so its memory may be reused
	 * @returns the lines, pieces and reports the chunk completes, in order
	 */
	push(chunk: Chunk): Array<Line>;
	/**
	 * End the stream.
	 *
	 * @returns the last line, when it had text, no break after it, and was not dropped
	 */
	flush(): Array<Line>;
}

const LF = 0x0a;
const CR = 0x0d;

/** What the machine asks of one kind of chunk: reading it, and holding the line not yet ended. */
interface Units<Chunk, Line> {
	/** The fewest units that always hold one whole character. */
	readonly widest: number;
	readonly empty: Chunk;
	readonly at: (chunk: Chunk, index: number) => number;
	readonly slice: (chunk: Chunk, from: number, to: number) => Chunk;
	/** Where the next line break at or after `from` starts, or `-1`. */
	readonly nextBreak: (chunk: Chunk, from: number) => number;
	/** `cut`, or a little less, so that no character is separated there. `unit` reads the line. */
	readonly cutAt: (cut: number, unit: (index: number) => number) => number;
	/** How many units are held. */
	readonly held: () => number;
	readonly heldAt: (index: number) => number;
	readonly hold: (segment: Chunk) => void;
	/** The first `count` held units as text, removed from what is held. */
	readonly take: (count: number) => Line;
	/** What is held and `tail` as text; nothing is held after it. */
	readonly end: (tail: Chunk) => Line;
	/** The first `count` units of what is held and `tail`, without a character cut at the end; nothing is held after it. */
	readonly head: (tail: Chunk, count: number) => string;
}

const isHighSurrogate = (unit: number): boolean => unit >= 0xd800 && unit <= 0xdbff;
const isLowSurrogate = (unit: number): boolean => unit >= 0xdc00 && unit <= 0xdfff;

const TEXT_BREAK = /[\r\n]/g;

const textUnits = (lfOnly: boolean): Units<string, string> => {
	let pending = "";
	const end = (tail: string): string => {
		const line = pending + tail;
		pending = "";
		return line;
	};
	return {
		widest: 2,
		empty: "",
		at: (chunk, index) => chunk.charCodeAt(index),
		slice: (chunk, from, to) => chunk.slice(from, to),
		nextBreak: (chunk, from) => {
			if (lfOnly) return chunk.indexOf("\n", from);
			TEXT_BREAK.lastIndex = from;
			return TEXT_BREAK.exec(chunk)?.index ?? -1;
		},
		cutAt: (cut, unit) => (isHighSurrogate(unit(cut - 1)) && isLowSurrogate(unit(cut)) ? cut - 1 : cut),
		held: () => pending.length,
		heldAt: (index) => pending.charCodeAt(index),
		hold: (segment) => {
			pending += segment;
		},
		take: (count) => {
			const piece = pending.slice(0, count);
			pending = pending.slice(count);
			return piece;
		},
		end,
		head: (tail, count) => {
			const text = end(tail.slice(0, count)).slice(0, count);
			return isHighSurrogate(text.charCodeAt(text.length - 1)) ? text.slice(0, -1) : text;
		},
	};
};

const NO_BYTES = new Uint8Array(0);
const NOT_UTF8: LineNotUtf8 = { _tag: "LineNotUtf8" };

/** A UTF-8 byte that is not the first of its character. */
const isContinuation = (byte: number): boolean => (byte & 0xc0) === 0x80;

/**
 * Bytes, decoded a line at a time. LF and CR never occur inside a UTF-8 sequence, so a split at either never cuts a
 * character, and a line that is not UTF-8 spoils none of the lines around it.
 */
const byteUnits = (lfOnly: boolean, limit: number, report: boolean): Units<Uint8Array, string | LineNotUtf8> => {
	// `ignoreBOM` keeps a U+FEFF that opens a later line; the one that opens the stream is dropped by hand.
	const decoder = new TextDecoder("utf-8", { ignoreBOM: true, fatal: report });
	let buffer: Uint8Array = NO_BYTES;
	let size = 0;
	// Nothing was emitted yet, so a byte-order mark opening the current line opens the stream.
	let first = true;

	const hold = (segment: Uint8Array): void => {
		const need = size + segment.length;
		if (need > buffer.length) {
			// Doubling keeps one-byte chunks linear, and the limit caps it, so nothing past the limit is ever allocated.
			const grown = new Uint8Array(Math.max(need, Math.min(limit, buffer.length * 2)));
			grown.set(buffer.subarray(0, size));
			buffer = grown;
		}
		buffer.set(segment, size);
		size = need;
	};
	/** `bytes` without the byte-order mark of the stream, once. */
	const opened = (bytes: Uint8Array): Uint8Array => {
		if (!first) return bytes;
		first = false;
		return ByteOrderMark.stripBytes(bytes);
	};
	const decode = (bytes: Uint8Array): string | LineNotUtf8 => {
		const line = opened(bytes);
		if (line.length === 0) return "";
		if (!report) return decoder.decode(line);
		try {
			return decoder.decode(line);
		} catch {
			return NOT_UTF8;
		}
	};
	/** What is held and `tail`, as one run of bytes. A line wholly inside one chunk is read from it with no copy. */
	const whole = (tail: Uint8Array): Uint8Array => {
		if (size === 0) return tail;
		hold(tail);
		const bytes = buffer.subarray(0, size);
		buffer = NO_BYTES;
		size = 0;
		return bytes;
	};
	return {
		widest: 4,
		empty: NO_BYTES,
		at: (chunk, index) => chunk[index] as number,
		slice: (chunk, from, to) => chunk.subarray(from, to),
		nextBreak: (chunk, from) => {
			if (lfOnly) return chunk.indexOf(LF, from);
			for (let index = from; index < chunk.length; index++) {
				const byte = chunk[index];
				if (byte === LF || byte === CR) return index;
			}
			return -1;
		},
		cutAt: (cut, unit) => {
			let at = cut;
			while (cut - at < 3 && isContinuation(unit(at))) at--;
			// Four continuation bytes in a row are no character, so there is none to keep whole.
			return isContinuation(unit(at)) ? cut : at;
		},
		held: () => size,
		heldAt: (index) => buffer[index] as number,
		hold,
		take: (count) => {
			const piece = decode(buffer.subarray(0, count));
			buffer.copyWithin(0, count, size);
			size -= count;
			return piece;
		},
		end: (tail) => decode(whole(tail)),
		head: (tail, count) => {
			const bytes = opened(whole(tail.subarray(0, count)).subarray(0, count));
			// A streaming decode holds back the start of a character whose end it was not given.
			return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes, { stream: true });
		},
	};
};

const limitOf = (options: LineSplitterOptions, member: string): number => {
	if (Number.isNaN(options.limit)) {
		throw new RangeError(`LineSplitter.${member}: limit must be a number, received NaN, which would bound nothing`);
	}
	return Math.floor(options.limit);
};

type AnyOptions = LineSplitterReportOptions | LineSplitterTruncateOptions;

/** The one state machine, over either kind of chunk. */
const machine = <Chunk extends string | Uint8Array, Line>(
	units: Units<Chunk, Line>,
	limit: number,
	options: AnyOptions,
): ChunkSplitter<Chunk, Line | string | LineOverflow> => {
	type Out = Array<Line | string | LineOverflow>;
	const max = options.overflow === "truncate" ? Math.max(units.widest, limit) : limit;
	const continuation = options.overflow === "truncate" ? (options.continuation ?? "") : "";
	/** The last chunk ended with a CR, so an LF that opens the next one is the same break. */
	let midCRLF = false;
	/** The current line was reported: its text up to the next break is dropped. */
	let dropping = false;
	/** The current line was cut at least once, so its next piece continues it. */
	let cut = false;
	/** An over-long line finished the splitter. */
	let finished = false;

	const marked = (piece: Line): Line | string => (cut && typeof piece === "string" ? `${continuation}${piece}` : piece);

	/** Emit pieces of the line until what is held and the rest of `segment`, which is returned, fit the limit. */
	const pieces = (segment: Chunk, out: Out): Chunk => {
		let rest = segment;
		while (units.held() + rest.length > max) {
			const held = units.held();
			const text = rest;
			const at = units.cutAt(max, (index) => (index < held ? units.heldAt(index) : units.at(text, index - held)));
			if (at > held) {
				units.hold(units.slice(rest, 0, at - held));
				rest = units.slice(rest, at - held, rest.length);
			}
			out.push(marked(units.take(at)));
			cut = true;
		}
		return rest;
	};

	return {
		get held() {
			return units.held();
		},
		push: (chunk) => {
			const out: Out = [];
			if (finished || chunk.length === 0) return out;
			let from = midCRLF && units.at(chunk, 0) === LF ? 1 : 0;
			midCRLF = false;
			while (from < chunk.length) {
				const index = units.nextBreak(chunk, from);
				const ends = index !== -1;
				let segment = units.slice(chunk, from, ends ? index : chunk.length);
				if (!dropping && units.held() + segment.length > max) {
					if (options.overflow === "truncate") segment = pieces(segment, out);
					else {
						const head = units.head(segment, Math.max(0, Math.floor(options.head ?? 0)));
						out.push({ _tag: "LineOverflow", head, limit });
						if (options.overflow === "fail") {
							finished = true;
							return out;
						}
						dropping = true;
					}
				}
				if (!ends) {
					if (!dropping) units.hold(segment);
					break;
				}
				if (!dropping) out.push(marked(units.end(segment)));
				dropping = false;
				cut = false;
				from = index + 1;
				if (units.at(chunk, index) === CR) {
					if (from === chunk.length) midCRLF = true;
					else if (units.at(chunk, from) === LF) from++;
				}
			}
			return out;
		},
		flush: () => {
			if (units.held() === 0) return [];
			const line = marked(units.end(units.empty));
			cut = false;
			return [line];
		},
	};
};

/**
 * Splits the chunks of a stream into lines without ever holding more than a limit for the line not yet ended,
 * whatever the stream carries.
 *
 * @remarks
 * A line has no length until its break arrives, so a splitter with no bound holds whatever a child process or a peer
 * chooses to send. This one takes the bound and what to do with a line past it: `"fail"`, `"drop"` or `"truncate"`.
 *
 * It is a push machine with no stream library behind it: {@link ChunkSplitter.push} each chunk, then
 * {@link ChunkSplitter.flush} at the end. Where the chunks fall never changes a line: a break, a character and a
 * byte-order mark split across two chunks each read as they would whole. An empty line is a line, and a stream that
 * ends in a break has no empty line after it.
 *
 * {@link LineSplitter.(text:1) | LineSplitter.text} takes text that is already decoded and counts UTF-16 code units.
 * {@link LineSplitter.(bytes:1) | LineSplitter.bytes} takes UTF-8, counts bytes, and decodes each line whole.
 *
 * In an Effect `Stream`, one splitter is the state of a `Stream.mapAccum`, and `flush` its `onHalt`.
 *
 * @example
 * ```ts
 * import { LineSplitter } from "@effected/source";
 *
 * const splitter = LineSplitter.text({ limit: 8, overflow: "truncate", continuation: "> " });
 * splitter.push("one\r"); // ["one"]
 * splitter.push("\ntwo, then"); // ["two, the"]
 * splitter.flush(); // ["> n"]
 * ```
 *
 * @public
 */
export class LineSplitter {
	private constructor() {}

	/**
	 * A splitter over decoded text that cuts a long line into pieces.
	 *
	 * @param options - the limit in UTF-16 code units, and what starts a continued piece
	 */
	static text(options: LineSplitterTruncateOptions): ChunkSplitter<string, string>;
	/**
	 * A splitter over decoded text that reports a long line.
	 *
	 * @param options - the limit in UTF-16 code units, and whether an over-long line ends the splitter or is dropped
	 */
	static text(options: LineSplitterReportOptions): ChunkSplitter<string, string | LineOverflow>;
	static text(options: AnyOptions): ChunkSplitter<string, string | LineOverflow> {
		return machine(textUnits(options.lineBreaks === "lf"), limitOf(options, "text"), options);
	}

	/**
	 * A splitter over UTF-8 bytes that cuts a long line into pieces.
	 *
	 * @remarks
	 * A byte-order mark that opens the stream is dropped, though it counts in the limit, and bytes that are not UTF-8
	 * read as U+FFFD.
	 *
	 * @param options - the limit in bytes, and what starts a continued piece
	 */
	static bytes(options: LineSplitterTruncateOptions): ChunkSplitter<Uint8Array, string>;
	/**
	 * A splitter over UTF-8 bytes that reports a long line and a line that is not UTF-8.
	 *
	 * @param options - the limit in bytes, and whether an over-long line ends the splitter or is dropped
	 */
	static bytes(options: LineSplitterStrictOptions): ChunkSplitter<Uint8Array, string | LineOverflow | LineNotUtf8>;
	/**
	 * A splitter over UTF-8 bytes that reports a long line and reads bytes that are not UTF-8 as U+FFFD.
	 *
	 * @param options - the limit in bytes, and whether an over-long line ends the splitter or is dropped
	 */
	static bytes(options: LineSplitterReportOptions): ChunkSplitter<Uint8Array, string | LineOverflow>;
	static bytes(
		options: AnyOptions | LineSplitterStrictOptions,
	): ChunkSplitter<Uint8Array, string | LineOverflow | LineNotUtf8> {
		const limit = limitOf(options, "bytes");
		const report = "invalidUtf8" in options && options.invalidUtf8 === "report";
		return machine(byteUnits(options.lineBreaks === "lf", limit, report), limit, options);
	}
}
