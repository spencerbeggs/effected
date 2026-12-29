import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Yaml from "@effected/yaml/Yaml";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { ReleaseType } from "./BumpType.js";
import { ChangesetParseError, ChangesetRenderError } from "./errors.js";
import { METADATA_KEY, lineAt, nameProblem, readFrontMatter } from "./internal/frontMatter.js";

/**
 * A changeset's `_` front matter block: arbitrary YAML a changelog module
 * reads, as `@changesets/types`' `ChangesetMeta` (`Record<string, unknown>`).
 *
 * @remarks
 * `@changesets/parse` reads it with valibot's `record`, so an array is kept
 * by its indices (`[1, 2]` is `{ "0": 1, "1": 2 }`) and a `__proto__`,
 * `prototype` or `constructor` key at its top level is dropped. Values are
 * kept as YAML decoded them: an integer past 2^53 stays a `bigint` here,
 * where the oracle's `yaml` rounds it to a `number`.
 *
 * @public
 */
export const ChangesetMetadata = Schema.Record(Schema.String, Schema.Unknown).annotate({
	identifier: "ChangesetMetadata",
	description: "A changeset's _ front matter block",
});

/**
 * The decoded type of {@link (ChangesetMetadata:variable)}.
 *
 * @public
 */
export type ChangesetMetadata = typeof ChangesetMetadata.Type;

/**
 * One parsed changeset: the packages it releases, its summary text, and its
 * `_` metadata block when it has one.
 *
 * @public
 */
export class ParsedChangeset extends Schema.Class<ParsedChangeset>("ParsedChangeset")({
	/** Package name to requested release type, in file order. */
	releases: Schema.ReadonlyMap(Schema.String, ReleaseType),
	/** The markdown after the front matter, trimmed as `@changesets/parse` trims it. */
	summary: Schema.String,
	/** The front matter's `_` block; absent when the file has none. An empty block is `{}`. */
	metadata: Schema.optionalKey(ChangesetMetadata),
}) {}

const fail = (reason: string, line?: number): Result.Result<never, ChangesetParseError> =>
	Result.fail(new ChangesetParseError({ reason, ...(line === undefined ? {} : { line }) }));

const RELEASE_TYPES: ReadonlySet<unknown> = new Set(ReleaseType.literals);

const REASONS = {
	empty: "the file is empty: a changeset needs a front matter block",
	missing: "missing front matter: the file needs a block between two --- lines",
	yaml: "front matter is not valid YAML",
	shape: "front matter must map package names to patch, minor, major or none",
	metadata: 'the front matter\'s "_" metadata block must be a mapping',
} as const;

const parseText = (text: string): Result.Result<ParsedChangeset, ChangesetParseError> => {
	const read = readFrontMatter(text);
	if (!read.ok) {
		const reason = read.problem === "yaml" ? `${REASONS.yaml}: ${read.detail}` : REASONS[read.problem];
		return fail(reason, lineAt(text, read.at.offset));
	}
	const releases = new Map<string, ReleaseType>();
	for (const entry of read.entries) {
		const problem = nameProblem(entry.name);
		if (problem !== undefined)
			return fail(`front matter key ${JSON.stringify(entry.name)}: ${problem}`, lineAt(text, entry.at.offset));
		if (!RELEASE_TYPES.has(entry.type)) {
			return fail(
				`front matter must map package names to patch, minor, major or none: ${entry.name} is not`,
				lineAt(text, entry.at.offset),
			);
		}
		releases.set(entry.name, entry.type as ReleaseType);
	}
	return Result.succeed(
		ParsedChangeset.make({
			releases,
			summary: read.summary,
			...(read.metadata === undefined ? {} : { metadata: read.metadata }),
		}),
	);
};

/**
 * What {@link ChangesetFile.renderResult} writes: the shape
 * {@link ParsedChangeset} reads back.
 *
 * @public
 */
export interface ChangesetFileInput {
	/**
	 * Package name to release type, written in this order. A record is read in
	 * `Object.keys` order, which puts integer-like names first.
	 */
	readonly releases: ReadonlyMap<string, ReleaseType> | Readonly<Record<string, ReleaseType>>;
	/** The markdown after the front matter; written trimmed, as it is read. */
	readonly summary: string;
	/** The `_` metadata block; left out when absent. */
	readonly metadata?: ChangesetMetadata;
}

