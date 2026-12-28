// A pure reader for the per-file headers of a git patch (`git diff` output). It runs no git and reads no file.
//
// The header grammar is git's own (diff.c `fill_metainfo` and `run_diff_cmd`, read back by apply.c
// `parse_git_diff_header`), probed against git 2.56:
//
//   - A file's section opens with `diff --git a/<old> b/<new>`. Every line of a hunk begins with ` `, `+`, `-` or
//     `\`, and a binary patch's lines are base85 with no space, so a line beginning `diff --git ` is always a header.
//   - The extended headers follow, in any order git chooses: `old mode`, `new mode`, `deleted file mode`,
//     `new file mode`, `rename from`, `rename to`, `copy from`, `copy to`, `similarity index`,
//     `dissimilarity index` and `index <pre>..<post>[ <mode>]`.
//   - Then `--- <old>` and `+++ <new>` before the hunks, or `GIT binary patch`, or nothing at all (a mode-only
//     change, a pure rename, an empty file).
//   - A path holding a control character, a quote, a backslash or (unless `core.quotePath` is off) a byte above
//     0x7f is written C-quoted: `"a/tab\tname"`, bytes as three-digit octal escapes.
//   - git appends a tab to a `---` / `+++` name that holds a space.

import * as Schema from "effect/Schema";

const DIFF_HEADER = "diff --git ";
const LINE_FEED = 0x0a;

/** Whether `bytes` holds `text` (ASCII) at `at`. */
const startsWithAt = (bytes: Uint8Array, at: number, text: string): boolean => {
	if (at + text.length > bytes.length) return false;
	for (let index = 0; index < text.length; index++) {
		if (bytes[at + index] !== text.charCodeAt(index)) return false;
	}
	return true;
};

const SIMPLE_ESCAPES: Readonly<Record<string, number>> = {
	a: 0x07,
	b: 0x08,
	f: 0x0c,
	n: 0x0a,
	r: 0x0d,
	t: 0x09,
	v: 0x0b,
	"\\": 0x5c,
	'"': 0x22,
};

const isOctalDigit = (char: string | undefined): boolean => char !== undefined && char >= "0" && char <= "7";

/**
 * Reads one name from `text` at `at`: a C-quoted one up to its closing quote, else the rest of the text.
 * Answers the name and the offset after it, or `undefined` for a quoted name that never closes.
 */
const readName = (text: string, at: number): { readonly name: string; readonly end: number } | undefined => {
	if (text[at] !== '"') return { name: text.slice(at), end: text.length };
	const bytes: Array<number> = [];
	const encoder = new TextEncoder();
	let index = at + 1;
	while (index < text.length) {
		const char = text[index] as string;
		if (char === '"') {
			return { name: new TextDecoder().decode(Uint8Array.from(bytes)), end: index + 1 };
		}
		if (char !== "\\") {
			bytes.push(...encoder.encode(char));
			index++;
			continue;
		}
		const next = text[index + 1];
		if (isOctalDigit(next) && isOctalDigit(text[index + 2]) && isOctalDigit(text[index + 3])) {
			bytes.push(Number.parseInt(text.slice(index + 1, index + 4), 8) & 0xff);
			index += 4;
			continue;
		}
		const simple = next === undefined ? undefined : SIMPLE_ESCAPES[next];
		if (simple === undefined) return undefined;
		bytes.push(simple);
		index += 2;
	}
	return undefined;
};

/** `name` without its one-letter `a/` or `b/` prefix, or `undefined` for `/dev/null` and a name with no prefix. */
const stripPrefix = (name: string | undefined): string | undefined =>
	name === undefined || name === "/dev/null" || name[1] !== "/" ? undefined : name.slice(2);

/** The name on a `---` / `+++` line: quoted, or the rest of the line less the tab git adds after a name with a space. */
const fileLineName = (rest: string): string | undefined => {
	if (rest.startsWith('"')) return readName(rest, 0)?.name;
	return rest.endsWith("\t") ? rest.slice(0, -1) : rest;
};

