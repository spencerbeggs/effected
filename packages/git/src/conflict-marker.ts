/**
 * The conflict-marker scan as plain functions over plain values, for a script that runs with nothing installed
 * beside this package: a pre-commit hook, a bootstrap step. This entry point imports nothing, `effect` included.
 *
 * @remarks
 * The rule is git's own (`is_conflict_marker` in diff.c, what `git diff --check` reports as a leftover conflict
 * marker): one of `<`, `=`, `>` or `|` exactly seven times at the start of a line, then whitespace or the line's
 * end. `ConflictMarker.scan` in the root entry point answers the same lines as schema-class values, and
 * `Git.conflictMarkers` reads them from a checkout's files.
 *
 * @packageDocumentation
 */

/**
 * What a conflict-marker line opens in git's conflict layout: `"ours"` (`<<<<<<<`), `"base"` (`|||||||`, written
 * under `merge.conflictStyle=diff3` or `zdiff3`), `"separator"` (`=======`) and `"theirs"` (`>>>>>>>`).
 *
 * @public
 */
export type ConflictMarkerKind = "ours" | "base" | "separator" | "theirs";

/**
 * One conflict-marker line of a text, as a plain object.
 *
 * @remarks
 * A line of seven `=` is also an ordinary Markdown or reStructuredText heading underline, so a caller counting
 * unresolved conflicts in prose counts the `"ours"` and `"theirs"` lines.
 *
 * @public
 */
export interface ConflictMarkerLine {
	/** The line's number in the text, from 1. */
	readonly line: number;
	/** Which marker the line opens with. */
	readonly kind: ConflictMarkerKind;
}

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
 * Which conflict marker `line` opens with, or `undefined` for a line that opens with none: the marker character
 * exactly seven times at the start of the line, then whitespace or the line's end. Eight `<` are not a marker, nor
 * is `=======x`. A `conflict-marker-size` attribute other than 7 is not read.
 *
 * @remarks
 * For a caller that already reads its input line by line. Only the first eight characters are read, and a line
 * terminator left on the line counts as the whitespace after the marker.
 *
 * @example
 * ```ts
 * import { conflictMarkerKind } from "@effected/git/conflict-marker";
 *
 * console.log(conflictMarkerKind("<<<<<<< HEAD"), conflictMarkerKind("<<<<<<<< eight"));
 * // => ours undefined
 * ```
 *
 * @public
 */
export const conflictMarkerKind = (line: string): ConflictMarkerKind | undefined => {
	const char = line[0];
	if (char !== "<" && char !== "|" && char !== "=" && char !== ">") return undefined;
	for (let index = 1; index < MARKER_SIZE; index++) {
		if (line[index] !== char) return undefined;
	}
	return isMarkerSpace(line[MARKER_SIZE]) ? MARKER_KINDS[char] : undefined;
};

/**
 * Every conflict-marker line of `text`, in order, as plain objects.
 *
 * @remarks
 * Pure and synchronous: it reads the text it is handed and nothing else. Lines end at `\n`; a `\r` before it is
 * the whitespace after a marker, so CRLF text reads the same.
 *
 * @example
 * ```ts
 * import { readFileSync } from "node:fs";
 * import { scanConflictMarkers } from "@effected/git/conflict-marker";
 *
 * // A pre-commit check over the files named on the command line.
 * let unresolved = 0;
 * for (const file of process.argv.slice(2)) {
 *   for (const marker of scanConflictMarkers(readFileSync(file, "utf8"))) {
 *     if (marker.kind === "separator") continue;
 *     console.error(`${file}:${marker.line}: leftover conflict marker (${marker.kind})`);
 *     unresolved += 1;
 *   }
 * }
 * process.exitCode = unresolved === 0 ? 0 : 1;
 * ```
 *
 * @public
 */
export const scanConflictMarkers = (text: string): ReadonlyArray<ConflictMarkerLine> => {
	const found: Array<ConflictMarkerLine> = [];
	let line = 1;
	let start = 0;
	while (start <= text.length) {
		const feed = text.indexOf("\n", start);
		const end = feed === -1 ? text.length : feed;
		const kind = conflictMarkerKind(text.slice(start, Math.min(end, start + MARKER_SIZE + 1)));
		if (kind !== undefined) found.push({ line, kind });
		if (feed === -1) break;
		start = feed + 1;
		line++;
	}
	return found;
};
