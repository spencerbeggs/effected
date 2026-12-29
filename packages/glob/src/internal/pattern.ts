// The GlobPattern class: the schema-validated options, the compiled pattern with its total matching, and the metadata a
// directory walker reads. The class sits here, behind GlobPattern.ts, because both facade modules build one round an
// engine they already compiled, which only code beside its private fields can do.
//
// Not a part of the engine: this file imports the engine, and the engine never imports it.

import * as Schema from "effect/Schema";
import { EXPANSION_MAX, MAX_GLOBSTAR_RECURSION, MAX_GLOBSTAR_RECURSION_CEILING, isGuardExceeded } from "./limits.js";
import { Minimatch } from "./minimatch.js";
import type { EngineOptions } from "./types.js";
import { GLOBSTAR } from "./types.js";

/**
 * Matching options for a glob pattern: the full minimatch options surface,
 * schema-validated. Invalid options are a
 * developer wiring error and throw at `make` — a defect at construction; the
 * typed channel stays reserved for malformed patterns.
 *
 * `platform` is explicit and defaults to `"posix"`: the engine never reads
 * ambient process state. `braceExpandMax` is bounded above by the stock
 * budget (100,000) — caps tighten, never raise — which is what keeps a
 * GlobPattern value always defaults-compilable (see {@link GlobPattern.GlobPattern}).
 * `maxGlobstarRecursion` is bounded above at 1,000, a measured stack depth
 * with a margin, so no accepted value makes matching overflow on a default
 * stack.
 *
 * @public
 */
export class GlobPatternOptions extends Schema.Class<GlobPatternOptions>("GlobPatternOptions")({
	/** Do not expand `{x,y}` style braces. */
	nobrace: Schema.optionalKey(Schema.Boolean),
	/** Do not treat a pattern starting with `#` as a comment. */
	nocomment: Schema.optionalKey(Schema.Boolean),
	/** Do not treat a pattern starting with `!` as a negation. */
	nonegate: Schema.optionalKey(Schema.Boolean),
	/**
	 * Read a leading `!(` as the `!(…)` extglob instead of whole-pattern
	 * negation, as picomatch (and so Vitest) does. A plain `!a` still negates, and
	 * `!!(a)` negates once and then reads the extglob. Off by default, which keeps
	 * minimatch's reading. Inert under `noext`. This is parity at that one point,
	 * not with picomatch generally; set `dot` separately to agree with it.
	 * `nonegate: true` also gives picomatch's answer for `!(`, but turns off every
	 * `!` negation.
	 */
	extglobBang: Schema.optionalKey(Schema.Boolean),
	/** Treat `**` the same as `*`. */
	noglobstar: Schema.optionalKey(Schema.Boolean),
	/** Do not expand extglobs like `+(a|b)`. */
	noext: Schema.optionalKey(Schema.Boolean),
	/** Allow matches that start with `.` even if the pattern does not. */
	dot: Schema.optionalKey(Schema.Boolean),
	/** Match case-insensitively. */
	nocase: Schema.optionalKey(Schema.Boolean),
	/** Ignore case only in wildcard portions of the pattern. */
	nocaseMagicOnly: Schema.optionalKey(Schema.Boolean),
	/** Consider braces to be "magic" for the purpose of `hasMagic`. */
	magicalBraces: Schema.optionalKey(Schema.Boolean),
	/** Match a pattern without slashes against the basename of a path that contains slashes. */
	matchBase: Schema.optionalKey(Schema.Boolean),
	/** Invert the results of negated matches. */
	flipNegate: Schema.optionalKey(Schema.Boolean),
	/** Compare a partial path to the pattern: a path is a match as long as the parts present are not contradicted by the pattern. */
	partial: Schema.optionalKey(Schema.Boolean),
	/** Do not collapse multiple `/` into a single `/`. */
	preserveMultipleSlashes: Schema.optionalKey(Schema.Boolean),
	/** Treat `\\` as a path separator, not an escape character. */
	windowsPathsNoEscape: Schema.optionalKey(Schema.Boolean),
	/** For a pattern starting with a UNC path or drive letter in `nocase` mode, keep the root portions as strings instead of case-insensitive regular expressions. */
	windowsNoMagicRoot: Schema.optionalKey(Schema.Boolean),
	/** The level of pre-parse pattern optimization: `0`, `1` or `2`. */
	optimizationLevel: Schema.optionalKey(
		Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 2 })),
	),
	/** The operating system the pattern is interpreted for. Defaults to `"posix"`; only `"win32"` changes behavior, and it is never read from the ambient process. */
	platform: Schema.optionalKey(
		Schema.Literals([
			"posix",
			"aix",
			"android",
			"darwin",
			"freebsd",
			"haiku",
			"linux",
			"openbsd",
			"sunos",
			"win32",
			"cygwin",
			"netbsd",
		]),
	),
	/** Maximum number of `{...}` expansions, from `1` to `100000` (the default and ceiling). */
	braceExpandMax: Schema.optionalKey(
		Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: EXPANSION_MAX })),
	),
	/**
	 * Maximum number of non-adjacent `**` segments the matcher recursively walks
	 * down, from `1` to `1000`; the default is `200`. A walk past the cap is a
	 * documented false negative, never an error.
	 *
	 * @remarks
	 * The walk recurses once per `**` section, so this cap is a stack depth. On
	 * Node 26's default stack the walk first overflowed at about 3,250 sections
	 * with nothing else on the stack, at about 2,100 with 5,000 frames of the
	 * caller's own recursion beneath it, and at about 1,600 under
	 * `--stack-size=500`, half the default. A walk at the ceiling of 1,000 uses
	 * under a third of the default stack and about 62% of the halved one, so it
	 * leaves a margin in each of those cases. A caller running on a smaller
	 * stack still gets an answer, not a throw: {@link GlobPattern.GlobPattern.matches} answers
	 * a stack overflow the way the cap does.
	 */
	maxGlobstarRecursion: Schema.optionalKey(
		Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: MAX_GLOBSTAR_RECURSION_CEILING })),
	),
	/**
	 * Accepted for compatibility, and validated as a positive integer, but it
	 * limits nothing: every extglob is matched by minimatch 11's own matcher,
	 * which has no such cap. Nesting deeper than 256 levels fails at compile
	 * with `NestingDepthExceeded` whatever this is set to.
	 */
	maxExtglobRecursion: Schema.optionalKey(Schema.Number.check(Schema.isInt(), Schema.isGreaterThan(0))),
}) {}

