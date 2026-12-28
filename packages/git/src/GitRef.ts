// A pure validator for git ref names: branch names, tag names and full
// refnames, by git's own rules. No spawn, no service, no regex.
//
// The rules are git's (v2.56.0), read from the source and probed against
// `git check-ref-format`:
//
//   - refs.c `refname_disposition` and `check_refname_component` judge one
//     `/`-separated component: a byte is end-of-component (`/`, NUL), a `.`
//     that rejects a preceding `.` (`..`), a `{` that rejects a preceding `@`
//     (`@{`), a bad character (ASCII controls 0x00-0x1F, DEL 0x7F, SP, `:`,
//     `?`, `[`, `\`, `^`, `~`) or `*` (bad unless a refspec pattern, which
//     this module never accepts). A component may not be empty, start with
//     `.` or end with `.lock`. Every byte at or above 0x80 is acceptable, so
//     any non-ASCII character is too.
//   - refs.c `check_or_sanitize_refname` judges the whole name: the name `@`
//     alone is refused, every component is checked left to right, the LAST
//     component may not end with `.` (a middle one may: `a./b` is valid), and
//     without `REFNAME_ALLOW_ONELEVEL` a name needs two components.
//   - refs.c `check_branch_ref` (behind `git check-ref-format --branch`, `git
//     branch`, `git switch -c`) refuses a leading `-` and the name `HEAD`, then
//     checks `refs/heads/<name>`; refs.c `check_tag_ref` (behind `git tag`)
//     does the same over `refs/tags/<name>`. Under that prefix the one-level
//     and lone-`@` rules never fire.
//
// git scans left to right and stops at the first failure; this module reports
// that same first failure, so a name with two problems names the one git
// would have hit first.

import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import type * as SchemaAST from "effect/SchemaAST";

/**
 * The rule a ref name breaks, named for git's own check.
 *
 * @remarks
 * A closed union, one member per refusal in git's refs.c, so a caller can
 * switch over it exhaustively:
 *
 * - `"empty"` — the name is the empty string.
 * - `"whitespace-or-control"` — an ASCII control character (including tab,
 *   newline and DEL) or a space. Non-ASCII whitespace such as U+00A0 is
 *   accepted, as it is by git, which judges bytes.
 * - `"double-dot"` — `..` anywhere.
 * - `"forbidden-char"` — any of `~ ^ : ? * [ \`.
 * - `"at-brace"` — `@{` anywhere (git's reflog syntax).
 * - `"empty-component"` — `a//b`, or a leading or trailing `/`.
 * - `"component-leading-dot"` — a `/`-separated component starts with `.`.
 * - `"component-lock-suffix"` — a component ends with `.lock`.
 * - `"trailing-dot"` — the name ends with `.`.
 * - `"leading-dash"` — a branch or tag name starts with `-`.
 * - `"head"` — a branch or tag name is exactly `HEAD`.
 * - `"lone-at"` — a full refname is exactly `@` (a branch or tag `@` is valid).
 * - `"one-level"` — a full refname has one component and `allowOneLevel` is off.
 *
 * @public
 */
export type GitRefProblem =
	| "empty"
	| "whitespace-or-control"
	| "double-dot"
	| "forbidden-char"
	| "at-brace"
	| "empty-component"
	| "component-leading-dot"
	| "component-lock-suffix"
	| "trailing-dot"
	| "leading-dash"
	| "head"
	| "lone-at"
	| "one-level";

/**
 * Options for {@link GitRef.refNameProblem} and {@link GitRef.isRefName}.
 *
 * @public
 */
export interface GitRefNameOptions {
	/**
	 * Accept a one-component name such as `main` or `HEAD`, as
	 * `git check-ref-format --allow-onelevel` does. Defaults to `false`, as
	 * git's does: a full refname needs two components (`refs/x`).
	 */
	readonly allowOneLevel?: boolean;
}

// The forbidden-char set of refname_disposition (value 4 above SP, plus the
// `*` of value 5).
const FORBIDDEN = new Set([":", "?", "[", "\\", "^", "~", "*"]);

