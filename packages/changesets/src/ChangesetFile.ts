import { Effect, Result, Schema } from "effect";
import { ReleaseType } from "./BumpType.js";
import { ChangesetParseError } from "./errors.js";
import { lineAt, nameProblem, readFrontMatter } from "./internal/frontMatter.js";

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
	static parseSync(text: string): Result.Result<ParsedChangeset, ChangesetParseError> {
		return parseText(text);
	}

	/**
	 * Parse a changeset; the `Effect` form of {@link ChangesetFile.parseSync}.
	 *
	 * @param text - The file contents.
	 */
	static readonly parse = Effect.fn("ChangesetFile.parse")((text: string) =>
		Effect.fromResult(ChangesetFile.parseSync(text)),
	);
}