// Conditional-spread bridge: a present-but-undefined optionalKey never happens
// through the schema, but the engine bag must not carry explicit undefined
// either (exactOptionalPropertyTypes).
/** The engine's option bag for `o`, with no key the caller left out. */
export const toEngineOptions = (o?: GlobPatternOptions): EngineOptions => ({
	...(o?.nobrace !== undefined && { nobrace: o.nobrace }),
	...(o?.nocomment !== undefined && { nocomment: o.nocomment }),
	...(o?.nonegate !== undefined && { nonegate: o.nonegate }),
	...(o?.extglobBang !== undefined && { extglobBang: o.extglobBang }),
	...(o?.noglobstar !== undefined && { noglobstar: o.noglobstar }),
	...(o?.noext !== undefined && { noext: o.noext }),
	...(o?.dot !== undefined && { dot: o.dot }),
	...(o?.nocase !== undefined && { nocase: o.nocase }),
	...(o?.nocaseMagicOnly !== undefined && { nocaseMagicOnly: o.nocaseMagicOnly }),
	...(o?.magicalBraces !== undefined && { magicalBraces: o.magicalBraces }),
	...(o?.matchBase !== undefined && { matchBase: o.matchBase }),
	...(o?.flipNegate !== undefined && { flipNegate: o.flipNegate }),
	...(o?.partial !== undefined && { partial: o.partial }),
	...(o?.preserveMultipleSlashes !== undefined && { preserveMultipleSlashes: o.preserveMultipleSlashes }),
	...(o?.windowsPathsNoEscape !== undefined && { windowsPathsNoEscape: o.windowsPathsNoEscape }),
	...(o?.windowsNoMagicRoot !== undefined && { windowsNoMagicRoot: o.windowsNoMagicRoot }),
	...(o?.optimizationLevel !== undefined && { optimizationLevel: o.optimizationLevel }),
	...(o?.platform !== undefined && { platform: o.platform }),
	...(o?.braceExpandMax !== undefined && { braceExpandMax: o.braceExpandMax }),
	...(o?.maxGlobstarRecursion !== undefined && { maxGlobstarRecursion: o.maxGlobstarRecursion }),
	...(o?.maxExtglobRecursion !== undefined && { maxExtglobRecursion: o.maxExtglobRecursion }),
});

// The options a pattern built without any carries: `make`, decode and a member of a `GlobSet.GlobSet`.
const NO_OPTIONS = GlobPatternOptions.make({});

