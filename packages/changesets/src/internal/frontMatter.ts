// A changeset's front matter as @changesets/parse reads it: its fence pattern
// (unanchored, as upstream's is, matched in linear time), the YAML value, the `_` metadata block, and
// the offset of each key, so a finding lands on the key's line. Both the lint
// rules and `ChangesetFile` read through here, so they cannot disagree about
// which files changesets accepts.

import * as Yaml from "@effected/yaml/Yaml";
import * as Result from "effect/Result";

/** JavaScript's `\s`, which `mdRegex` uses: a BOM and every Unicode space included. */
const isSpace = (code: number): boolean =>
	(code >= 9 && code <= 13) ||
	code === 32 ||
	code === 0xa0 ||
	code === 0x1680 ||
	(code >= 0x2000 && code <= 0x200a) ||
	code === 0x2028 ||
	code === 0x2029 ||
	code === 0x202f ||
	code === 0x205f ||
	code === 0x3000 ||
	code === 0xfeff;

/** Where a changeset's front matter sits, as `mdRegex` finds it. */
export interface Fences {
	/** The offset of the opening `---`. */
	readonly open: number;
	/** The text between the fences: `mdRegex`'s first group. */
	readonly block: string;
	/** Everything after the closing `---`: its second group, untrimmed. */
	readonly rest: string;
}

/**
 * `@changesets/parse`'s `mdRegex`, `/\s*---([^]*?)\r?\n\s*---(\s*(?:\n|$)[^]*)/`,
 * matched in linear time. The regex itself backtracks quadratically on a
 * long run of whitespace or newlines with no closing fence.
 *
 * What it matches: the opening `---` is the source's first `---` (any
 * whitespace before it, and any text before that, is passed over; a later
 * `---` can never match where the first did not, since its closing fence
 * would have served the first too). The block ends at the earliest newline,
 * at least three characters on, followed by whitespace and `---`, after
 * which the whitespace runs to the end of the text or holds a newline. A
 * `\r` before that newline is left out of the block. `__test__` holds this
 * to the regex over the corpus and generated inputs.
 */
export const matchFences = (source: string): Fences | undefined => {
	const open = source.indexOf("---");
	if (open === -1) return undefined;
	const n = source.length;
	// wsEnd[i]: the first non-whitespace offset at or after i; nextNl[i]: the first "\n" at or after i.
	const wsEnd = new Int32Array(n + 1);
	const nextNl = new Int32Array(n + 1);
	wsEnd[n] = n;
	nextNl[n] = n;
	for (let i = n - 1; i >= 0; i--) {
		const code = source.charCodeAt(i);
		wsEnd[i] = isSpace(code) ? (wsEnd[i + 1] ?? n) : i;
		nextNl[i] = code === 10 ? i : (nextNl[i + 1] ?? n);
	}
	for (let j = nextNl[open + 3] ?? n; j < n; j = nextNl[j + 1] ?? n) {
		const close = wsEnd[j + 1] ?? n;
		if (!source.startsWith("---", close)) continue;
		const after = close + 3;
		const end = wsEnd[after] ?? n;
		if (end !== n && (nextNl[after] ?? n) >= end) continue;
		const blockEnd = j - 1 >= open + 3 && source.charCodeAt(j - 1) === 13 ? j - 1 : j;
		return { open, block: source.slice(open + 3, blockEnd), rest: source.slice(after) };
	}
	return undefined;
};

/** The front matter key holding a changeset's metadata, never a package. */
export const METADATA_KEY = "_";

/** The longest package name `@changesets/parse` accepts: npm's limit. */
export const MAX_NAME_LENGTH = 214;

/** A span of the source a finding points at. */
export interface Span {
	readonly offset: number;
	readonly length: number;
}

/** One `name: type` entry of the front matter mapping. */
export interface FrontMatterEntry {
	readonly name: string;
	readonly type: unknown;
	readonly at: Span;
}

/** Why `@changesets/parse` would refuse the file as a whole. */
export type FrontMatterProblem = "empty" | "missing" | "yaml" | "shape" | "metadata";

/** The front matter's entries and metadata, or why `@changesets/parse` would refuse the file. */
export type FrontMatterRead =
	| {
			readonly ok: true;
			readonly entries: ReadonlyArray<FrontMatterEntry>;
			/** The `_` block, as a record; absent when the file has none. */
			readonly metadata: Readonly<Record<string, unknown>> | undefined;
			/** The trimmed text after the front matter. */
			readonly summary: string;
	  }
	| {
			readonly ok: false;
			readonly problem: FrontMatterProblem;
			readonly detail: string;
			readonly at: Span;
	  };

