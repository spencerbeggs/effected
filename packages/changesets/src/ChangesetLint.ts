import type * as LintContext from "@effected/markdown/LintContext";
import type * as LintDiagnostic from "@effected/markdown/LintDiagnostic";
import * as LintRule from "@effected/markdown/LintRule";
import * as MarkdownLint from "@effected/markdown/MarkdownLint";
import { nameProblem, readFrontMatter } from "./internal/frontMatter.js";

const RELEASE_TYPES: ReadonlySet<unknown> = new Set(["major", "minor", "patch", "none"]);

const TAGS = ["changeset", "front-matter"] as const;

/**
 * A front matter value as a diagnostic quotes it. Never throws: YAML decodes an integer past 2^53 as a bigint, which
 * `JSON.stringify` refuses, at the top level or nested, so a rule reports the value instead of crashing on it.
 */
const showValue = (value: unknown): string => {
	if (typeof value === "bigint") return String(value);
	try {
		return JSON.stringify(value, (_key, v: unknown) => (typeof v === "bigint" ? String(v) : v)) ?? String(value);
	} catch {
		return Object.prototype.toString.call(value);
	}
};

/** The entries of a front matter `@changesets/parse` accepts; none when it refuses one, which `frontMatter` reports. */
const entriesOf = (context: LintContext.LintContext) => {
	const read = readFrontMatter(context.source);
	return read.ok ? read.entries : [];
};

const frontMatter = LintRule.LintRule.make({
	names: ["changeset-front-matter", "CF001"],
	description: "A changeset starts with a front matter block of YAML mapping package names to release types",
	tags: [...TAGS],
	check: (context, report) => {
		const read = readFrontMatter(context.source);
		if (!read.ok) report(context.diagnostic({ at: read.at, detail: read.detail }));
	},
});

const packageName = LintRule.LintRule.make({
	names: ["changeset-package-name", "CF002"],
	description: "Every front matter key names a package",
	tags: [...TAGS],
	check: (context, report) => {
		for (const entry of entriesOf(context)) {
			const problem = nameProblem(entry.name);
			if (problem === undefined) continue;
			report(
				context.diagnostic({
					at: entry.at,
					detail: `${JSON.stringify(entry.name)} is not a package name: ${problem}.`,
				}),
			);
		}
	},
});

const releaseType = LintRule.LintRule.make({
	names: ["changeset-release-type", "CF003"],
	description: "Every front matter value is major, minor, patch or none",
	tags: [...TAGS],
	check: (context, report) => {
		for (const entry of entriesOf(context)) {
			if (RELEASE_TYPES.has(entry.type)) continue;
			report(
				context.diagnostic({
					at: entry.at,
					detail: `${entry.name}: ${showValue(entry.type)} is not a release type; use major, minor, patch or none.`,
					context: entry.name,
				}),
			);
		}
	},
});

/**
 * Options for {@link ChangesetLint.lint}: `MarkdownLint`'s parse options,
 * plus the rules to run.
 *
 * @public
 */
export interface ChangesetLintOptions extends MarkdownLint.MarkdownLintOptions {
	/**
	 * The workspace's package names. When given, the
	 * {@link ChangesetLint.knownPackages} rule runs over them; without them,
	 * a name is never checked against the workspace.
	 */
	readonly packages?: Iterable<string> | undefined;
	/** Rules run after the defaults: a house style's own, for example. */
	readonly rules?: ReadonlyArray<LintRule.LintRule> | undefined;
	/**
	 * The default set to run, replacing {@link ChangesetLint.defaults}; pass
	 * `[]` to run only `rules`.
	 */
	readonly defaults?: ReadonlyArray<LintRule.LintRule> | undefined;
}

