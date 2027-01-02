import * as StableJson from "@effected/crypto/StableJson";
import * as GlobSet from "@effected/glob/GlobSet";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Descend from "@effected/walker/Descend";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { MAX_KEY_LENGTH } from "./internal/cacheKeyLimits.js";
import { sha256, sha256Hex } from "./internal/digest.js";

/**
 * Raised when a file or directory that was going to be hashed could not be
 * read.
 *
 * @public
 */
export class CacheKeyReadError extends Schema.TaggedError<CacheKeyReadError>()("CacheKeyReadError", {
	/** The path being read when it went wrong. */
	path: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `Could not read "${this.path}" while deriving a cache key`;
	}
}

/**
 * Raised when a glob pattern would not compile.
 *
 * @public
 */
export class CacheKeyBadPatternError extends Schema.TaggedError<CacheKeyBadPatternError>()("CacheKeyBadPatternError", {
	/** The pattern that would not compile. */
	pattern: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `"${this.pattern}" is not a usable glob pattern`;
	}
}

/**
 * Anything that can go wrong deriving a cache key from the filesystem.
 *
 * @remarks
 * Key *derivation* is pure and total once the bytes are in hand, so the two
 * members here are the only things that can fail.
 *
 * **One class per failure, rather than one class with a `reason` field.** Each
 * member carries exactly the fields its own message needs, so a value short a
 * field is a compile error instead of a message reading `"undefined"` — and
 * `Effect.catchTag` can recover from one of them without catching the other.
 *
 * @public
 */
export type CacheKeyError = CacheKeyReadError | CacheKeyBadPatternError;

/**
 * Raised when segments would make a key longer than {@link CacheKey.maxLength}.
 *
 * @public
 */
export class CacheKeyTooLongError extends Schema.TaggedError<CacheKeyTooLongError>()("CacheKeyTooLongError", {
	/** The length of the key the segments would make. */
	length: Schema.Number,
}) {
	override get message(): string {
		return `A cache key of ${this.length} characters is longer than the ${MAX_KEY_LENGTH} GitHub accepts`;
	}
}

/**
 * Raised when a segment is empty or holds a comma or a line break.
 *
 * @public
 */
export class CacheKeySegmentError extends Schema.TaggedError<CacheKeySegmentError>()("CacheKeySegmentError", {
	/** The segment's position, from 0. */
	index: Schema.Number,
	/**
	 * `empty`: the segment is the empty string. `reservedCharacter`: it holds a comma, a line feed or a
	 * carriage return, which the runner reads as the end of a restore key.
	 */
	reason: Schema.Literals(["empty", "reservedCharacter"]),
}) {
	override get message(): string {
		return this.reason === "empty"
			? `Cache key segment ${this.index} is empty`
			: `Cache key segment ${this.index} holds a comma or a line break`;
	}
}

/**
 * Why segments do not make a key: what {@link CacheKey.fromSegments} fails with, and what
 * {@link CacheKey.of}, {@link CacheKey.forBranch} and {@link CacheKey.withNamespace} throw.
 *
 * @remarks
 * Not part of {@link CacheKeyError}: building a key reads nothing, and a caller that derives keys from
 * files handles those failures apart from a key it built wrong.
 *
 * @public
 */
export type CacheKeyInvalidError = CacheKeyTooLongError | CacheKeySegmentError;

/**
 * The separator between key segments.
 *
 * @remarks
 * `-` is not arbitrary: it is what every published Actions cache recipe uses,
 * and a restore key is a **prefix match**, so the separator is what makes a
 * partial key a meaningful boundary rather than a coincidence.
 */
const SEPARATOR = "-";

/** What {@link CacheKey.encodeSegment} writes for each character it encodes. */
const SEGMENT_ESCAPES: Readonly<Record<string, string>> = {
	"%": "%25",
	"-": "%2D",
	",": "%2C",
	"\n": "%0A",
	"\r": "%0D",
};

/** The characters a segment may not hold: the runner delimits the restore-key list with them. */
const RESERVED = /[,\n\r]/u;

/**
 * One component of a cache key.
 *
 * @remarks
 * Commas and newlines are refused because the runner uses both to delimit the
 * restore-key list — a segment carrying one would silently become two keys.
 */
const Segment = Schema.String.check(Schema.isPattern(/^[^,\n\r]+$/u));

