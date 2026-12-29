import * as LineSplitter from "@effected/source/LineSplitter";
import * as Stream from "effect/Stream";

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

/**
 * Split a stream of decoded text into lines, cutting any line longer than `limit` UTF-16 code units into marked
 * pieces, so the text held for one line never outgrows the limit, whatever the child writes.
 */
export const splitLines =
	(limit: number) =>
	<E, R>(self: Stream.Stream<string, E, R>): Stream.Stream<string, E, R> =>
		Stream.mapAccum(
			self,
			() => LineSplitter.text({ limit, overflow: "truncate", continuation: CONTINUATION }),
			(splitter, chunk: string) => [splitter, splitter.push(chunk)] as const,
			{ onHalt: (splitter) => splitter.flush() },
		);
