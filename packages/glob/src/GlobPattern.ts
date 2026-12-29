/**
 * One glob pattern: the compiles, the pattern class with its total `matches` and the metadata a directory walker reads,
 * the options, the escapes, and the error every compile of the package fails with.
 *
 * @packageDocumentation
 */

// Cycle firewall: this module imports the engine; the engine never imports
// it. The engine throws raw GuardExceeded records at compile time; ONLY the
// two facade modules materialize them into the typed GlobPatternError.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";
import { compileBudget } from "./internal/ast.js";
import { escape as engineEscape } from "./internal/escape.js";
import { isGuardExceeded } from "./internal/limits.js";
import { Minimatch, alternativeCount as engineAlternativeCount } from "./internal/minimatch.js";
import type { GlobPatternOptions } from "./internal/pattern.js";
import { GlobPattern, patternWithEngine, toEngineOptions } from "./internal/pattern.js";
import { unescape as engineUnescape } from "./internal/unescape.js";

export type { EnumerationRoot } from "./internal/pattern.js";
export { GlobPattern, GlobPatternOptions } from "./internal/pattern.js";

/**
 * Typed failure raised when a glob pattern trips a compile-time guard:
 * over-length, brace-expansion budget exhaustion, nesting past the depth
 * cap, or a pattern portion whose regular expression the runtime rejects
 * (`InvalidRegExp`: one too large for the runtime's regexp engine, such as
 * about 32,000 literal characters and a wildcard in one portion; `limit` and
 * `actual` are both 0, since no cap was passed), or the work of one compile
 * past its budget (`CompileBudgetExceeded`, limit 8,000,000 units, its
 * regexps and matcher graphs together: a brace expansion that gives each of
 * thousands of alternatives its own POSIX class regexp, such as
 * `[[:alpha:]]{0..99}{0..99}`, which minimatch 11 compiles, or its own copy
 * of a numeric range kept whole; a `GlobSet.GlobSet` is one compile; or limit 256,
 * one portion holding more than 256 Unicode properties, such as
 * `[[:print:]]` 257 times). Options that change a regexp (`nocase`, `dot`)
 * share one budget with the default-options check, so such a compile fits
 * about half of what a default-options compile does. Malformed input is never a defect — this is the only failure the
 * package's fallible boundaries ({@link GlobPattern.compile} and
 * `GlobSet.compile`) can produce.
 *
 * @public
 */
export class GlobPatternError extends Schema.TaggedError<GlobPatternError>()("GlobPatternError", {
	/** The pattern source that was rejected. */
	pattern: Schema.String,
	/**
	 * Which guard tripped: pattern length, brace-expansion budget, nesting
	 * depth, an unbuildable regexp, or the regexp work of one compile.
	 */
	reason: Schema.Literals([
		"PatternTooLong",
		"ExpansionBudgetExceeded",
		"NestingDepthExceeded",
		"InvalidRegExp",
		"CompileBudgetExceeded",
	]),
	/** The cap the pattern exceeded (0 for `InvalidRegExp`). */
	limit: Schema.Number,
	/** The measured value that exceeded `limit` (0 for `InvalidRegExp`). */
	actual: Schema.Number,
}) {
	override get message(): string {
		const shown = this.pattern.length > 64 ? `${this.pattern.slice(0, 64)}…` : this.pattern;
		return `glob pattern ${JSON.stringify(shown)} rejected: ${this.reason} (limit ${this.limit}, actual ${this.actual})`;
	}
}

/**
 * Compile a pattern under the given options, synchronously — the package's
 * fallible boundary in its primitive form. Compilation is pure
 * string→predicate work with no IO, no services and no async step, so the
 * sync form is the real primitive and {@link GlobPattern.compile} is
 * derived from it.
 *
 * Total: never throws for pattern input. Guard trips (over-length,
 * expansion budget, nesting depth) come back as a `Result` failure holding
 * {@link GlobPattern.GlobPatternError}; invalid *options* never reach here (they throw
 * at `GlobPattern.GlobPatternOptions.make`, a wiring defect).
 *
 * The pattern must also compile under DEFAULT options, whatever the
 * effective options are — permissive options (say `nobrace` over a brace
 * bomb) do not admit a defaults-rejected pattern; the same typed error
 * surfaces instead. Both compiles share one compile budget, so options that
 * change a regexp (`nocase`, `dot`) fit about half of what a default-options
 * compile does before failing typed with `CompileBudgetExceeded`.
 *
 * @remarks
 * For synchronous call sites that cannot host an Effect — a lint-staged
 * handler, a config predicate — this removes the
 * `Effect.runSync(Effect.result(...))` escape hatch: pair it with
 * `Result.isSuccess` and read `.success` directly. Effect call sites should
 * prefer {@link GlobPattern.compile}, which carries the tracing span.
 *
 * @example
 * ```ts
 * import { GlobPattern } from "@effected/glob";
 * import { Result } from "effect";
 *
 * const compiled = GlobPattern.compileResult("src/*.ts");
 * if (Result.isSuccess(compiled)) {
 * 	compiled.success.matches("src/index.ts"); // => true
 * }
 * ```
 *
 * @public
 */
export function compileResult(
	source: string,
	options?: GlobPatternOptions,
): Result.Result<GlobPattern, GlobPatternError> {
	const engineOptions = toEngineOptions(options);
	return Result.try({
		try: () => {
			// Defaults first (the value invariant), then the effective engine;
			// with no options set the defaults engine is the effective one. Both
			// are one compile, on one budget: built on a budget each, a `nocase`
			// pattern did twice the work one budget allows (a validation source
			// both share is checked once). The defaults engine just ran the
			// schema check's own compile, so the class is built unchecked.
			const budget = compileBudget();
			const defaults = new Minimatch(source, {}, budget);
			const engine = Object.keys(engineOptions).length === 0 ? defaults : new Minimatch(source, engineOptions, budget);
			return patternWithEngine(source, engine, engineOptions, options);
		},
		catch: (e) => {
			// Only a guard trip is a typed failure; anything else rethrows as a defect.
			if (isGuardExceeded(e)) {
				return new GlobPatternError({ pattern: source, reason: e.reason, limit: e.limit, actual: e.actual });
			}
			throw e;
		},
	});
}