/**
 * What is wrong with `segments`, checked in the order the runner would trip on it: each segment,
 * then the joined length. The same rules as the `Segments` schema, said as a typed error.
 */
const invalid = (segments: ReadonlyArray<string>): Option.Option<CacheKeyInvalidError> => {
	for (const [index, segment] of segments.entries()) {
		if (segment === "") {
			return Option.some(new CacheKeySegmentError({ index, reason: "empty" }));
		}
		if (RESERVED.test(segment)) {
			return Option.some(new CacheKeySegmentError({ index, reason: "reservedCharacter" }));
		}
	}
	const length = segments.join(SEPARATOR).length;
	return length > MAX_KEY_LENGTH ? Option.some(new CacheKeyTooLongError({ length })) : Option.none();
};

/** Throw {@link invalid}'s typed error, when there is one: the throwing constructors' one check. */
const assertValid = (segments: ReadonlyArray<string>): void => {
	const error = invalid(segments);
	if (Option.isSome(error)) {
		throw error.value;
	}
};

const Segments = Schema.NonEmptyArray(Segment).check(
	Schema.makeFilter((values) => values.join(SEPARATOR).length <= MAX_KEY_LENGTH, {
		title: `a cache key of at most ${MAX_KEY_LENGTH} characters`,
	}),
);

/**
 * One explicit rung: how many leading segments it keeps. The upper bound is
 * cross-field (`segments.length - 1`) and lives on the class schema.
 */
const RestoreDepth = Schema.Number.check(
	Schema.isInt(),
	Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
);

/**
 * The explicit ladder: possibly empty, because **zero rungs is a policy** —
 * exact-match-only restores, spelled by {@link CacheKey.withoutRestoreKeys}.
 * Only *absence* means the default every-prefix ladder.
 */
const RestoreDepths = Schema.Array(RestoreDepth);

/**
 * A GitHub Actions cache key and the restore-key ladder that goes with it.
 *
 * @remarks
 * The ladder is the part every consumer re-derives and gets subtly wrong. A
 * restore key is a **prefix match** on GitHub's side, so `Linux-pnpm` would
 * also match `Linux-pnpm-store-…` from an unrelated cache; every rung here
 * therefore ends in the separator. Deriving the rungs from the segments makes
 * the primary key and its fallbacks impossible to drift apart, which is the
 * failure that produces a cache that never hits and never says why.
 *
 * By default every prefix is a rung. When some segments must never be dropped
 * — a rung without a version digest resurrects stale cross-version caches —
 * give the key an explicit ladder policy with
 * {@link CacheKey.withRestoreDepths}, or none at all with
 * {@link CacheKey.withoutRestoreKeys}, instead of bypassing the typed key.
 *
 * @example
 * ```ts
 * import { CacheKey } from "@effected/github-actions";
 *
 * const key = CacheKey.of("Linux", "pnpm-store", "abc123");
 * key.key;          // "Linux-pnpm-store-abc123"
 * key.restoreKeys;  // ["Linux-pnpm-store-", "Linux-"]
 * ```
 *
 * @public
 */