const LOCK_SUFFIX = ".lock";

// check_refname_component over one component, `name.slice(start, end)`.
// `end === start` is the empty component.
const componentProblem = (name: string, start: number, end: number): GitRefProblem | undefined => {
	let last = "";
	for (let i = start; i < end; i++) {
		const ch = name[i] as string;
		const code = ch.charCodeAt(0);
		if (code <= 0x20 || code === 0x7f) return "whitespace-or-control";
		if (ch === "." && last === ".") return "double-dot";
		if (ch === "{" && last === "@") return "at-brace";
		if (FORBIDDEN.has(ch)) return "forbidden-char";
		last = ch;
	}
	if (end === start) return "empty-component";
	if (name[start] === ".") return "component-leading-dot";
	if (end - start >= LOCK_SUFFIX.length && name.endsWith(LOCK_SUFFIX, end)) return "component-lock-suffix";
	return undefined;
};

// check_or_sanitize_refname's component loop and trailing-dot check, without
// the lone-`@` and one-level rules, which the caller applies. Returns the
// first problem and the component count.
const componentsProblem = (name: string): { readonly problem: GitRefProblem | undefined; readonly count: number } => {
	let start = 0;
	let count = 0;
	for (;;) {
		const slash = name.indexOf("/", start);
		const end = slash === -1 ? name.length : slash;
		const problem = componentProblem(name, start, end);
		if (problem !== undefined) return { problem, count };
		count++;
		if (slash === -1) break;
		start = slash + 1;
	}
	return { problem: name.endsWith(".") ? "trailing-dot" : undefined, count };
};

// check_branch_ref and check_tag_ref share one shape: a leading `-` and `HEAD`
// first, then the name under a two-component prefix.
const shorthandProblem = (name: string): Option.Option<GitRefProblem> => {
	if (name === "") return Option.some("empty");
	if (name.startsWith("-")) return Option.some("leading-dash");
	if (name === "HEAD") return Option.some("head");
	return Option.fromUndefinedOr(componentsProblem(name).problem);
};

const refNameProblem = (name: string, options?: GitRefNameOptions): Option.Option<GitRefProblem> => {
	if (name === "") return Option.some("empty");
	if (name === "@") return Option.some("lone-at");
	const { problem, count } = componentsProblem(name);
	if (problem !== undefined) return Option.some(problem);
	if (options?.allowOneLevel !== true && count < 2) return Option.some("one-level");
	return Option.none();
};

const DESCRIPTIONS: { readonly [K in GitRefProblem]: string } = {
	empty: "is empty",
	"whitespace-or-control": "contains a space or an ASCII control character",
	"double-dot": "contains `..`",
	"forbidden-char": "contains one of `~ ^ : ? * [ \\`",
	"at-brace": "contains `@{`",
	"empty-component": "has an empty path component (`//`, or a leading or trailing `/`)",
	"component-leading-dot": "has a path component starting with `.`",
	"component-lock-suffix": "has a path component ending with `.lock`",
	"trailing-dot": "ends with `.`",
	"leading-dash": "starts with `-`",
	head: "is `HEAD`",
	"lone-at": "is `@`",
	"one-level": "has only one path component",
};

// A filter with no `toJsonSchema` fragment is dropped from JSON Schema output
// together with its annotations (core's toJsonSchemaDocument `compileCheck`
// returns `undefined` for such a `Filter`), and `.annotate` on a checked schema
// writes to its LAST check (SchemaAST `annotate`). So the filter declares the
// documented "constraint omitted" fragment, `[{}, true]`: the rule has no JSON
// Schema form, the output is marked approximate exactly as before, and a
// consumer's title, description and examples on the check now survive. The
// filter carries no title of its own: it would emit into every consumer's
// document and collide with the title they set on their own string. The
// failure message comes from the returned string, not from an annotation.
const filterBy = (problemOf: (name: string) => Option.Option<GitRefProblem>, what: string) =>
	Schema.makeFilter(
		(name: string) =>
			Option.match(problemOf(name), {
				onNone: () => undefined,
				onSome: (problem) => `not a valid ${what}: ${DESCRIPTIONS[problem]}`,
			}),
		{ toJsonSchema: () => [{}, true] },
	);