/** The two names of a `diff --git` line, each still prefixed, when the line can be split without guessing. */
const headerNames = (rest: string): { readonly old?: string; readonly new?: string } => {
	if (rest.startsWith('"')) {
		const first = readName(rest, 0);
		if (first === undefined || rest[first.end] !== " ") return {};
		const second = readName(rest, first.end + 1);
		return second === undefined ? { old: first.name } : { old: first.name, new: second.name };
	}
	// An unquoted old name followed by a quoted new one: the quote after a space starts it.
	const quoted = rest.indexOf(' "');
	if (quoted !== -1 && rest.endsWith('"')) {
		const second = readName(rest, quoted + 1);
		if (second !== undefined && second.end === rest.length) return { old: rest.slice(0, quoted), new: second.name };
	}
	// Both unquoted. Outside a rename or a copy (which carry their own lines) the two names are the same text, so
	// the line is `a/<name> b/<name>` and splits at its middle; a name holding ` b/` cannot mislead that.
	if ((rest.length - 1) % 2 === 0) {
		const half = (rest.length - 1) / 2;
		const left = rest.slice(0, half);
		const right = rest.slice(half + 1);
		if (rest[half] === " " && left.slice(1) === right.slice(1)) return { old: left, new: right };
	}
	return {};
};

const isZeroId = (id: string): boolean => id.length > 0 && [...id].every((char) => char === "0");

/**
 * One file of a git patch, read from its header.
 *
 * @remarks
 * `preimage` and `postimage` are the blob ids on the file's `index <pre>..<post>` line, which is as long as the
 * patch wrote it: full ids for a patch made with `--full-index`, as `Git.workTreePatch` makes them, abbreviated
 * ones otherwise. git writes no `index` line for a file whose content did not change (a mode-only change, a rename
 * with no edit), so both are then absent, as `preimage` is for an added file and `postimage` for a deleted one.
 * `Git.workTreePatchEntries` fills the two for an unchanged file from the tree the patch was read against.
 *
 * A change of file type (a regular file replaced by a symbolic link) is two entries with one `path`: a deletion,
 * then an addition.
 *
 * @public
 */
export class GitPatchEntry extends Schema.Class<GitPatchEntry>("GitPatchEntry")({
	/** The path the patch leaves the file at, relative to the work tree's root; for a deletion, the path removed. */
	path: Schema.String,
	/** The path the file is renamed or copied from, set only for `"renamed"` and `"copied"`. */
	oldPath: Schema.optionalKey(Schema.String),
	/** What the patch does to the file. A mode-only change is `"modified"`. */
	status: Schema.Literals(["added", "deleted", "modified", "renamed", "copied"]),
	/** The file's mode after the patch (`100644`, `100755`, `120000`, `160000`), when the header names one. */
	mode: Schema.optionalKey(Schema.String),
	/** The file's mode before the patch, when the header names one. */
	oldMode: Schema.optionalKey(Schema.String),
	/** The id of the blob the patch applies to; absent for an added file and for a header with no `index` line. */
	preimage: Schema.optionalKey(Schema.String),
	/** The id of the blob the patch produces; absent for a deleted file and for a header with no `index` line. */
	postimage: Schema.optionalKey(Schema.String),
	/** Whether the file travels as a binary patch. */
	binary: Schema.Boolean,
}) {}

interface Draft {
	readonly header: string;
	status: GitPatchEntry["status"];
	from?: string | undefined;
	to?: string | undefined;
	minus?: string | undefined;
	plus?: string | undefined;
	oldMode?: string;
	newMode?: string;
	indexMode?: string;
	preimage?: string;
	postimage?: string;
	binary: boolean;
}

const finish = (draft: Draft): GitPatchEntry | undefined => {
	const names = headerNames(draft.header);
	const path =
		draft.to ??
		stripPrefix(draft.plus) ??
		(draft.status === "deleted" ? stripPrefix(draft.minus) : undefined) ??
		stripPrefix(names.new) ??
		stripPrefix(draft.minus) ??
		stripPrefix(names.old);
	if (path === undefined) return undefined;
	const mode = draft.status === "deleted" ? undefined : (draft.newMode ?? draft.indexMode);
	const oldMode = draft.status === "added" ? undefined : (draft.oldMode ?? draft.indexMode);
	return GitPatchEntry.make({
		path,
		status: draft.status,
		binary: draft.binary,
		...(draft.from !== undefined && (draft.status === "renamed" || draft.status === "copied")
			? { oldPath: draft.from }
			: {}),
		...(mode !== undefined ? { mode } : {}),
		...(oldMode !== undefined ? { oldMode } : {}),
		...(draft.preimage !== undefined && !isZeroId(draft.preimage) ? { preimage: draft.preimage } : {}),
		...(draft.postimage !== undefined && !isZeroId(draft.postimage) ? { postimage: draft.postimage } : {}),
	});
};