export class CacheKey extends Schema.Class<CacheKey>("CacheKey")(
	Schema.Struct({
		/** The components, most general first. */
		segments: Segments,
		/**
		 * The explicit ladder policy, when one was given: how many leading
		 * segments each rung keeps, in the order the rungs are tried. Absent for
		 * the default every-prefix ladder; **empty for no ladder at all** —
		 * exact-match-only. See {@link CacheKey.withRestoreDepths} and
		 * {@link CacheKey.withoutRestoreKeys}.
		 */
		restoreDepths: Schema.optionalKey(RestoreDepths),
	}).check(
		Schema.makeFilter((key) =>
			key.restoreDepths === undefined || key.restoreDepths.every((depth) => depth <= key.segments.length - 1)
				? undefined
				: "every restore depth must be between 1 and segments.length - 1 — a rung keeping every segment would just repeat the primary key",
		),
	),
) {
	/** The primary key: every segment, joined. */
	get key(): string {
		return this.segments.join(SEPARATOR);
	}

	/**
	 * The restore keys, most specific first.
	 *
	 * @remarks
	 * By default each rung drops the last segment and keeps the trailing
	 * separator, so a three-segment key falls back to two prefixes and a
	 * one-segment key falls back to nothing — there is no rung that would match
	 * every cache in the repository.
	 *
	 * **The default ladder is every prefix**, which is wrong for a key whose
	 * later segments must never be dropped alone: a
	 * `platform-arch-versionHash-branchHash-lockfileHash` key derives rungs
	 * without the version digest, and those resurrect stale cross-version
	 * caches. A key built with {@link CacheKey.withRestoreDepths} carries its
	 * own ladder instead, and this getter answers exactly that ladder — so
	 * `ActionCache.restore` picks the policy up through the same typed-key
	 * path, no hand-built restore-key list required. An **empty** policy
	 * ({@link CacheKey.withoutRestoreKeys}) answers no rungs at all: only
	 * *absence* selects the default ladder, so "none" is never mistaken for
	 * "every prefix".
	 */
	get restoreKeys(): ReadonlyArray<string> {
		if (this.restoreDepths !== undefined) {
			return this.restoreDepths.map((depth) => this.rung(depth));
		}
		const rungs: Array<string> = [];
		for (let depth = this.segments.length - 1; depth >= 1; depth -= 1) {
			rungs.push(this.rung(depth));
		}
		return rungs;
	}

	/**
	 * One restore rung: the first `depth` segments and the separator, exactly as
	 * `withRestoreDepths([depth])` would make it.
	 *
	 * @remarks
	 * For a caller that needs one rung as a string (to compare a hit's
	 * `matchedKey` with, or to name in a log line) without building a second
	 * key. It ignores this key's own ladder policy: the rung is a function of
	 * the segments alone.
	 *
	 * A `depth` outside `1..segments.length - 1`, or a fractional one, is a
	 * wiring mistake and **throws a `RangeError`**, as
	 * {@link CacheKey.withRestoreDepths} refuses it: `0` would match every
	 * cache in the repository, and `segments.length` is the primary key
	 * followed by a separator, which matches nothing the primary key does not
	 * already reach.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const key = CacheKey.of("Linux", "X64", "v1hash", "main", "lockhash");
	 * key.rung(3); // "Linux-X64-v1hash-"
	 * ```
	 */
	rung(depth: number): string {
		if (!Number.isInteger(depth) || depth < 1 || depth > this.segments.length - 1) {
			throw new RangeError(
				`A restore depth must be an integer between 1 and ${this.segments.length - 1}, got ${depth}`,
			);
		}
		return `${this.segments.slice(0, depth).join(SEPARATOR)}${SEPARATOR}`;
	}

	/**
	 * A copy of this key carrying an explicit restore-key ladder policy.
	 *
	 * @remarks
	 * Each depth is the number of **leading segments** the rung keeps, and the
	 * rungs are emitted in exactly the order given — GitHub tries restore keys
	 * in order, so the order IS the policy. Descending depths (most specific
	 * first) are what a fallback ladder almost always wants; that convention is
	 * recommended rather than enforced, because rung ordering is the consumer's
	 * policy where commas, newlines and the length limit are the runner's
	 * protocol. A depth outside `1..segments.length - 1` is refused at
	 * construction: `0` would match every cache in the repository, and
	 * `segments.length` would just repeat the primary key.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const key = CacheKey.of("Linux", "X64", "v1hash", "main", "lockhash").withRestoreDepths([4, 3]);
	 * key.restoreKeys; // ["Linux-X64-v1hash-main-", "Linux-X64-v1hash-"]
	 * ```
	 */
	withRestoreDepths(depths: readonly [number, ...Array<number>]): CacheKey {
		return CacheKey.make({ segments: this.segments, restoreDepths: depths });
	}

	/**
	 * A copy of this key that restores from its **exact key only** — no ladder.
	 *
	 * @remarks
	 * The third point in the policy space: absence of a policy means the default
	 * every-prefix ladder, so exact-match-only restores (a cache-bust mode, where
	 * a stale partial hit is worse than a cold start) need their own spelling.
	 * This is the same `restoreDepths` field carrying **zero rungs** — an honest
	 * value, not a sentinel: `ActionCache.restore` sends no `restore_keys` at
	 * all, so the backend answers this key or a miss.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const key = CacheKey.of("Linux", "pnpm-store", "abc123").withoutRestoreKeys();
	 * key.key;          // "Linux-pnpm-store-abc123"
	 * key.restoreKeys;  // []
	 * ```
	 */
	withoutRestoreKeys(): CacheKey {
		return CacheKey.make({ segments: this.segments, restoreDepths: [] });
	}

	/**
	 * A copy of this key namespaced by `segment` — the whole key, ladder
	 * included.
	 *
	 * @remarks
	 * The cache-bust case: a run that must match nothing an unbusted run wrote,
	 * and whose own entries must be invisible to unbusted runs. Both halves of
	 * that are one intent, and spelling them separately is what makes the wrong
	 * version undetectable — a restore key is a **prefix match**, so folding the
	 * bust in *after* the retained prefix leaves an ordinary run's rung
	 * prefix-matching busted entries. The cache still appears to work, and
	 * quietly serves poisoned entries into unrelated runs.
	 *
	 * Two decisions make this safe for **any** segment value, with no prefix
	 * reasoning at the call site. The segment goes **first**, so the namespaced
	 * key shares no prefix with an unnamespaced one. And the ladder is
	 * **dropped**, so no rung of this key can reach outside the namespace even
	 * when the segment happens to equal an ordinary leading segment — which a
	 * prepend alone would not survive.
	 *
	 * Dropping the ladder is the safe default, not a prohibition: the segments
	 * are all still there, so a caller who wants one busted run to warm from
	 * another can follow with {@link CacheKey.withRestoreDepths} and get an
	 * in-namespace ladder deliberately.
	 *
	 * A namespace that is empty, holds a comma or a line break, or makes the
	 * key longer than {@link CacheKey.maxLength} throws, as {@link CacheKey.of}
	 * does.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const key = CacheKey.of("Linux", "pnpm-store", "abc123").withNamespace("bust7");
	 * key.key;          // "bust7-Linux-pnpm-store-abc123"
	 * key.restoreKeys;  // []
	 * ```
	 *
	 * @param segment - The namespace, e.g. a cache-bust token.
	 */
	withNamespace(segment: string): CacheKey {
		const segments: [string, ...Array<string>] = [segment, ...this.segments];
		assertValid(segments);
		return CacheKey.make({ segments, restoreDepths: [] });
	}

	/**
	 * Build a key from its segments.
	 *
	 * @remarks
	 * Segments are joined with `-`, and a restore key is a **prefix match**, so a
	 * `-` inside a segment lets one key's rung reach into another key's entries.
	 * `CacheKey.of("Linux", "pnpm@12.10.1", hash)` has the rung
	 * `Linux-pnpm@12.10.1-`, which is also a prefix of every
	 * `Linux-pnpm@12.10.1-beta.1-…` entry, so a release restores a prerelease's
	 * store. Pass any segment that can hold a `-` (a version, a branch name)
	 * through {@link CacheKey.encodeSegment}, or through
	 * {@link CacheKey.digest} when it need not stay readable.
	 *
	 * **Throws a {@link CacheKeyInvalidError}** when a segment is empty or
	 * holds a comma or a line break, or the key would be longer than
	 * {@link CacheKey.maxLength}: the typed error itself, not a schema
	 * failure, so its `message` says which. Call it with segments you control.
	 * For segments built from data (a tool name, a runner's `ImageOS`, an
	 * input), call {@link CacheKey.fromSegments}, which answers the same error
	 * as a `Result`, so a key that cannot be made becomes a warning and an
	 * uncached run instead of a defect.
	 */
	static of(...segments: readonly [string, ...ReadonlyArray<string>]): CacheKey {
		assertValid(segments);
		return CacheKey.make({ segments });
	}

	/**
	 * The most characters a key may hold: 512, GitHub's limit.
	 *
	 * @remarks
	 * Measured over the joined key, separators included, which is
	 * `key.length`. {@link CacheKey.fromSegments} checks it for you.
	 */
	static readonly maxLength: number = MAX_KEY_LENGTH;

	/**
	 * A key from its segments, or the typed reason the segments make none.
	 *
	 * @remarks
	 * {@link CacheKey.of}'s check without the throw, for segments built from
	 * data: it fails with a {@link CacheKeySegmentError} for the first segment
	 * that is empty or holds a comma or a line break, and then with a
	 * {@link CacheKeyTooLongError} when the joined key would be longer than
	 * {@link CacheKey.maxLength}. A cache problem is a reason to run uncached,
	 * so a caller usually logs the error's `message` as a warning and goes on.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 * import { Effect, Result } from "effect";
	 *
	 * const restore = (tool: string, version: string) =>
	 *   Result.match(CacheKey.fromSegments(["Linux", CacheKey.encodeSegment(tool), CacheKey.encodeSegment(version)]), {
	 *     onFailure: (error) => Effect.logWarning(`not caching ${tool}: ${error.message}`),
	 *     onSuccess: (key) => Effect.log(`restoring ${key.key}`),
	 *   });
	 * ```
	 */
	static fromSegments(
		segments: readonly [string, ...ReadonlyArray<string>],
	): Result.Result<CacheKey, CacheKeyInvalidError> {
		return Option.match(invalid(segments), {
			onNone: () => Result.succeed(CacheKey.make({ segments })),
			onSome: Result.fail,
		});
	}

	/**
	 * `value` as a key segment that holds no `-`, so no rung of a key built
	 * from it can prefix-match a key whose segment merely starts the same way.
	 *
	 * @remarks
	 * Percent-encoding of five characters: `%` as `%25`, `-` as `%2D`, `,` as
	 * `%2C`, a line feed as `%0A` and a carriage return as `%0D`. Every other
	 * character is kept, so `12.10.1` stays `12.10.1` and `12.10.1-beta.1`
	 * becomes `12.10.1%2Dbeta.1`. `%` is encoded too, which keeps the encoding
	 * one-to-one: two different values never encode to the same segment. The
	 * comma and the line breaks are the characters the segment grammar refuses,
	 * so any non-empty value encodes to a valid segment; an empty value stays
	 * empty and is still refused by {@link CacheKey.of}.
	 *
	 * Encoding changes the key, so a cache written under raw segments is not
	 * found under encoded ones.
	 *
	 * Case is kept as given, and the cache service compares keys without
	 * regard to case: two keys that differ only in case name one entry, so a
	 * tool named `Foo` and one named `foo` share a cache. When case is
	 * significant, pass the value through {@link CacheKey.digest} instead:
	 * the digest of `Foo` and the digest of `foo` differ, and a digest is
	 * lower-case hex, which no comparison can fold. Keep the readable form
	 * beside it as a segment of its own when a person needs to recognise the
	 * entry (`CacheKey.of("Linux", CacheKey.encodeSegment(name), CacheKey.digest(name))`).
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const release = CacheKey.of("Linux", CacheKey.encodeSegment("pnpm@12.10.1"), "abc123");
	 * const beta = CacheKey.of("Linux", CacheKey.encodeSegment("pnpm@12.10.1-beta.1"), "abc123");
	 * release.restoreKeys[0]; // "Linux-pnpm@12.10.1-"
	 * beta.key;               // "Linux-pnpm@12.10.1%2Dbeta.1-abc123", which that rung does not prefix
	 * ```
	 */
	static encodeSegment(value: string): string {
		return value.replaceAll(/[%,\n\r-]/gu, (character) => SEGMENT_ESCAPES[character] ?? character);
	}

	/**
	 * A branch-aware key.
	 *
	 * @remarks
	 * Ordering the segments `os → scope → branch → hash` is what makes the
	 * derived ladder do the right thing: the first rung falls back to any earlier
	 * cache **on this branch**, and only the next one reaches across branches. The
	 * reverse order would make the first fallback jump branches, which is how a
	 * feature branch ends up warming its cache from `main` and never noticing its
	 * own.
	 *
	 * Every part is an explicit argument rather than read from the environment,
	 * so a key is reproducible outside a runner and a test needs no ambient
	 * state. Invalid parts throw a {@link CacheKeyInvalidError}, as
	 * {@link CacheKey.of} does.
	 */
	static forBranch(options: {
		/** What is being cached, e.g. `"pnpm-store"`. */
		readonly scope: string;
		/** The short ref, e.g. `GITHUB_REF_NAME`. */
		readonly branch: string;
		/** The runner OS, e.g. `RUNNER_OS`. Included first when given. */
		readonly os?: string;
		/** The content hash, e.g. from {@link CacheKey.hashFiles}. Included last when given. */
		readonly hash?: string;
	}): CacheKey {
		const segments: [string, ...Array<string>] =
			options.os === undefined ? [options.scope, options.branch] : [options.os, options.scope, options.branch];
		if (options.hash !== undefined) {
			segments.push(options.hash);
		}
		assertValid(segments);
		return CacheKey.make({ segments });
	}

	/**
	 * A segment-safe short digest of a string, or of a JSON object.
	 *
	 * @remarks
	 * {@link CacheKey.hashFiles} covers file *content*; this covers the key
	 * segments built from **non-file** inputs — a sorted version list, a branch
	 * name — that every compound key hashes and truncates by hand, each caller
	 * re-deciding the length and the placement. One home for the derivation:
	 * SHA-256, lowercase hex, the first `length` characters.
	 *
	 * The answer is **guaranteed to satisfy the segment grammar**: lowercase hex
	 * is nonempty (for any permitted `length`) and can never contain the comma
	 * or newline the restore-key protocol reserves, so the result drops straight
	 * into {@link CacheKey.of} with nothing to check at the call site.
	 *
	 * Deterministic and pure — the same input always answers the same digest,
	 * which is the entire point of putting one in a cache key. Distinct inputs
	 * are only *probably* distinct, as with any truncated hash; eight hex
	 * characters (32 bits) is the conventional balance between key legibility
	 * and collision risk for cache segments.
	 *
	 * A `length` outside `1..64` (or a fractional one) is a wiring mistake, not
	 * data, and **throws a `RangeError`** rather than failing typed: 64 is all
	 * SHA-256 has, and asking for more would silently answer fewer characters
	 * than the caller believes it got.
	 *
	 * **An object is digested as its stable JSON text**, `@effected/crypto`'s
	 * `StableJson.encodeResult`: keys sorted at every depth, `undefined` members
	 * dropped, array order kept. So two objects that differ only in key order
	 * share a digest, and `digest(value)` equals `digest(text)` where `text` is
	 * `StableJson.encodeResult(value)`'s success. A value with no stable JSON text (a
	 * `Date`, a class instance, a non-finite number, an `undefined` array
	 * element, nesting past 256 levels) **throws** its `StableJsonError`: build
	 * the object from plain data you control. For an object that holds data
	 * you cannot vouch for, call `StableJson.encodeResult` yourself and digest the
	 * text, which keeps the refusal a `Result`.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 *
	 * const key = CacheKey.of(
	 *   "Linux",
	 *   CacheKey.digest("node:24.4.0,pnpm:10.13.1"),
	 *   CacheKey.digest("feat/my-branch"),
	 *   CacheKey.digest({ tool: "jq", version: "1.7.1", env: { CC: "clang", AR: "ar" } }),
	 * );
	 * ```
	 */
	static digest(input: string | { readonly [key: string]: unknown }, length: number = 8): string {
		if (!Number.isInteger(length) || length < 1 || length > 64) {
			throw new RangeError(`A digest length must be an integer between 1 and 64, got ${length}`);
		}
		const text =
			typeof input === "string" ? input : Result.getOrThrowWith(StableJson.encodeResult(input), (error) => error);
		return sha256Hex(text).slice(0, length);
	}

	/**
	 * Hash a set of files into a single digest.
	 *
	 * @remarks
	 * **Byte-compatible with `@actions/glob`'s `hashFiles`**, and the three
	 * details that make it so are all easy to get wrong: the paths are sorted, each
	 * file is hashed on its own, and the per-file digest is fed into the
	 * accumulator as **binary** rather than hex. A hex-fed accumulator produces a
	 * perfectly plausible digest that simply never matches a cache entry written
	 * by any other action.
	 *
	 * Sorting and de-duplication happen here rather than at the call site, so a
	 * caller cannot accidentally make its key depend on the order it discovered
	 * files in.
	 *
	 * `Option.none()` for an empty set, because "nothing matched" is not a
	 * digest — it is the signal that the pattern is wrong, and a caller that
	 * folds it into a key silently caches against a constant.
	 */
	static readonly hashFiles = Effect.fn("effected.github_actions.CacheKey.hashFiles")(function* (
		files: ReadonlyArray<string>,
	) {
		const fs = yield* FileSystem.FileSystem;
		const ordered = [...new Set(files)].sort();
		if (ordered.length === 0) {
			return Option.none<string>();
		}
		const digests = yield* Effect.all(
			ordered.map((path) =>
				fs.readFile(path).pipe(
					Effect.mapError((cause) => new CacheKeyReadError({ path, cause })),
					Effect.map(sha256),
				),
			),
			// The `concurrency` option is load-bearing, not a tuning knob: `Effect.all`
			// defaults to `concurrency: 1`, so omitting it reads every file one at a
			// time and this whole shape buys nothing over a sequential loop. Bounded rather than `"unbounded"` because a pattern set can
			// match thousands of files and one fiber per file would exhaust the
			// runner's descriptors; 8 is the width `ActionCache` and `Artifact`
			// already use for their own IO fan-out.
			{ concurrency: 8 },
		);
		// The digest of the concatenated raw digests — the runner's own `hashFiles()` shape.
		return Option.some(sha256Hex(Uint8Array.from(digests.flatMap((digest) => [...digest]))));
	}, SpanSeal.seal);

	/**
	 * Every file under `workspace` that the pattern set matches.
	 *
	 * @remarks
	 * Discovery and matching are **two different jobs**, and separating them is
	 * what makes this testable and correct. The walk is `@effected/walker`'s
	 * `Descend.descend`, run once per include from that include's own literal prefix
	 * (a literal include is one `stat`, never a walk) with nothing pruned
	 * implicitly; the matching is `@effected/glob`'s full minimatch dialect —
	 * the same dialect `@actions/glob` uses, so a workflow author's
	 * `!**\/node_modules/**` behaves here exactly as it does in every other
	 * cache step in the same workflow. `node:fs.globSync` would have welded the
	 * two together behind one non-stubbable call *and* changed the dialect, and
	 * a dialect divergence surfaces as a silent cache-key difference — the worst
	 * failure mode a cache key has.
	 *
	 * Candidates are matched by their path **relative to the workspace**, and a
	 * literal that climbs above it (`../lockfile`) is dropped lexically — no
	 * literal reaches outside the workspace through path text. The walk is
	 * another matter: under `followSymlinks` a symlinked directory whose target
	 * lives outside the workspace IS descended, and its files DO contribute to
	 * the key — parity with `@actions/glob`, which follows links out of the
	 * tree too. Directories are excluded: a directory
	 * called `notes.txt` matches `**\/*.txt` and is not a file, and hashing it
	 * would fail rather than being ignored. An absent literal is a miss; any
	 * other failure to read one is a typed `CacheKeyReadError`, because a key
	 * derived from an incomplete file set is wrong in a way nothing reports.
	 *
	 * Symlinked directories are followed (`Descend.descend` under
	 * `followSymlinks: true`), matching `@actions/glob`'s default
	 * `followSymbolicLinks: true` — a file reachable only through a symlinked
	 * directory contributes to the key, and `Descend.descend`'s real-path cycle guard
	 * keeps link loops finite.
	 *
	 * The answer is sorted, so a caller cannot make its key depend on the order
	 * the filesystem happened to report.
	 */
	static readonly matchingFiles = Effect.fn("effected.github_actions.CacheKey.matchingFiles")(function* (options: {
		/**
		 * The directory to walk. Nothing outside it is ever considered. A
		 * relative workspace (`"."`, `"packages/app"`) resolves against the
		 * process working directory, and the answer is absolute either way.
		 */
		readonly workspace: string;
		/**
		 * Include patterns, with a leading `!` marking an exclusion. A pattern
		 * without a slash matches at the workspace root only, so
		 * `pnpm-lock.yaml` and `*.yaml` never reach a nested file; write
		 * `**\/pnpm-lock.yaml` to match one at any depth.
		 */
		readonly patterns: ReadonlyArray<string>;
	}) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		// Resolved here, once, through core's `Path`: `Descend.descend` makes a relative
		// `cwd` a defect (it would walk a different tree from every caller), so an
		// unresolved `"."` would die rather than fail typed or walk.
		const workspace = path.resolve(options.workspace);
		const set = yield* GlobSet.compile(options.patterns).pipe(
			Effect.mapError((cause) => new CacheKeyBadPatternError({ pattern: cause.pattern, cause })),
		);
		// An absent workspace is a failure naming it, never an empty answer:
		// `Descend.descend` reads a missing base as zero matches, which here would fold
		// into a key that silently caches against a constant.
		yield* fs.stat(workspace).pipe(Effect.mapError((cause) => new CacheKeyReadError({ path: workspace, cause })));

		// The walk is `@effected/walker`'s: each include is expanded from its own
		// literal prefix (a literal include is one stat, never a walk), files
		// only, `cwd`-relative posix paths — so a Windows runner matches too.
		// Nothing is pruned implicitly, matching the runner's own `hashFiles()`;
		// an exclusion is the caller's `!pattern`, re-applied over the union
		// below because each include is expanded alone. Under `followSymlinks`
		// the walk follows symlinked directories with `@actions/glob`'s
		// traversal-chain cycle guard, so files reachable only through a
		// symlinked directory contribute to the key — matching the runner's
		// `hashFiles()` default of `followSymbolicLinks: true`.
		const candidates = new Set<string>();
		for (const literal of set.literals) {
			const target = path.join(workspace, literal);
			// A literal that climbs above the workspace is not this workspace's
			// file, whatever is there. (The walk below is not so bounded: a
			// symlinked directory targeting outside the workspace is descended,
			// matching `@actions/glob`'s out-of-tree link following.)
			const relative = path.relative(workspace, target);
			if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
				continue;
			}
			// Absent is a miss; unreadable is not, because a key computed without a file the caller asked for
			// silently restores the wrong cache.
			const info = yield* fs.stat(target).pipe(
				Effect.map(Option.some),
				Effect.catchIf(
					(error) => error.reason._tag === "NotFound",
					() => Effect.succeedNone,
				),
				Effect.mapError((cause) => new CacheKeyReadError({ path: target, cause })),
			);
			if (Option.isSome(info) && info.value.type === "File") {
				candidates.add(literal);
			}
		}
		for (const wildcard of set.wildcards) {
			// A whole-pattern negation only filters; it expands nothing.
			if (wildcard.negated) {
				continue;
			}
			const found = yield* Descend.descend(wildcard, { cwd: workspace, prune: [], followSymlinks: true }).pipe(
				Effect.mapError((cause) => new CacheKeyReadError({ path: path.join(workspace, cause.path), cause })),
			);
			for (const match of found) {
				candidates.add(match);
			}
		}
		return [...candidates]
			.filter((candidate) => set.matches(candidate))
			.sort()
			.map((candidate) => path.join(workspace, candidate)) as ReadonlyArray<string>;
	}, SpanSeal.seal);

	/**
	 * Hash every file under `workspace` that the pattern set matches.
	 *
	 * @remarks
	 * {@link CacheKey.matchingFiles} into {@link CacheKey.hashFiles}, which is
	 * the pairing every consumer writes by hand — and the pairing whose two
	 * halves have to agree about ordering and about what counts as a file for the
	 * digest to match anything anyone else computed.
	 *
	 * `Option.none()` when nothing matched, for the same reason `hashFiles` gives:
	 * "no files" is not a digest, it is the signal that the patterns are wrong,
	 * and folding it into a key silently caches against a constant.
	 *
	 * @example
	 * ```ts
	 * import { CacheKey } from "@effected/github-actions";
	 * import { Effect, Option } from "effect";
	 *
	 * const key = Effect.gen(function* () {
	 *   const hash = yield* CacheKey.hashMatching({
	 *     workspace: "/home/runner/work/repo/repo",
	 *     patterns: ["**\/pnpm-lock.yaml", "!**\/node_modules/**"],
	 *   });
	 *   return CacheKey.of("Linux", "pnpm-store", Option.getOrElse(hash, () => "empty"));
	 * });
	 * ```
	 */
	static readonly hashMatching = Effect.fn("effected.github_actions.CacheKey.hashMatching")(function* (options: {
		/** The directory to walk; a relative one resolves against the process working directory. */
		readonly workspace: string;
		/**
		 * The patterns {@link CacheKey.matchingFiles} takes. A pattern without a
		 * slash matches at the workspace root only, so `pnpm-lock.yaml` never
		 * reaches a nested lockfile; write `**\/pnpm-lock.yaml` for any depth.
		 */
		readonly patterns: ReadonlyArray<string>;
	}) {
		return yield* CacheKey.hashFiles(yield* CacheKey.matchingFiles(options));
	}, SpanSeal.seal);
}