/**
 * Lint rules for changeset files that hold under any house style: only what
 * the changesets tool itself refuses a file for, as `@changesets/parse`
 * reads one, plus, when the workspace's names are given, that each named
 * package exists.
 *
 * @remarks
 * Each rule is an `@effected/markdown` `LintRule`, so one definition
 * runs in `MarkdownLint` and, through `MarkdownlintAdapter`, in markdownlint
 * and markdownlint-cli2. A house style (section headings, summary layout)
 * is not here: pass its rules as `rules`, or beside these to
 * `MarkdownlintAdapter.rules`.
 *
 * The rules, named in their own scheme: `CF` for changeset front matter.
 *
 * - `CF001` `changeset-front-matter`: the file is not empty, has a front
 *   matter block between `---` lines, the block is YAML, its value is empty
 *   (`null`) or a mapping, and an `_` metadata block, when present, is a
 *   mapping. The block is found with `@changesets/parse`'s own pattern, which
 *   allows leading whitespace and does not require the block at the start of
 *   the file. A scalar such as `false` or `0` is refused, as
 *   `@changesets/parse` refuses it.
 * - `CF002` `changeset-package-name`: every key is a package name, which
 *   `@changesets/parse` checks only as non-empty and at most 214 characters,
 *   and neither does this check more: an npm-name check would refuse files
 *   changesets accepts. `_` is the metadata block, never a package.
 * - `CF003` `changeset-release-type`: every value is `major`, `minor`,
 *   `patch` or `none`.
 * - `CF004` `changeset-known-package`, from
 *   {@link ChangesetLint.knownPackages}: every key names a package of the
 *   workspace. It runs only when the names are given.
 *
 * An empty front matter and an empty summary are both legal: they are what
 * `changeset add --empty` writes. The `_` block holds arbitrary metadata a
 * changelog module reads; no rule looks inside it. `CF002` to `CF004` read only a front
 * matter `CF001` accepts, so a broken block is reported once.
 * `__test__/ChangesetLint.test.ts` holds the defaults to `@changesets/parse`:
 * a file it parses fails none of them, and a file it refuses fails one.
 *
 * @example
 * ```ts
 * import { MarkdownlintAdapter } from "@effected/markdown/MarkdownlintAdapter";
 * import { ChangesetLint } from "@effected/changesets/lint";
 *
 * // .markdownlint-cli2.mjs
 * export default { customRules: MarkdownlintAdapter.rules(ChangesetLint.defaults) };
 * ```
 *
 * @public
 */
export class ChangesetLint {
	/** `CF001`: a front matter block of YAML, a mapping when not empty, with `_` a mapping when present. */
	static readonly frontMatter: LintRule.LintRule = frontMatter;
	/** `CF002`: every key names a package. */
	static readonly packageName: LintRule.LintRule = packageName;
	/** `CF003`: every value is a release type. */
	static readonly releaseType: LintRule.LintRule = releaseType;

	/** The default rules, `CF001` to `CF003`, in that order. */
	static readonly defaults: ReadonlyArray<LintRule.LintRule> = [frontMatter, packageName, releaseType];

	/**
	 * `CF004` `changeset-known-package`: every front matter key names one of
	 * `packages`, the workspace's package names.
	 *
	 * @param packages - The workspace's package names.
	 */
	static knownPackages(packages: Iterable<string>): LintRule.LintRule {
		const known = new Set(packages);
		return LintRule.LintRule.make({
			names: ["changeset-known-package", "CF004"],
			description: "Every front matter key names a package of the workspace",
			tags: [...TAGS],
			check: (context, report) => {
				for (const entry of entriesOf(context)) {
					if (nameProblem(entry.name) !== undefined || known.has(entry.name)) continue;
					report(
						context.diagnostic({
							at: entry.at,
							detail: `${entry.name} is not a package of this workspace.`,
							context: entry.name,
						}),
					);
				}
			},
		});
	}

	/**
	 * Lint one changeset file's text: `MarkdownLint.lint` over
	 * {@link ChangesetLint.defaults} (or `options.defaults`), then
	 * {@link ChangesetLint.knownPackages} when `options.packages` is given,
	 * then `options.rules`. Line numbers count the whole file, front matter
	 * included.
	 *
	 * @param source - The changeset file's text.
	 * @param options - The rules and the parse options.
	 */
	static lint(source: string, options?: ChangesetLintOptions): ReadonlyArray<LintDiagnostic.LintDiagnostic> {
		const { packages, rules, defaults, ...parse } = options ?? {};
		return MarkdownLint.MarkdownLint.lint(
			source,
			[
				...(defaults ?? ChangesetLint.defaults),
				...(packages === undefined ? [] : [ChangesetLint.knownPackages(packages)]),
				...(rules ?? []),
			],
			parse,
		);
	}
}