/**
 * Compile a pattern under the given options — the package's fallible
 * boundary, and the form Effect call sites should reach for. Guard trips
 * (over-length, expansion budget, nesting depth, an unbuildable regexp) fail typed with
 * {@link GlobPattern.GlobPatternError}; invalid options never reach here (they throw at
 * `GlobPattern.GlobPatternOptions.make`, a wiring defect).
 *
 * Defined in terms of {@link GlobPattern.compileResult} — synchronous
 * callers can use that variant directly. Same semantics, same errors; this
 * form adds only the `GlobPattern.compile` tracing span.
 *
 * @public
 */
export const compile = Effect.fn("effected.glob.GlobPattern.compile")(function* (
	source: string,
	options?: GlobPatternOptions,
) {
	return yield* Effect.fromResult(compileResult(source, options));
}, SpanSeal.seal);

/**
 * How many alternatives a compile of `source` under `options` matches, counted
 * without compiling it: the distinct results of its brace expansion, after
 * a leading `!` is read, so `{a,b}/{c,d}` is 4 and `{a,b}{c,d}{e,f}{g,h}{i,j}`
 * is 32. A numeric range of 100 or more values is matched as one portion,
 * not expanded, so `{0..999}` is 1, while `{1..99}{a,b}` is 198; inside a
 * `!(...)`, `*(...)` or `+(...)` extglob it expands, so `*({1..100})` is 100. A comment or
 * an empty pattern is 0. It runs the compile's own expansion and stops
 * before any portion is built, so a count it answers is exact.
 *
 * @remarks
 * Bounded, and total for pattern input: the work is the brace expansion's,
 * and every guard that bounds it fails typed with {@link GlobPattern.GlobPatternError},
 * as {@link GlobPattern.compileResult} would: past 64 KB (`PatternTooLong`),
 * nesting past 256 levels (`NestingDepthExceeded`), or more alternatives
 * than `braceExpandMax` (`ExpansionBudgetExceeded`). The cap applies to the
 * expansion before duplicates are dropped, as it does in a compile, so a
 * pattern whose distinct count is under the cap can still fail it
 * (`"{,}".repeat(10)` counts 0, yet expands 1,024 results first), and the
 * failure's `actual` is where the expansion stopped, a lower bound, not the
 * size. A caller weighing a pattern against a ceiling of its own passes that
 * ceiling as `braceExpandMax`, so the expansion stops there instead of at
 * 100,000, and reads a failure as "more than the ceiling". It does not check that the pattern compiles:
 * a compile can still fail where the count succeeds (a compile budget, an
 * unbuildable regexp). Invalid options throw at `GlobPattern.GlobPatternOptions.make`.
 *
 * @example
 * ```ts
 * import { GlobPattern } from "@effected/glob";
 * import { Result } from "effect";
 *
 * GlobPattern.alternativeCountResult("packages/{a,b}/{src,lib}/*.ts"); // => Result.succeed(4)
 * const capped = GlobPattern.alternativeCountResult("{a,b}".repeat(9), GlobPattern.GlobPatternOptions.make({ braceExpandMax: 256 }));
 * Result.isFailure(capped); // => true, ExpansionBudgetExceeded (512 alternatives)
 * ```
 *
 * @public
 */
export function alternativeCountResult(
	source: string,
	options?: GlobPatternOptions,
): Result.Result<number, GlobPatternError> {
	return Result.try({
		try: () => engineAlternativeCount(source, toEngineOptions(options)),
		catch: (e) => {
			// Only a guard trip is a typed failure; anything else rethrows as a defect.
			if (isGuardExceeded(e)) {
				return new GlobPatternError({ pattern: source, reason: e.reason, limit: e.limit, actual: e.actual });
			}
			throw e;
		},
	});
}

/**
 * Escape every magic character in `literal` so it matches only itself. A
 * leading `#` or `!` is escaped too, so the result is never a comment or a
 * negated pattern; under `windowsPathsNoEscape` a leading `!` is written
 * `@(!)`, which matches only `!` (and nothing under `noext`).
 *
 * @public
 */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the public name; this file never calls the global.
export function escape(literal: string, options?: GlobPatternOptions): string {
	return engineEscape(literal, toEngineOptions(options));
}

/**
 * Undo {@link GlobPattern.escape}.
 *
 * @public
 */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the public name; this file never calls the global.
export function unescape(pattern: string, options?: GlobPatternOptions): string {
	return engineUnescape(pattern, toEngineOptions(options));
}

/**
 * The codec between a bare pattern string and a compiled default-options
 * {@link GlobPattern.GlobPattern}, which encodes back to its source: the form for
 * embedding patterns in config schemas. Decode failures surface as `SchemaError` for the embedding boundary to
 * normalize.
 *
 * @public
 */
export const FromString: Schema.Codec<GlobPattern, string> = Schema.String.pipe(
	Schema.decodeTo(
		GlobPattern,
		// The transformation bridges string <-> GlobPattern's ENCODED side;
		// the class decode then runs the compilability check and constructs
		// the instance, so uncompilable input fails as SchemaError there.
		SchemaTransformation.transform({
			decode: (input: string) => ({ source: input }),
			encode: (encoded: { readonly source: string }) => encoded.source,
		}),
	),
);