// The effective options as a canonical record for a pattern's `key`: every option at its default dropped, the rest
// in name order. Each row reads one option's effective value and names its default; the `Record` over
// `keyof EngineOptions` makes a new option a compile error here until it has a row. Only `"win32"` is a platform the
// engine reads (every other is POSIX), and only there does `windowsNoMagicRoot` matter, defaulting to `nocase`.
// `maxExtglobRecursion` limits nothing, so it is never kept.
type OptionValue = boolean | number | string;
const OPTION_ROWS: Record<
	keyof EngineOptions,
	(o: EngineOptions) => readonly [value: OptionValue | undefined, fallback: OptionValue]
> = {
	braceExpandMax: (o) => [o.braceExpandMax, EXPANSION_MAX],
	dot: (o) => [o.dot, false],
	extglobBang: (o) => [o.extglobBang, false],
	flipNegate: (o) => [o.flipNegate, false],
	magicalBraces: (o) => [o.magicalBraces, false],
	matchBase: (o) => [o.matchBase, false],
	maxExtglobRecursion: () => [undefined, 0],
	maxGlobstarRecursion: (o) => [o.maxGlobstarRecursion, MAX_GLOBSTAR_RECURSION],
	nobrace: (o) => [o.nobrace, false],
	nocase: (o) => [o.nocase, false],
	nocaseMagicOnly: (o) => [o.nocaseMagicOnly, false],
	nocomment: (o) => [o.nocomment, false],
	noext: (o) => [o.noext, false],
	noglobstar: (o) => [o.noglobstar, false],
	nonegate: (o) => [o.nonegate, false],
	optimizationLevel: (o) => [o.optimizationLevel, 1],
	partial: (o) => [o.partial, false],
	platform: (o) => [o.platform === "win32" ? "win32" : undefined, "posix"],
	preserveMultipleSlashes: (o) => [o.preserveMultipleSlashes, false],
	windowsNoMagicRoot: (o) => [o.platform === "win32" ? o.windowsNoMagicRoot : undefined, o.nocase === true],
	windowsPathsNoEscape: (o) => [o.windowsPathsNoEscape, false],
};
const OPTION_NAMES = (Object.keys(OPTION_ROWS) as ReadonlyArray<keyof EngineOptions>).toSorted();

const effectiveOptions = (o: EngineOptions): Record<string, OptionValue> => {
	const effective: Record<string, OptionValue> = {};
	for (const name of OPTION_NAMES) {
		const [value, fallback] = OPTION_ROWS[name](o);
		if (value !== undefined && value !== fallback) effective[name] = value;
	}
	return effective;
};

// The schema check: compilability under DEFAULT options. Returning the guard
// message string makes it the thrown validation message (a bare false would
// render as "Expected <filter>"). A non-guard throw is programmer error and
// stays a defect.
const compilesUnderDefaults = (source: string): true | string => {
	try {
		new Minimatch(source, {});
		return true;
	} catch (e) {
		if (isGuardExceeded(e)) return e.message;
		throw e;
	}
};

/**
 * One place a walker must read to enumerate a pattern: a directory prefix and
 * whether matches can lie more than one level below it. See
 * {@link GlobPattern.GlobPattern.enumerationRoots}.
 *
 * @public
 */
export interface EnumerationRoot {
	/**
	 * The literal directory prefix in canonical form, slash-terminated: no `.` or
	 * empty segment, and a `..` resolved against the segment before it (a leading
	 * `..` stays). `""` for the walk's own base, so `./src/*.ts` and `src/*.ts`
	 * share the root `src/`.
	 */
	readonly prefix: string;
	/** Whether matches can lie deeper than one level below `prefix` — a globstar, or a magic segment followed by more. */
	readonly deep: boolean;
	/**
	 * Every literal prefix this root's walk covers, as the pattern's alternatives
	 * spell it: its own and those of the roots it absorbs. Matching is
	 * spelling-sensitive, since `./src/*.ts` does not match `src/a.ts`, so a walker
	 * tests a canonical path below `prefix` once per spelling whose canonical
	 * form the path lies in. The spelling replaces that canonical part of the
	 * path. Distinct, never empty, and in pattern order: ordered by the first
	 * brace alternative that spells each one.
	 */
	readonly spellings: ReadonlyArray<string>;
}

