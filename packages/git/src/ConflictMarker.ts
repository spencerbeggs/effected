// A pure reader for the conflict-marker lines of a text. It runs no git and reads no file.
//
// The rule is git's own (`is_conflict_marker` in diff.c, what `git diff --check` reports as a leftover conflict
// marker): one of `<`, `=`, `>` or `|` exactly seven times at the start of a line, then whitespace or the line's end.

import { Schema } from "effect";

/** What a conflict-marker line opens, by its character. */
const MARKER_KINDS = { "<": "ours", "|": "base", "=": "separator", ">": "theirs" } as const;
const MARKER_SIZE = 7;

const isMarkerSpace = (char: string | undefined): boolean =>
	char === undefined ||
	char === " " ||
	char === "\t" ||
	char === "\r" ||
	char === "\n" ||
	char === "\v" ||
	char === "\f";

/**
 * Which conflict marker `line` opens with, or `undefined` for a line that opens with none: git's own rule
 * (`is_conflict_marker`, what `git diff --check` reports as a leftover marker), the marker character exactly seven
 * times at the start of the line, then whitespace or the line's end. Eight `<` are not a marker, nor is `=======x`.
 *
 * @internal
 */
export const conflictMarkerKind = (line: string): ConflictMarker["kind"] | undefined => {
	const char = line[0];
	if (char !== "<" && char !== "|" && char !== "=" && char !== ">") return undefined;
	for (let index = 1; index < MARKER_SIZE; index++) {
		if (line[index] !== char) return undefined;
	}
	return isMarkerSpace(line[MARKER_SIZE]) ? MARKER_KINDS[char] : undefined;
};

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
	 * `Git.conflictMarkers` answers the same lines for a checkout's files without the caller reading them.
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
		const found: Array<ConflictMarker> = [];
		let line = 1;
		let start = 0;
		while (start <= text.length) {
			const feed = text.indexOf("\n", start);
			const end = feed === -1 ? text.length : feed;
			const kind = conflictMarkerKind(text.slice(start, Math.min(end, start + MARKER_SIZE + 1)));
			if (kind !== undefined) found.push(ConflictMarker.make({ line, kind }));
			if (feed === -1) break;
			start = feed + 1;
			line++;
		}
		return found;
	}
}