/** The extended-header lines that carry a value, each with what it sets on the draft. */
const HEADER_LINES: ReadonlyArray<readonly [prefix: string, read: (draft: Draft, rest: string) => void]> = [
	[
		"old mode ",
		(draft, rest) => {
			draft.oldMode = rest;
		},
	],
	[
		"new mode ",
		(draft, rest) => {
			draft.newMode = rest;
		},
	],
	[
		"deleted file mode ",
		(draft, rest) => {
			draft.status = "deleted";
			draft.oldMode = rest;
		},
	],
	[
		"new file mode ",
		(draft, rest) => {
			draft.status = "added";
			draft.newMode = rest;
		},
	],
	[
		"rename from ",
		(draft, rest) => {
			draft.status = "renamed";
			draft.from = readName(rest, 0)?.name;
		},
	],
	[
		"rename to ",
		(draft, rest) => {
			draft.status = "renamed";
			draft.to = readName(rest, 0)?.name;
		},
	],
	[
		"copy from ",
		(draft, rest) => {
			draft.status = "copied";
			draft.from = readName(rest, 0)?.name;
		},
	],
	[
		"copy to ",
		(draft, rest) => {
			draft.status = "copied";
			draft.to = readName(rest, 0)?.name;
		},
	],
	[
		"index ",
		(draft, rest) => {
			const space = rest.indexOf(" ");
			const ids = space === -1 ? rest : rest.slice(0, space);
			const dots = ids.indexOf("..");
			if (dots === -1) return;
			draft.preimage = ids.slice(0, dots);
			draft.postimage = ids.slice(dots + 2);
			if (space !== -1) draft.indexMode = rest.slice(space + 1);
		},
	],
	[
		"--- ",
		(draft, rest) => {
			draft.minus = fileLineName(rest);
		},
	],
	[
		"+++ ",
		(draft, rest) => {
			draft.plus = fileLineName(rest);
		},
	],
];

/** Reads one extended-header line into `draft`; answers whether the file's header ends with it. */
const readHeaderLine = (draft: Draft, line: string): boolean => {
	if (line.startsWith("@@")) return true;
	if (line === "GIT binary patch" || line.startsWith("Binary files ")) {
		draft.binary = true;
		return true;
	}
	const known = HEADER_LINES.find(([prefix]) => line.startsWith(prefix));
	if (known === undefined) return false;
	known[1](draft, line.slice(known[0].length));
	// The hunks follow the `+++` line.
	return known[0] === "+++ ";
};

/**
 * Reads a git patch without applying it.
 *
 * @remarks
 * Pure: no git process and no file. It reads the patch's per-file headers only, never a hunk, so its cost is one
 * pass over the bytes. It expects git's own patch format with the default `a/` and `b/` path prefixes, which
 * `Git.workTreePatch` pins.
 *
 * @public
 */
export class GitPatch {
	private constructor() {}

	/**
	 * Every file `patch` covers, in the patch's order: its path, what happens to it, its modes, and the blob ids
	 * its `index` line names ({@link GitPatchEntry}).
	 *
	 * @remarks
	 * The `postimage` id is the id of the blob the patch produces at `path`, so comparing it with `Git.hashFile` of
	 * the working file says whether the file already holds exactly what the patch would write, without applying
	 * anything. A file section whose header names no path this reader can recover is left out; git writes none.
	 *
	 * @example
	 * ```ts
	 * import { Git, GitPatch } from "@effected/git";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const git = yield* Git;
	 *   const patch = yield* git.workTreePatch("/work/notes", "HEAD");
	 *   return GitPatch.entries(patch).map((entry) => `${entry.status} ${entry.path}`);
	 * });
	 * ```
	 */
	static entries(patch: Uint8Array | string): ReadonlyArray<GitPatchEntry> {
		const bytes = typeof patch === "string" ? new TextEncoder().encode(patch) : patch;
		const decoder = new TextDecoder();
		const entries: Array<GitPatchEntry> = [];
		let draft: Draft | undefined;
		let inHeader = false;
		const close = () => {
			if (draft === undefined) return;
			const entry = finish(draft);
			if (entry !== undefined) entries.push(entry);
			draft = undefined;
		};
		let start = 0;
		while (start < bytes.length) {
			let end = bytes.indexOf(LINE_FEED, start);
			if (end === -1) end = bytes.length;
			if (startsWithAt(bytes, start, DIFF_HEADER)) {
				close();
				draft = {
					header: decoder.decode(bytes.subarray(start + DIFF_HEADER.length, end)),
					status: "modified",
					binary: false,
				};
				inHeader = true;
			} else if (inHeader && draft !== undefined) {
				if (readHeaderLine(draft, decoder.decode(bytes.subarray(start, end)))) inHeader = false;
			}
			start = end + 1;
		}
		close();
		return entries;
	}
}