/**
 * A literal prefix's canonical form: `.` and empty segments dropped, and a `..`
 * popping the segment before it unless that is a `..` too. A climb above the
 * base keeps its leading `..` segments, so a walker can still refuse it.
 */
const canonicalPrefix = (literals: ReadonlyArray<string>): string => {
	const kept: Array<string> = [];
	for (const segment of literals) {
		if (segment === "" || segment === ".") continue;
		if (segment === ".." && kept.length > 0 && kept[kept.length - 1] !== "..") kept.pop();
		else kept.push(segment);
	}
	return kept.length === 0 ? "" : `${kept.join("/")}/`;
};

// Split on unescaped `/`. A backslash escapes the next character (the engine has
// already turned every `\\` into `/` under windowsPathsNoEscape). Empty segments
// collapse, as the engine collapses `//`, except a leading one, which marks the
// root. A trailing slash adds nothing.
const splitSegments = (pattern: string, preserveMultipleSlashes: boolean): Array<string> => {
	const parts: Array<string> = [];
	let current = "";
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern.charAt(i);
		if (c === "\\" && i + 1 < pattern.length) {
			current += c + pattern.charAt(i + 1);
			i++;
		} else if (c === "/") {
			parts.push(current);
			current = "";
		} else current += c;
	}
	parts.push(current);
	return parts.filter(
		(part, index) => part !== "" || index === 0 || (preserveMultipleSlashes && index < parts.length - 1),
	);
};

const hasUnescapedBrace = (segment: string): boolean => {
	for (let i = 0; i < segment.length; i++) {
		const c = segment.charAt(i);
		if (c === "\\") i++;
		else if (c === "{") return true;
	}
	return false;
};

// A segment's literal value (escapes undone), or undefined when it carries magic. The
// engine itself decides: one all-string part means no magic.
const literalSegment = (segment: string, options: EngineOptions): string | undefined => {
	if (segment === "") return "";
	let set: Minimatch["set"];
	try {
		set = new Minimatch(segment, { ...options, nobrace: true, nonegate: true, nocomment: true, nocase: false }).set;
	} catch (e) {
		// A segment compiled on its own can trip a guard the whole pattern did
		// not (a `..` drops it there): a guard trips only on magic, so it is not
		// a literal. A getter never throws.
		if (isGuardExceeded(e)) return undefined;
		throw e;
	}
	const only = set.length === 1 && set[0]?.length === 1 ? set[0][0] : undefined;
	return typeof only === "string" ? only : undefined;
};

// Under `matchBase` a compiled row of ONE portion matches a path by its basename, at any depth: a walker reads
// from the base, all the way down, to enumerate it. Only the compiled row decides it, never the source: glob pops
// `<p>/..` and merges adjacent globstars, so `x/../*.js` and `**/**` are one-portion rows too.
const isBasenameRow = (engine: Minimatch, row: ReadonlyArray<unknown>): boolean =>
	engine.options.matchBase === true && row.length === 1;

// Set by GlobPattern's static block, which can reach its private fields.
let adoptEngine: (
	source: string,
	engine: Minimatch,
	engineOptions: EngineOptions,
	options: GlobPatternOptions,
) => GlobPattern;

/**
 * A pattern whose engine the caller already compiled, and whose source it already checked under default options:
 * `GlobSet` compiles every member under one budget, and `compileResult` its defaults and its effective engine on one,
 * and each hands its engine over instead of having it built again on the first match. `engineOptions` are the options
 * `engine` was built with, and `options` the value they came from; leave both out for a default-options engine.
 */
export const patternWithEngine = (
	source: string,
	engine: Minimatch,
	engineOptions: EngineOptions = {},
	options: GlobPatternOptions = NO_OPTIONS,
): GlobPattern => adoptEngine(source, engine, engineOptions, options);

/**
 * A compiled glob pattern with a total `matches(candidate)` predicate, plus the
 * metadata a directory walker needs.
 *
 * @remarks
 * The schema IS the domain class. One encoded field, `source`; the compiled
 * matcher lives in a private field the schema never encodes, built lazily for
 * `make`/decode-constructed instances and pre-warmed by
 * {@link GlobPattern.compile}.
 *
 * A GlobPattern value is ALWAYS a pattern that compiles under default options
 * — the schema check enforces it on every construction path. Options refine
 * matching; they do not admit patterns that defaults reject.
 *
 * Matching options default to minimatch's, so `dot` is `false`: `*` and `**`
 * never match a dotfile or a dot-directory. Vitest matches its include and
 * exclude globs with `dot: true`; a pattern meant to agree with it must say
 * so — `GlobPattern.GlobPatternOptions.make({ dot: true })`.
 *
 * @public
 */
