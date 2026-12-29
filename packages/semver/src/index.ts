/**
 * Strict SemVer 2.0.0 versions, ranges and comparators as Effect schemas.
 *
 * Domain classes carry their own behavior: instance methods are the canonical
 * API, and each class doubles as its schema. An operation that needs no
 * instance is a function beside the class, dual where it takes two values. Two
 * are plain: `SemVer.groupBy` and `VersionDiff.between`.
 * `SemVer.FromString`, `Range.FromString`, `Comparator.FromString` and
 * `VersionSpecifier.FromString` transform to and from the canonical strings.
 *
 * @example
 * ```ts
 * import { Range, SemVer } from "@effected/semver";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const version = yield* SemVer.parse("1.2.3");
 *   const next = version.bump.minor();
 *   const range = yield* Range.parse("^1.0.0");
 *   return [next.toString(), range.test(version), version.gt(next)] as const;
 * });
 *
 * console.log(Effect.runSync(program));
 * // => ["1.3.0", true, false]
 * ```
 *
 * @see {@link https://semver.org | SemVer 2.0.0 Specification}
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

/** One operator applied to one version, such as `>=1.2.3`. */
export * as Comparator from "./Comparator.js";
/** Range expressions: the parses, matching, and the range algebra. */
export * as Range from "./Range.js";
/** Exact versions: the parses, ordering, bumping, and operations on a list of versions. */
export * as SemVer from "./SemVer.js";
/** A service that holds a sorted set of versions and resolves ranges against it. */
export * as VersionCache from "./VersionCache.js";
/** The classified difference between two versions, with signed deltas. */
export * as VersionDiff from "./VersionDiff.js";
/** A dependency specifier of one operator and one complete version, the operator kept as written. */
export * as VersionSpecifier from "./VersionSpecifier.js";