/**
 * Validates git ref names by git's own rules, with no git process: branch
 * names, tag names and full refnames.
 *
 * @remarks
 * Pure: it reads a string, spawns nothing and needs no service, so a code path
 * that cannot run git (a config decoder, a runtime with no Node built-ins) can
 * refuse a bad name before it reaches a git command line. Each check reports
 * the FIRST rule broken, in the order git scans, as a {@link GitRefProblem}.
 *
 * The rules are git's refs.c: `check_refname_component` and
 * `check_or_sanitize_refname` for the format, `check_branch_ref` and
 * `check_tag_ref` for the shorthand forms. A differential test holds them to
 * the installed `git check-ref-format`.
 *
 * What it does not do: interpret a branch shorthand. Inside a repository,
 * `git check-ref-format --branch @{-1}` expands to the previous branch's name
 * before checking it; here `@{-1}` is refused as `"at-brace"`, which is git's
 * answer outside a repository. It also does not ask whether a ref EXISTS.
 *
 * @example
 * ```ts
 * import { GitRef } from "@effected/git";
 * import { Option } from "effect";
 *
 * console.log(GitRef.isBranchName("release/1.x"));
 * // => true
 * console.log(Option.getOrUndefined(GitRef.branchNameProblem("feature..x")));
 * // => double-dot
 * ```
 *
 * @public
 */
export class GitRef {
	private constructor() {}

	/**
	 * Why `name` is not a valid branch name, or `Option.none()` when it is;
	 * the answer `git check-ref-format --branch <name>` gives outside a
	 * repository.
	 *
	 * @remarks
	 * git refuses a leading `-` and the name `HEAD`, then checks
	 * `refs/heads/<name>`. So `@`, `a@b`, `HEAD/x` and a one-component name
	 * such as `main` are all valid branch names.
	 *
	 * @example
	 * ```ts
	 * import { GitRef } from "@effected/git";
	 * import { Option } from "effect";
	 *
	 * console.log(Option.getOrUndefined(GitRef.branchNameProblem("HEAD")));
	 * // => head
	 * ```
	 */
	static readonly branchNameProblem: (name: string) => Option.Option<GitRefProblem> = shorthandProblem;

	/**
	 * Whether `name` is a valid branch name: {@link GitRef.branchNameProblem}
	 * is `Option.none()`.
	 */
	static isBranchName(name: string): boolean {
		return Option.isNone(shorthandProblem(name));
	}

	/**
	 * Why `name` is not a valid tag name, or `Option.none()` when it is; the
	 * check `git tag <name>` runs.
	 *
	 * @remarks
	 * The same rules as a branch name, under `refs/tags/`: git's
	 * `check_tag_ref` and `check_branch_ref` refuse the same names, because
	 * neither prefix can make a name valid or invalid.
	 */
	static readonly tagNameProblem: (name: string) => Option.Option<GitRefProblem> = shorthandProblem;

	/**
	 * Whether `name` is a valid tag name: {@link GitRef.tagNameProblem} is
	 * `Option.none()`.
	 */
	static isTagName(name: string): boolean {
		return Option.isNone(shorthandProblem(name));
	}

	/**
	 * Why `name` is not a valid full refname, or `Option.none()` when it is;
	 * the answer of `git check-ref-format [--allow-onelevel] <name>`.
	 *
	 * @remarks
	 * A full refname is what git stores (`refs/heads/main`), so the shorthand
	 * rules do not apply: a leading `-` and `HEAD` are fine here (with
	 * `allowOneLevel`). The name `@` alone is refused, and without
	 * `allowOneLevel` so is any one-component name.
	 *
	 * @example
	 * ```ts
	 * import { GitRef } from "@effected/git";
	 * import { Option } from "effect";
	 *
	 * console.log(Option.getOrUndefined(GitRef.refNameProblem("main")));
	 * // => one-level
	 * console.log(Option.isNone(GitRef.refNameProblem("main", { allowOneLevel: true })));
	 * // => true
	 * ```
	 */
	static refNameProblem(name: string, options?: GitRefNameOptions): Option.Option<GitRefProblem> {
		return refNameProblem(name, options);
	}

