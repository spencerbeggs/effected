import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Range from "./Range.js";
import * as SemVer from "./SemVer.js";
import * as VersionDiff from "./VersionDiff.js";

/**
 * Indicates that an extremum (`latest`/`oldest`) was requested from an empty
 * cache.
 *
 * @public
 */
export class EmptyCacheError extends Schema.TaggedError<EmptyCacheError>()("EmptyCacheError", {}) {
	override get message(): string {
		return "Version cache is empty";
	}
}

/**
 * Indicates that a navigation operation (`diff`/`next`/`prev`) referenced a
 * version that is not in the cache.
 *
 * @public
 */
export class VersionNotFoundError extends Schema.TaggedError<VersionNotFoundError>()("VersionNotFoundError", {
	/** The version that was not found. */
	version: SemVer.SemVer,
}) {
	override get message(): string {
		return `Version not found in cache: ${this.version.toString()}`;
	}
}

/**
 * Indicates that the cache contains versions but none satisfies the
 * requested range. Carries the range and the versions that were available,
 * and is fully serializable — both payload fields are schema classes.
 *
 * @public
 */
export class UnsatisfiedRangeError extends Schema.TaggedError<UnsatisfiedRangeError>()("UnsatisfiedRangeError", {
	/** The range that could not be satisfied. */
	range: Range.Range,
	/** The versions that were available for matching. */
	available: Schema.Array(SemVer.SemVer),
}) {
	override get message(): string {
		const count = this.available.length;
		return `No version satisfies range ${this.range.toString()} (${count} version${count === 1 ? "" : "s"} available)`;
	}
}

/**
 * Operations of the {@link VersionCache.VersionCache} service.
 *
 * Every query is a thunk; queries over the whole cache (`versions`,
 * `filter`) never fail and return `[]` when nothing matches, while
 * extremum and navigation operations fail typed. `next`/`prev` layer two
 * different absences deliberately: the error channel means "the pivot
 * version is not cached", `Option.none()` means "the pivot is at the
 * boundary".
 *
 * @public
 */
export interface Shape {
	/** Replace all cached versions with the given array. */
	readonly load: (versions: ReadonlyArray<SemVer.SemVer>) => Effect.Effect<void>;
	/** Add a single version to the cache. */
	readonly add: (version: SemVer.SemVer) => Effect.Effect<void>;
	/** Remove a single version from the cache. */
	readonly remove: (version: SemVer.SemVer) => Effect.Effect<void>;
	/** All cached versions in ascending order; `[]` when empty. */
	readonly versions: () => Effect.Effect<ReadonlyArray<SemVer.SemVer>>;
	/** The highest cached version. Fails with {@link VersionCache.EmptyCacheError} when empty. */
	readonly latest: () => Effect.Effect<SemVer.SemVer, EmptyCacheError>;
	/** The lowest cached version. Fails with {@link VersionCache.EmptyCacheError} when empty. */
	readonly oldest: () => Effect.Effect<SemVer.SemVer, EmptyCacheError>;
	/**
	 * The highest cached version satisfying a range. Fails with
	 * {@link VersionCache.UnsatisfiedRangeError} when none match. Prereleases match the
	 * way the range was parsed to: see `Range.ParseOptions.includePrerelease`.
	 */
	readonly resolve: (range: Range.Range) => Effect.Effect<SemVer.SemVer, UnsatisfiedRangeError>;
	/**
	 * Parse a range expression with `options` (see `Range.ParseOptions`) and
	 * resolve it. Fails with {@link Range.InvalidRangeError} when `input` does not parse, or
	 * {@link VersionCache.UnsatisfiedRangeError} when it parses but nothing matches.
	 */
	readonly resolveString: (
		input: string,
		options?: Range.ParseOptions,
	) => Effect.Effect<SemVer.SemVer, Range.InvalidRangeError | UnsatisfiedRangeError>;
	/**
	 * All cached versions satisfying a range; `[]` when empty or none match.
	 * Prereleases match the way the range was parsed to.
	 */
	readonly filter: (range: Range.Range) => Effect.Effect<ReadonlyArray<SemVer.SemVer>>;
	/** Diff two cached versions. Fails with {@link VersionCache.VersionNotFoundError} when either is missing. */
	readonly diff: (a: SemVer.SemVer, b: SemVer.SemVer) => Effect.Effect<VersionDiff.VersionDiff, VersionNotFoundError>;
	/** The next higher cached version, `Option.none()` at the upper boundary. */
	readonly next: (version: SemVer.SemVer) => Effect.Effect<Option.Option<SemVer.SemVer>, VersionNotFoundError>;
	/** The next lower cached version, `Option.none()` at the lower boundary. */
	readonly prev: (version: SemVer.SemVer) => Effect.Effect<Option.Option<SemVer.SemVer>, VersionNotFoundError>;
}

// Membership and ordering follow SemVer precedence (build metadata ignored):
// versions differing only in build metadata occupy one slot.

const search = (
	arr: ReadonlyArray<SemVer.SemVer>,
	target: SemVer.SemVer,
): { readonly found: boolean; readonly index: number } => {
	let lo = 0;
	let hi = arr.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >>> 1;
		const cmp = arr[mid].compare(target);
		if (cmp === 0) return { found: true, index: mid };
		if (cmp < 0) lo = mid + 1;
		else hi = mid - 1;
	}
	return { found: false, index: lo };
};