/**
 * valibot's `_isValidObjectKey`, which `@changesets/parse`'s `record`
 * schemas use: an own key other than `__proto__`, `prototype` and
 * `constructor`. Any other key is passed over unchecked, value and all.
 */
const isRecordKey = (value: object, key: string): boolean =>
	Object.hasOwn(value, key) && key !== "__proto__" && key !== "prototype" && key !== "constructor";

/** A YAML value as valibot's `record` reads it: own keys only, an array by its indices. */
const recordOf = (value: object): Record<string, unknown> => {
	const out: Record<string, unknown> = {};
	for (const key of Object.keys(value)) {
		if (isRecordKey(value, key)) out[key] = (value as Record<string, unknown>)[key];
	}
	return out;
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Where `name`'s key sits in the block: the first line that starts with it, quoted or not. */
const keySpan = (source: string, blockStart: number, block: string, name: string): Span => {
	const key = new RegExp(`^[ \\t]*(["']?)${escapeRegExp(name)}\\1[ \\t]*:`, "m");
	const found = key.exec(block);
	if (found === null) return { offset: blockStart, length: 0 };
	const lineStart = blockStart + found.index;
	const lineEnd = source.indexOf("\n", lineStart);
	return { offset: lineStart, length: (lineEnd === -1 ? source.length : lineEnd) - lineStart };
};

/**
 * Read a changeset's front matter with `@changesets/parse` 1.1's rules: the
 * trimmed text must be non-empty, its fences must match, and the block must
 * be YAML whose value is `null` (no releases) or an object. An array is an
 * object to it, read by its indices. An `_` key is the metadata block, which
 * must itself be an object; every other key is an entry. A key named
 * `__proto__`, `prototype` or `constructor` is passed over, value unchecked,
 * as valibot's `record` passes it over.
 *
 * Entries are returned unchecked: a name's length and a value's release type
 * are each reader's own check, so the lint rules can report every bad entry.
 */
export const readFrontMatter = (source: string): FrontMatterRead => {
	const whole = { offset: 0, length: 0 };
	if (source.trim() === "") return { ok: false, problem: "empty", detail: "The file is empty.", at: whole };
	const match = matchFences(source);
	if (match === undefined) {
		return {
			ok: false,
			problem: "missing",
			detail: 'No front matter: a changeset starts with a block between two "---" lines.',
			at: whole,
		};
	}
	const block = match.block;
	const blockStart = match.open + 3;
	const fenceSpan = { offset: match.open, length: 3 };
	const summary = match.rest.trim();
	const parsed = Yaml.parseResult(block);
	if (Result.isFailure(parsed)) {
		return {
			ok: false,
			problem: "yaml",
			detail: `The front matter is not valid YAML: ${parsed.failure.message}`,
			at: fenceSpan,
		};
	}
	const value: unknown = parsed.success;
	if (value === null || value === undefined) return { ok: true, entries: [], metadata: undefined, summary };
	if (typeof value !== "object") {
		return {
			ok: false,
			problem: "shape",
			detail: "The front matter must be a mapping of package names to release types.",
			at: fenceSpan,
		};
	}
	let metadata: Record<string, unknown> | undefined;
	// valibot's `object` tests the key with `in`.
	if (METADATA_KEY in value) {
		const raw = (value as Record<string, unknown>)[METADATA_KEY];
		if (raw === null || typeof raw !== "object") {
			return {
				ok: false,
				problem: "metadata",
				detail: `The "${METADATA_KEY}" metadata block must be a mapping.`,
				at: keySpan(source, blockStart, block, METADATA_KEY),
			};
		}
		metadata = recordOf(raw);
	}
	const entries = Object.entries(recordOf(value))
		.filter(([name]) => name !== METADATA_KEY)
		.map(([name, type]) => ({ name, type, at: keySpan(source, blockStart, block, name) }));
	return { ok: true, entries, metadata, summary };
};

/** Why `@changesets/parse` refuses `name` as a package name, or `undefined` when it takes it. */
export const nameProblem = (name: string): string | undefined => {
	if (name.length === 0) return "a package name can't be empty";
	if (name.length > MAX_NAME_LENGTH) return `a package name can't exceed ${MAX_NAME_LENGTH} characters`;
	return undefined;
};

/** The line, counting from 1, that `offset` falls on. */
export const lineAt = (source: string, offset: number): number => {
	let line = 1;
	for (let i = 0; i < offset && i < source.length; i++) if (source.charCodeAt(i) === 10) line++;
	return line;
};
