// The test clients' stdout lines: `@effected/source`'s bounded splitter over decoded text, in place of core's
// `Stream.splitLines`, which holds a line until its break arrives however long it grows. A line past the cap is a frame
// no MCP peer reads, so it is reported once and dropped rather than cut.
import * as LineSplitter from "@effected/source/LineSplitter";
import * as Stream from "effect/Stream";
import { ToolFailure } from "../ToolFailure.js";
import { MAX_FRAME_LENGTH } from "./StdinFrames.js";

/** How much of an over-long line its {@link LineOverflow} keeps for its report, in UTF-16 code units. */
export const OVERFLOW_HEAD = 200;

/**
 * Split a stream of decoded text into lines, emitting a {@link LineOverflow} in place of any line longer than `limit`
 * UTF-16 code units (default core's stdio frame cap, 16 Mi), so the text held for one line never outgrows the limit.
 */
export const splitLines =
	(limit: number = MAX_FRAME_LENGTH) =>
	<E, R>(self: Stream.Stream<string, E, R>): Stream.Stream<string | LineSplitter.LineOverflow, E, R> =>
		Stream.mapAccum(
			self,
			() => LineSplitter.text({ limit, overflow: "drop", head: OVERFLOW_HEAD }),
			(splitter, chunk: string) => [splitter, splitter.push(chunk)] as const,
			{ onHalt: (splitter) => splitter.flush() },
		);

/** Whether a split element is an overflow rather than a line. */
export const isOverflow = (element: string | LineSplitter.LineOverflow): element is LineSplitter.LineOverflow =>
	typeof element !== "string";

/** The sentence a test client reports an overflow with. */
export const overflowMessage = (overflow: LineSplitter.LineOverflow): string =>
	`the server wrote a stdout line longer than ${overflow.limit} UTF-16 code units, which no MCP peer reads as a frame; it began: ${ToolFailure.truncate(overflow.head)}`;