const dedupeSorted = (versions: ReadonlyArray<SemVer.SemVer>): ReadonlyArray<SemVer.SemVer> => {
	const sorted = SemVer.sort(versions);
	return sorted.filter((v, i) => i === 0 || v.neq(sorted[i - 1]));
};

/**
 * An in-memory sorted version cache: mutation, query, resolution and
 * navigation over a set of {@link SemVer.SemVer} versions ordered by SemVer
 * precedence. Pure state (a `Ref` of a sorted array) — no IO. Versions that
 * differ only in build metadata occupy one slot.
 *
 * Provide {@link VersionCache.layer} to construct the live implementation.
 *
 * @example
 * ```ts
 * import { SemVer, VersionCache } from "@effected/semver";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const cache = yield* VersionCache.VersionCache;
 *   yield* cache.load([SemVer.make(1, 0, 0), SemVer.make(2, 0, 0)]);
 *   const latest = yield* cache.latest();
 *   return latest.toString();
 * }).pipe(Effect.provide(VersionCache.layer));
 *
 * console.log(Effect.runSync(program));
 * // => "2.0.0"
 * ```
 *
 * @public
 */
export class VersionCache extends Context.Service<VersionCache, Shape>()("@effected/semver/VersionCache") {}

/**
 * Live implementation backed by a `Ref` of a sorted, deduplicated array.
 * Requires nothing: range strings are parsed with {@link Range.parse}
 * directly.
 *
 * @public
 */
export const layer: Layer.Layer<VersionCache> = Layer.effect(
	VersionCache,
	Effect.gen(function* () {
		const ref = yield* Ref.make<ReadonlyArray<SemVer.SemVer>>([]);

		const requireNonEmpty = Effect.gen(function* () {
			const arr = yield* Ref.get(ref);
			if (arr.length === 0) {
				return yield* new EmptyCacheError();
			}
			return arr;
		});

		const resolve = Effect.fn("effected.semver.VersionCache.resolve")(function* (range: Range.Range) {
			const arr = yield* Ref.get(ref);
			for (let i = arr.length - 1; i >= 0; i--) {
				if (range.test(arr[i])) {
					return arr[i];
				}
			}
			return yield* new UnsatisfiedRangeError({ range, available: arr });
		}, SpanSeal.seal);

		const locate = (arr: ReadonlyArray<SemVer.SemVer>, version: SemVer.SemVer) => {
			const result = search(arr, version);
			return result.found ? Option.some(result.index) : Option.none();
		};

		return {
			load: (versions) => Ref.set(ref, dedupeSorted(versions)),

			add: (version) =>
				Ref.update(ref, (arr) => {
					const result = search(arr, version);
					if (result.found) return arr;
					return [...arr.slice(0, result.index), version, ...arr.slice(result.index)];
				}),

			remove: (version) =>
				Ref.update(ref, (arr) => {
					const result = search(arr, version);
					if (!result.found) return arr;
					return [...arr.slice(0, result.index), ...arr.slice(result.index + 1)];
				}),

			versions: () => Ref.get(ref),

			latest: Effect.fn("effected.semver.VersionCache.latest")(function* () {
				const arr = yield* requireNonEmpty;
				return arr[arr.length - 1];
			}, SpanSeal.seal),

			oldest: Effect.fn("effected.semver.VersionCache.oldest")(function* () {
				const arr = yield* requireNonEmpty;
				return arr[0];
			}, SpanSeal.seal),

			resolve,

			resolveString: Effect.fn("effected.semver.VersionCache.resolveString")(function* (
				input: string,
				options?: Range.ParseOptions,
			) {
				const range = yield* Range.parse(input, options);
				return yield* resolve(range);
			}, SpanSeal.seal),

			filter: (range) => Effect.map(Ref.get(ref), (arr) => arr.filter((v) => range.test(v))),

			diff: Effect.fn("effected.semver.VersionCache.diff")(function* (a: SemVer.SemVer, b: SemVer.SemVer) {
				const arr = yield* Ref.get(ref);
				if (Option.isNone(locate(arr, a))) {
					return yield* new VersionNotFoundError({ version: a });
				}
				if (Option.isNone(locate(arr, b))) {
					return yield* new VersionNotFoundError({ version: b });
				}
				return VersionDiff.between(a, b);
			}, SpanSeal.seal),

			next: Effect.fn("effected.semver.VersionCache.next")(function* (version: SemVer.SemVer) {
				const arr = yield* Ref.get(ref);
				const index = locate(arr, version);
				if (Option.isNone(index)) {
					return yield* new VersionNotFoundError({ version });
				}
				return index.value < arr.length - 1 ? Option.some(arr[index.value + 1]) : Option.none();
			}, SpanSeal.seal),

			prev: Effect.fn("effected.semver.VersionCache.prev")(function* (version: SemVer.SemVer) {
				const arr = yield* Ref.get(ref);
				const index = locate(arr, version);
				if (Option.isNone(index)) {
					return yield* new VersionNotFoundError({ version });
				}
				return index.value > 0 ? Option.some(arr[index.value - 1]) : Option.none();
			}, SpanSeal.seal),
		} satisfies Shape;
	}),
);