export class GlobPattern extends Schema.Class<GlobPattern>("GlobPattern")(
	Schema.Struct({ source: Schema.String }).check(
		Schema.makeFilter((v) => compilesUnderDefaults(v.source), { title: "compilable glob pattern" }),
	),
) {
	#engine: Minimatch | undefined;
	#engineOptions: EngineOptions = {};
	#options: GlobPatternOptions = NO_OPTIONS;
	#key: string | undefined;

	static {
		adoptEngine = (source, engine, engineOptions, options) => {
			const pattern = new GlobPattern({ source }, { disableChecks: true });
			pattern.#engine = engine;
			pattern.#engineOptions = engineOptions;
			pattern.#options = options;
			return pattern;
		};
	}

	// Lazy for make/decode-built instances. The schema check guarantees this
	// cannot throw for them (defaults are the stored options); a throw here is
	// an invariant violation and correctly dies as a defect.
	#engineOf(): Minimatch {
		if (this.#engine === undefined) {
			this.#engine = new Minimatch(this.source, this.#engineOptions);
		}
		return this.#engine;
	}

	/**
	 * Whether `candidate` matches this pattern. Total: never throws. Time is
	 * polynomial, bounded by the recursion cap, so a hostile pattern against a
	 * long candidate can still be slow. The globstar backtracking cap is a
	 * documented false negative (upstream's deliberate correctness-for-security
	 * trade), never an error.
	 *
	 * @remarks
	 * A stack overflow inside the matcher, possible only when a raised
	 * `maxGlobstarRecursion` meets a caller already deep in its own stack or a
	 * runtime with a small one, is answered the way the cap answers: as though
	 * no alternative matched. That is `false` for an ordinary pattern and `true`
	 * for a negated one, which is also what a negated pattern answers when the
	 * cap cuts its walk short. Only a `RangeError` is absorbed; anything else
	 * the engine throws is a defect and propagates.
	 *
	 * Hostile input: matching stays polynomial, and this package does not bound
	 * its total work. A literal segment between two globstars, matched against
	 * a path of 50,000 portions, takes seconds (the package README spells the
	 * pattern out), and brace expansion multiplies the work of compiling and
	 * matching by its alternatives. Matching is synchronous and blocks the
	 * calling thread until it returns, so an in-process timeout cannot cut it
	 * short: wrapped in `Effect.sync` and raced by `Effect.timeout`, a slow match
	 * still runs to completion before the timer can fire. A caller matching a
	 * pattern or a path taken from untrusted input bounds the input before
	 * matching: limit the pattern's length and where it may come from, limit the
	 * candidate's length or portion count, and lower `braceExpandMax` in
	 * {@link GlobPattern.GlobPatternOptions}, which turns a brace product past it (such as
	 * `**\/a/**\/*{a,b}{a,b}…*`, ten groups and 1,024 alternatives, against a
	 * `braceExpandMax` of 100) into a compile-time `ExpansionBudgetExceeded`
	 * failure. A numeric range of 100 or more values (`{0..999}`) is not
	 * expanded, so the budget does not apply to it, except inside a
	 * `!(...)`, `*(...)` or `+(...)` extglob, where it expands. A deadline, where one is
	 * enforced off the calling thread: a worker that is terminated when it
	 * expires, a subprocess, or the host's own request deadline.
	 */
	matches(candidate: string): boolean {
		const engine = this.#engineOf();
		try {
			return engine.match(candidate);
		} catch (e) {
			if (!(e instanceof RangeError)) throw e;
			// The cap's own answer when no alternative is allowed to match.
			return engine.options.flipNegate ? false : engine.negate;
		}
	}

	/**
	 * The options this pattern was compiled with, as they were passed to {@link GlobPattern.compile} or
	 * {@link GlobPattern.compileResult}.
	 *
	 * @remarks
	 * A pattern compiled with no options, built with `make` or decoded answers an empty
	 * `GlobPatternOptions` value, since it matches under the defaults. The value is the one passed in, not a normalised
	 * copy; {@link GlobPattern.GlobPattern.key} is the normalised reading.
	 */
	get options(): GlobPatternOptions {
		return this.#options;
	}

	/**
	 * A stable string naming this pattern's source and its effective options, for a `Map` or a cache of compiled
	 * patterns.
	 *
	 * @remarks
	 * Two patterns with the same source and the same effective options have the same key, whatever order the
	 * options were written in and whether a default was spelled out: an option at its default is left out, so
	 * `{ dot: false }` keys as no options at all. The defaults are `false` for every flag, `optimizationLevel` 1,
	 * `braceExpandMax` 100,000 and `maxGlobstarRecursion` 200. Every `platform` but `"win32"` reads paths as POSIX, so
	 * only `"win32"` is kept, and `windowsNoMagicRoot` is kept only on `"win32"`, where it defaults to `nocase`.
	 * `maxExtglobRecursion` limits nothing and is never kept.
	 *
	 * Equal keys mean the same matcher. Different keys do not prove different answers: options that are inert
	 * together (such as `extglobBang` under `noext`) still key apart. The format is JSON, the source and then the kept
	 * options in name order, such as `["src/*.ts",{"dot":true}]`; treat it as opaque and compare it whole.
	 *
	 * @example
	 * ```ts
	 * import { GlobPattern } from "@effected/glob";
	 * import { Result } from "effect";
	 *
	 * const a = Result.getOrThrow(GlobPattern.compileResult("*.ts", GlobPattern.GlobPatternOptions.make({ dot: true, nocase: false })));
	 * const b = Result.getOrThrow(GlobPattern.compileResult("*.ts", GlobPattern.GlobPatternOptions.make({ dot: true })));
	 * a.key === b.key; // => true
	 * ```
	 */
	get key(): string {
		if (this.#key === undefined) this.#key = JSON.stringify([this.source, effectiveOptions(this.#engineOptions)]);
		return this.#key;
	}

	/**
	 * Whether the pattern contains any magic (wildcards, classes, extglobs, or
	 * a numeric brace range of 100 or more values, which is matched as one
	 * portion rather than expanded, as minimatch 11 does, outside a repeating
	 * or negating extglob).
	 */
	get hasMagic(): boolean {
		return this.#engineOf().hasMagic();
	}

	/** Whether the pattern is a leading-bang whole-pattern negation. */
	get negated(): boolean {
		return this.#engineOf().negate;
	}

	/**
	 * Whether some brace alternative matches a path by its basename, at any
	 * depth: the pattern was compiled with `matchBase` and that alternative
	 * compiles to one path portion. `*.js` then matches `b/d/f/g.js`, and so does
	 * `x/../*.js`, which compiles to `*.js`; `src/*.ts` does not, since it is two
	 * portions and `matchBase` changes nothing about it. Always `false` without
	 * `matchBase`, so for a pattern built by `make`, decode or `FromString`.
	 *
	 * @remarks
	 * Read off the compiled alternatives, the same test matching applies, so it
	 * is exact however the source is spelled. {@link GlobPattern.GlobPattern.enumerationPrefix},
	 * {@link GlobPattern.GlobPattern.enumerationRoots}, {@link GlobPattern.GlobPattern.crossesSegments}
	 * and {@link GlobPattern.GlobPattern.literalPrefix} already account for it. A directory
	 * walker that bounds its reads by the pattern's depth or by hidden names
	 * reads it to know that no such bound holds.
	 */
	get matchesByBasename(): boolean {
		const engine = this.#engineOf();
		return engine.set.some((row) => isBasenameRow(engine, row));
	}

	/**
	 * The longest literal directory prefix: the common run of leading literal
	 * segments across every brace alternative, joined and slash-terminated;
	 * `""` when the first segment carries magic, or when an alternative
	 * matches by basename ({@link GlobPattern.GlobPattern.matchesByBasename}), since its
	 * matches lie anywhere below the base. Designed for directory enumerators.
	 *
	 * @remarks
	 * Meaningful for **non-negated** patterns only. For a negated pattern
	 * ({@link GlobPattern.GlobPattern.negated}), the prefix is still computed from the inner
	 * pattern, but {@link GlobPattern.GlobPattern.matches} inverts the result — so the
	 * pattern can match paths *outside* this prefix. A consumer that bounds
	 * traversal to `enumerationPrefix` (e.g. a walker's descent) will
	 * under-enumerate against a negated pattern; guard on `negated` and do not
	 * use `enumerationPrefix` as the traversal root there — enumerate from `cwd`
	 * or another encompassing root instead. The inversion is not the getter's
	 * semantics to express — check `negated` at the call site.
	 */
	get enumerationPrefix(): string {
		const common = this.#commonLiterals();
		return common.length === 0 ? "" : `${common.join("/")}/`;
	}

	// The common run of leading literal portions across every compiled row: the portions `enumerationPrefix` joins.
	#commonLiterals(): ReadonlyArray<string> {
		const engine = this.#engineOf();
		let common: Array<string> | undefined;
		for (const row of engine.set) {
			const literals: Array<string> = [];
			// A row matched by basename lies anywhere below the base: it has no literal prefix.
			if (!isBasenameRow(engine, row))
				for (const part of row) {
					if (typeof part !== "string") break;
					literals.push(part);
				}
			if (common === undefined) {
				common = literals;
			} else {
				let i = 0;
				while (i < common.length && i < literals.length && common[i] === literals[i]) i++;
				common = common.slice(0, i);
			}
		}
		return common ?? [];
	}

	/**
	 * The literal leading directory segments before the first segment that
	 * carries magic, unescaped, joined with `/` and with no trailing slash. `""`
	 * when the first segment is magic (the base, as for
	 * {@link GlobPattern.GlobPattern.enumerationPrefix}).
	 *
	 * @remarks
	 * Braces are not expanded: an unescaped `{` makes its segment magic, so
	 * `src/{a,b}/*.ts` gives `src` (unless `nobrace` is on). A pattern with no
	 * magic at all gives the whole pattern, so `src/a.ts` gives `src/a.ts`. The
	 * spelling is kept (`./src/**` gives `./src`, `../x/*.ts` gives `../x`), a
	 * root stays (`/*.ts` gives `/`), and an escape is undone (`a\*b/c/*` gives
	 * `a*b/c`). Extglobs, classes and `?` are magic. A comment gives `""`.
	 * Computed under this pattern's options. When an alternative matches by
	 * basename ({@link GlobPattern.GlobPattern.matchesByBasename}) it gives `""`, as
	 * {@link GlobPattern.GlobPattern.enumerationPrefix} does: under `matchBase` a slash-less
	 * `src` also matches `a/src`.
	 *
	 * It returns the pattern's spelling and never folds case: under `nocase`,
	 * `SRC/Lib/**` gives `SRC/Lib`, though the pattern also matches `src/lib/a.ts`.
	 * It is not a safe walk root there on a case-sensitive filesystem.
	 * {@link GlobPattern.GlobPattern.enumerationPrefix} is more conservative: `nocase` turns a
	 * letter segment into a case-insensitive matcher, so it stops there.
	 *
	 * Like {@link GlobPattern.GlobPattern.enumerationPrefix} it reads the inner pattern of a
	 * negated one: guard on {@link GlobPattern.GlobPattern.negated} at the call site.
	 */
	get literalPrefix(): string {
		const engine = this.#engineOf();
		if (engine.comment || engine.empty || this.matchesByBasename) return "";
		const options = engine.options;
		const braces = !options.nobrace;
		const literals: Array<string> = [];
		const segments = splitSegments(engine.pattern, engine.preserveMultipleSlashes);
		for (const segment of segments) {
			if (braces && hasUnescapedBrace(segment)) break;
			const literal = literalSegment(segment, options);
			if (literal === undefined) break;
			literals.push(literal);
		}
		if (literals.length === 1 && literals[0] === "") return "/";
		return literals.join("/");
	}

	/**
	 * Where a walker must read to enumerate this pattern: one root per brace
	 * alternative, each with its own literal directory prefix and its own depth.
	 *
	 * @remarks
	 * Where {@link GlobPattern.GlobPattern.enumerationPrefix} and
	 * {@link GlobPattern.GlobPattern.crossesSegments} fold every alternative into one answer
	 * (the shared prefix, "deep if any is"), this keeps them apart, so
	 * `packages/{a,b}/src/*.ts` reads `packages/a/src/` and `packages/b/src/` —
	 * one level each — rather than all of `packages/`. A root's `prefix`
	 * excludes the final segment of an all-literal alternative (a file name),
	 * so `src/{a,b}.ts` has the single root `src/`. Prefixes are canonical, so
	 * `{src,./src}/*.ts` has the single root `src/` too. Roots are distinct; one
	 * whose prefix lies inside a `deep` root's is dropped, since that root
	 * already reads it, and its spellings join that root's. A prefix that climbs
	 * above the base (a leading `..`) never lies inside the base's own root, so
	 * `{**,../x/*}` keeps `../x/` as a root of its own. Two kept roots never
	 * yield the same file: a shallow root's files lie exactly one level below
	 * it, and no root lies inside a deep one.
	 *
	 * Under `matchBase` an alternative that compiles to one path portion
	 * matches by basename at any depth, so its root is the base `""`, `deep`,
	 * with the spelling `""`: `{*.js,src/*.ts}` has the roots `""` (deep) and
	 * `src/` folded into it.
	 *
	 * Like the other enumerator getters it reads the inner pattern and ignores
	 * whole-pattern negation: guard on {@link GlobPattern.GlobPattern.negated}, and
	 * enumerate a negated pattern from `cwd`.
	 */
	get enumerationRoots(): ReadonlyArray<EnumerationRoot> {
		// Canonical prefix -> whether any alternative under it is deep, and the spellings that reach it.
		const merged = new Map<string, { deep: boolean; spellings: Set<string> }>();
		// Each spelling's first alternative, so a root lists its spellings in pattern order.
		const firstSeen = new Map<string, number>();
		const engine = this.#engineOf();
		for (const row of engine.set) {
			const byBasename = isBasenameRow(engine, row);
			const firstMagic = row.findIndex((part) => typeof part !== "string");
			const literals = (
				byBasename ? [] : firstMagic === -1 ? row.slice(0, -1) : row.slice(0, firstMagic)
			) as Array<string>;
			const deep = byBasename || row.includes(GLOBSTAR) || (firstMagic !== -1 && firstMagic < row.length - 1);
			const prefix = canonicalPrefix(literals);
			const spelling = literals.length === 0 ? "" : `${literals.join("/")}/`;
			if (!firstSeen.has(spelling)) firstSeen.set(spelling, firstSeen.size);
			const entry = merged.get(prefix);
			if (entry === undefined) merged.set(prefix, { deep, spellings: new Set([spelling]) });
			else {
				entry.deep ||= deep;
				entry.spellings.add(spelling);
			}
		}
		// The base's own root holds every prefix below it, but not a climb: `../x/` lies outside the base, so it stays
		// a root of its own, one a walker refuses, and never lends its spelling to the base's walk.
		const inside = (prefix: string, deepPrefix: string): boolean =>
			deepPrefix === "" ? !prefix.startsWith("../") : prefix.startsWith(deepPrefix);
		const kept = [...merged].filter(
			([prefix]) => ![...merged].some(([other, { deep }]) => other !== prefix && deep && inside(prefix, other)),
		);
		// A kept deep root walks every root it absorbed, so it matches under their spellings too.
		return kept.map(([prefix, { deep, spellings: own }]): EnumerationRoot => {
			const all = new Set(own);
			if (deep)
				for (const [other, absorbed] of merged)
					if (other !== prefix && inside(other, prefix)) for (const spelling of absorbed.spellings) all.add(spelling);
			const spellings = [...all].sort((a, b) => (firstSeen.get(a) ?? 0) - (firstSeen.get(b) ?? 0));
			return { prefix, deep, spellings };
		});
	}

	/**
	 * Whether the pattern can match more than one level below
	 * {@link GlobPattern.GlobPattern.enumerationPrefix}: true iff any alternative contains
	 * a globstar, or has more than one segment past that shared prefix, or
	 * (under `matchBase`) compiles to one path portion, which matches by
	 * basename at any depth. The enumerator
	 * uses this to decide between a single-level read and a bounded recursive
	 * descent.
	 *
	 * @remarks
	 * The depth is measured from the prefix every alternative shares, not from
	 * each alternative's own: `{apps,packages}/*` shares the prefix `""` and
	 * matches `apps/a`, two levels below it, so it crosses segments, though
	 * `apps/*` alone does not. {@link GlobPattern.GlobPattern.enumerationRoots} keeps the
	 * alternatives apart instead, for a walker that reads each one's own root.
	 *
	 * Like {@link GlobPattern.GlobPattern.enumerationPrefix}, this reads the inner pattern
	 * and does not account for whole-pattern negation; guard on
	 * {@link GlobPattern.GlobPattern.negated} at the call site.
	 */
	get crossesSegments(): boolean {
		const engine = this.#engineOf();
		// Measured against the SHARED prefix: `{apps,packages}/*` shares `""`, so its matches lie two levels below it,
		// though each alternative alone is one level below its own literal run.
		const shared = this.#commonLiterals().length;
		return engine.set.some((row) => isBasenameRow(engine, row) || row.includes(GLOBSTAR) || row.length > shared + 1);
	}
}