/** Keys valibot's `record` passes over, so a release under one would never read back. */
const PASSED_OVER: ReadonlySet<string> = new Set(["__proto__", "prototype", "constructor"]);

/**
 * A name as a YAML double-quoted key. JSON's escapes are YAML's, and the
 * characters YAML or the fence reader could take for a line break are
 * escaped as well, so a key always stays on its line.
 */
const quoteKey = (name: string): string =>
	JSON.stringify(name).replace(
		/[\u0085\u2028\u2029\ufeff]/g,
		(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);

const refuse = (reason: string): Result.Result<never, ChangesetRenderError> =>
	Result.fail(new ChangesetRenderError({ reason }));

/** The release entries in the order a parse of the written file returns them. */
const entriesOf = (releases: ChangesetFileInput["releases"]): ReadonlyArray<readonly [string, unknown]> => {
	const ordered: Record<string, unknown> = Object.create(null);
	const source: Iterable<readonly [string, unknown]> =
		releases instanceof Map ? releases : Object.entries(releases as Readonly<Record<string, unknown>>);
	for (const [name, type] of source) ordered[name] = type;
	return Object.entries(ordered);
};

const sameReleases = (
	read: ReadonlyMap<string, ReleaseType>,
	wanted: ReadonlyArray<readonly [string, unknown]>,
): boolean => {
	if (read.size !== wanted.length) return false;
	let index = 0;
	for (const [name, type] of read) {
		const entry = wanted[index++];
		if (entry === undefined || entry[0] !== name || entry[1] !== type) return false;
	}
	return true;
};

const renderText = (changeset: ChangesetFileInput): Result.Result<string, ChangesetRenderError> => {
	const entries = entriesOf(changeset.releases);
	const lines: Array<string> = [];
	for (const [name, type] of entries) {
		const problem =
			name === METADATA_KEY
				? `"${METADATA_KEY}" is the metadata block, never a package`
				: PASSED_OVER.has(name)
					? "the changesets parser passes this key over"
					: nameProblem(name);
		if (problem !== undefined) return refuse(`release ${JSON.stringify(name)}: ${problem}`);
		if (!RELEASE_TYPES.has(type)) {
			return refuse(`release ${JSON.stringify(name)}: ${String(type)} is not patch, minor, major or none`);
		}
		lines.push(`${quoteKey(name)}: ${type as ReleaseType}`);
	}
	let metadataText: string | undefined;
	if (changeset.metadata !== undefined) {
		const written = Yaml.stringifyResult({ [METADATA_KEY]: changeset.metadata });
		if (Result.isFailure(written)) return refuse(`the metadata block: ${written.failure.message}`);
		metadataText = written.success.trimEnd();
		lines.push(metadataText);
	}
	const summary = changeset.summary.trim();
	const text = `---\n${lines.map((line) => `${line}\n`).join("")}---\n${summary === "" ? "" : `\n${summary}\n`}`;
	// The text is read back with the reader `parse` uses: a value that only
	// looks right written, such as metadata whose block text holds a `---`
	// line, fails here instead of in the next reader.
	const read = parseText(text);
	const metadataRead =
		Result.isSuccess(read) && read.success.metadata !== undefined
			? Yaml.stringifyResult({ [METADATA_KEY]: read.success.metadata })
			: undefined;
	const readsBack =
		Result.isSuccess(read) &&
		sameReleases(read.success.releases, entries) &&
		read.success.summary === summary &&
		(metadataText === undefined
			? read.success.metadata === undefined
			: metadataRead !== undefined &&
				Result.isSuccess(metadataRead) &&
				metadataRead.success.trimEnd() === metadataText);
	return readsBack ? Result.succeed(text) : refuse("the written text would not read back as the changeset given");
};

/** Why `name` is not one file directly inside a directory, or `undefined` when it is. */
const fileNameProblem = (name: string): string | undefined => {
	if (name === "" || name === ".md") return "a changeset file name can't be empty";
	if (/[/\\\0]/.test(name)) return "a changeset file name can't hold a path separator or a NUL";
	if (name === "." || name === "..") return "a changeset file name can't be . or ..";
	return undefined;
};

/**
 * Parsing a changeset markdown file: YAML front matter mapping package names
 * to release types, with an optional `_` metadata block, then the summary.
 *
 * @remarks
 * It reads a file exactly as `@changesets/parse` does, so it accepts what
 * that parser accepts and refuses what it refuses: the block is found with
 * its unanchored pattern (leading whitespace and text before the block are
 * accepted), an empty or `null` block has no releases, a scalar block
 * (`false`, `0`) is refused, a key must be 1 to 214 characters, and `_` is
 * the metadata block, never a package. `__test__/ChangesetFile.test.ts`
 * holds the two to agree on every case.
 *
 * @public
 */
export class ChangesetFile {
	/**
	 * Parse a changeset synchronously.
	 *
	 * @param text - The file contents.
	 * @returns A `Result` of the parsed changeset or a {@link ChangesetParseError}.
	 */
	static parseResult(text: string): Result.Result<ParsedChangeset, ChangesetParseError> {
		return parseText(text);
	}

	/**
	 * Parse a changeset synchronously; the same function as {@link ChangesetFile.parseResult}.
	 *
	 * @deprecated Use {@link ChangesetFile.parseResult}, the kit's spelling of a synchronous `Result` primitive.
	 * Scheduled for removal in a later minor.
	 *
	 * @param text - The file contents.
	 * @returns A `Result` of the parsed changeset or a {@link ChangesetParseError}.
	 */
	static parseSync(text: string): Result.Result<ParsedChangeset, ChangesetParseError> {
		return parseText(text);
	}

	/**
	 * Parse a changeset; the `Effect` form of {@link ChangesetFile.parseResult}.
	 *
	 * @param text - The file contents.
	 */
	static readonly parse = Effect.fn("effected.changesets.ChangesetFile.parse")(
		(text: string) => Effect.fromResult(ChangesetFile.parseResult(text)),
		SpanSeal.seal,
	);

	/**
	 * Render a changeset as the text of its file: the front matter, one quoted
	 * `"name": type` line per release and the `_` block when there is
	 * metadata, then a blank line and the summary.
	 *
	 * @remarks
	 * The text is what `@changesets/write` writes for the same releases and
	 * summary, and {@link ChangesetFile.parseResult} reads it back as given: the
	 * same releases in the same order, the summary trimmed, and the same
	 * metadata. An empty `releases` writes `---` twice, as
	 * `changeset add --empty` does, and an empty summary writes nothing after
	 * the front matter.
	 * Each release is checked as the parser checks it, and `_`, `__proto__`,
	 * `prototype` and `constructor`, which the parser never reads as packages,
	 * are refused. The text is then parsed back, so anything that would read
	 * back otherwise, such as metadata whose YAML holds a `---` line, fails
	 * rather than being written.
	 *
	 * @param changeset - The releases, summary and metadata to write.
	 * @returns A `Result` of the file text or a {@link ChangesetRenderError}.
	 */
	static renderResult(changeset: ChangesetFileInput): Result.Result<string, ChangesetRenderError> {
		return renderText(changeset);
	}

	/**
	 * Render a changeset; the `Effect` form of {@link ChangesetFile.renderResult}.
	 *
	 * @param changeset - The releases, summary and metadata to write.
	 */
	static readonly render = Effect.fn("effected.changesets.ChangesetFile.render")(
		(changeset: ChangesetFileInput) => Effect.fromResult(ChangesetFile.renderResult(changeset)),
		SpanSeal.seal,
	);

	/**
	 * Render a changeset and write it to `dir`, as `<name>.md`.
	 *
	 * @remarks
	 * `name` is the changeset's id, with or without its `.md`, and must name a
	 * file directly inside `dir`: a path separator, `.` or `..` is refused
	 * before anything is written. `dir` is created when it is missing, and a
	 * file already there is replaced. Nothing is written when the changeset
	 * does not render.
	 *
	 * @param dir - The directory to write into, usually a workspace's `.changeset`.
	 * @param name - The file's name, such as `brave-lions-dance`.
	 * @param changeset - The releases, summary and metadata to write.
	 * @returns The path written.
	 */
	static readonly write = Effect.fn("effected.changesets.ChangesetFile.write")(function* (
		dir: string,
		name: string,
		changeset: ChangesetFileInput,
	) {
		const problem = fileNameProblem(name);
		if (problem !== undefined) {
			return yield* Effect.fail(new ChangesetRenderError({ reason: `${JSON.stringify(name)}: ${problem}` }));
		}
		const text = yield* Effect.fromResult(ChangesetFile.renderResult(changeset));
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const target = path.join(dir, name.endsWith(".md") ? name : `${name}.md`);
		yield* fs.makeDirectory(dir, { recursive: true });
		yield* fs.writeFileString(target, text);
		return target;
	}, SpanSeal.seal);
}