	/**
	 * Whether `name` is a valid full refname: {@link GitRef.refNameProblem}
	 * is `Option.none()`.
	 */
	static isRefName(name: string, options?: GitRefNameOptions): boolean {
		return Option.isNone(refNameProblem(name, options));
	}

	/**
	 * A short English clause for a problem, written to follow the name in a
	 * message.
	 *
	 * @example
	 * ```ts
	 * import { GitRef } from "@effected/git";
	 *
	 * console.log(`'a..b' ${GitRef.describe("double-dot")}`);
	 * // => 'a..b' contains `..`
	 * ```
	 */
	static describe(problem: GitRefProblem): string {
		return DESCRIPTIONS[problem];
	}

	/**
	 * The branch-name rule as a reusable Schema filter, to `.check()` onto a
	 * string schema of your own; its failure message names the rule broken.
	 *
	 * @remarks
	 * Reach for it when the field needs annotations or other checks:
	 * `Schema.String.annotate({ title, description, examples }).check(GitRef.branchNameCheck)`.
	 * The annotations survive into `Schema.toJsonSchemaDocument` output, and so
	 * do annotations added after it with `.annotate`: the filter declares the
	 * "constraint omitted" JSON Schema fragment (`[{}, true]`), because git's
	 * rules have no JSON Schema form. A hand-written `Schema.makeFilter` with no
	 * `toJsonSchema` fragment drops every annotation placed on it from the
	 * generated document, silently.
	 *
	 * @example
	 * ```ts
	 * import { GitRef } from "@effected/git";
	 * import { Schema } from "effect";
	 *
	 * const Branch = Schema.String.annotate({ title: "Branch", examples: ["main"] }).check(GitRef.branchNameCheck);
	 * console.log(JSON.stringify(Schema.toJsonSchemaDocument(Branch).schema));
	 * // => {"type":"string","title":"Branch","examples":["main"]}
	 * ```
	 */
	static readonly branchNameCheck: SchemaAST.Filter<string> = filterBy(shorthandProblem, "branch name");

	/**
	 * The tag-name rule as a reusable Schema filter, to `.check()` onto a
	 * string schema of your own; its failure message names the rule broken.
	 *
	 * @remarks
	 * Composes like {@link GitRef.branchNameCheck}, and keeps annotations in
	 * JSON Schema output the same way.
	 */
	static readonly tagNameCheck: SchemaAST.Filter<string> = filterBy(shorthandProblem, "tag name");

	/**
	 * A string schema that accepts exactly the valid branch names, its failure
	 * message naming the rule broken.
	 *
	 * @remarks
	 * A checked `Schema.String`, not a brand: it validates a config field or
	 * an input, and the decoded value is still a plain `string`.
	 *
	 * Annotating it is safe: `GitRef.BranchName.annotate({ title, description, examples })`
	 * keeps all three in `Schema.toJsonSchemaDocument` output. To compose it
	 * with other checks, or to annotate before checking, use
	 * {@link GitRef.branchNameCheck} on your own string schema instead.
	 *
	 * @example
	 * ```ts
	 * import { GitRef } from "@effected/git";
	 * import { Schema } from "effect";
	 *
	 * const Config = Schema.Struct({ branch: GitRef.BranchName });
	 * console.log(Schema.decodeUnknownSync(Config)({ branch: "main" }).branch);
	 * // => main
	 * ```
	 */
	static readonly BranchName: Schema.String = Schema.String.check(GitRef.branchNameCheck);

	/**
	 * A string schema that accepts exactly the valid tag names, its failure
	 * message naming the rule broken.
	 *
	 * @remarks
	 * Annotating it is safe, as for {@link GitRef.BranchName}; the reusable
	 * filter is {@link GitRef.tagNameCheck}.
	 */
	static readonly TagName: Schema.String = Schema.String.check(GitRef.tagNameCheck);
}
