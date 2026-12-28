// The conflict-marker lines of a text as schema-class values. The scan itself is `conflict-marker.ts`, the
// dependency-free entry point; this module only lifts its plain objects into the class. It runs no git and reads no
// file.

import * as Schema from "effect/Schema";
import { scanConflictMarkers } from "./conflict-marker.js";

/**
 * One conflict-marker line of a text.
 *
 * @remarks
 * `kind` is what the line opens in git's conflict layout: `"ours"` (`<<<<<<<`), `"base"` (`|||||||`, written
 * under `merge.conflictStyle=diff3` or `zdiff3`), `"separator"` (`=======`) and `"theirs"` (`>>>>>>>`). A line of
 * seven `=` is also an ordinary Markdown or reStructuredText heading underline, so a caller counting unresolved
 * conflicts in prose counts the `"ours"` and `"theirs"` lines. The rule is git's own: the marker character exactly
 * seven times at the start of the line, then whitespace or the line's end; a `conflict-marker-size` attribute other
 * than 7 is not read.
 *
 * @public
 */
export class ConflictMarker extends Schema.Class<ConflictMarker>("ConflictMarker")({
	/** The line's number in the text, from 1. */
	line: Schema.Number,
	/** Which marker the line opens with. */
	kind: Schema.Literals(["ours", "base", "separator", "theirs"]),
}) {
	/**
	 * Every conflict-marker line of `text`, in order.
	 *
	 * @remarks
	 * Pure: it reads the text it is handed, so it serves a file already in memory or one no repository tracks.
	 * `Git.conflictMarkers` answers the same lines for a checkout's files without the caller reading them, and
	 * `scanConflictMarkers` from `@effected/git/conflict-marker` answers them as plain objects from an entry point
	 * that imports nothing, for a script that runs without `effect` installed.
	 *
	 * @example
	 * ```ts
	 * import { ConflictMarker } from "@effected/git";
	 *
	 * const markers = ConflictMarker.scan("a\n<<<<<<< ours\nb\n=======\nc\n>>>>>>> theirs\n");
	 * console.log(markers.map((marker) => `${marker.line}:${marker.kind}`));
	 * // => ["2:ours", "4:separator", "6:theirs"]
	 * ```
	 */
	static scan(text: string): ReadonlyArray<ConflictMarker> {
		return scanConflictMarkers(text).map((marker) => ConflictMarker.make(marker));
	}
}
