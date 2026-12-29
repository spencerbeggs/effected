/**
 * Stable fingerprints of JSON-shaped values, and the three-way drift decision
 * built on them.
 *
 * @remarks
 * A fingerprint is the SHA-256 hex digest of a canonical JSON text, so it is
 * stable across process restarts and independent of object identity and key
 * insertion order. The canonicalisation is the contract, and it has three
 * rules:
 *
 * - **Object keys are sorted at every depth**, by UTF-16 code units, so
 *   reordering a config's keys is not drift. Numeric-like keys sort
 *   lexicographically too: `"10"` comes before `"2"`.
 * - **Array order is preserved**, so reordering elements is a real change.
 * - **An `undefined` object member is dropped**, as `JSON.stringify` drops it,
 *   so an absent key and an explicitly undefined key fingerprint alike.
 *
 * Otherwise the text follows `JSON.stringify`: a `Date` fingerprints as its
 * ISO string, and an `undefined` array element is written as `null`. Values
 * with no faithful JSON form are refused with {@link FingerprintError} rather
 * than coerced: a `bigint`, a function, a symbol, a non-finite number, a
 * cycle, and any object that is not a `Date`, an array or a plain object
 * (one whose prototype is `Object.prototype` or `null`). That includes a
 * `Map`, a class instance, and Effect data types such as `Option` or
 * `HashMap`, whatever `toJSON` they carry, because their `toJSON` output is
 * no stable contract: encode a domain value to plain JSON first, for
 * example with its `Schema`.
 *
 * This is deliberately not RFC 8785: `JsoncFingerprint` in `@effected/jsonc`
 * refuses `undefined`, where drift detection must treat it as absent. For a
 * text where no two different values may coincide (an identity or a cache
 * key), use `StableJson`: the same sorting over the same walk, with no
 * `Date` accepted and an `undefined` array element refused.
 *
 * The digest comes from core's `Digest.Digest` service, required in `R`, so
 * the same code runs on Node and on Cloudflare Workers: provide
 * `Digest.layerWebCrypto` from `effect/crypto`, or a platform family layer
 * such as `NodeCrypto.layerDigest`.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import { Digest } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as DriftDecision from "./DriftDecision.js";
import { utf8 } from "./internal/bytes.js";
import { driftText } from "./internal/canonical.js";

/**
 * A value handed to `Fingerprint` has no canonical JSON form, so it cannot be
 * fingerprinted.
 *
 * @remarks
 * Raised for a `bigint`, a function or symbol anywhere, a top-level
 * `undefined`, a non-finite number, a cycle, a getter or
 * `Date`'s `toJSON` that throws, and any object that is neither a `Date`, an
 * array nor a plain object (a `Map`, a `Set`, a class instance, an Effect
 * data type such as `Option`, whatever `toJSON` it carries): encode a domain
 * value to plain JSON first. `path` locates the offending value as a JSON-pointer-like
 * string (`""` is the root, `/rules/0/name` a nested member), and `detail`
 * says what was found there. A fingerprint is decided by its input, so this
 * is caller input: recover with `Effect.catchTag("FingerprintError", ...)`.
 *
 * @public
 */
export class FingerprintError extends Schema.TaggedError<FingerprintError>()("FingerprintError", {
	/** Where the offending value sits: `""` for the root, `/a/0` for a nested member. */
	path: Schema.String,
	/** What was found there, such as `a bigint` or `a cycle`. */
	detail: Schema.String,
}) {
	override get message(): string {
		const where = this.path === "" ? "the root" : JSON.stringify(this.path);
		return `cannot fingerprint ${where}: ${this.detail} has no canonical JSON form`;
	}
}

/**
 * The three fingerprints {@link decide} compares.
 *
 * @public
 */
export interface DecideInput {
	/**
	 * The fingerprint of the value last applied, persisted from the previous
	 * run. Absent (or `undefined`) when the resource was never applied.
	 */
	readonly applied?: string | undefined;
	/** The fingerprint of the value the resource holds now. */
	readonly live: string;
	/** The fingerprint of the value the caller wants it to hold. */
	readonly desired: string;
}

/**
 * The canonical JSON text a fingerprint is computed over, synchronously.
 *
 * @remarks
 * Useful for explaining a drift report: two values fingerprint alike
 * exactly when their canonical texts are equal. The rules are at the top of
 * this module.
 *
 * @example
 * ```ts
 * import { Fingerprint } from "@effected/crypto";
 *
 * Fingerprint.canonicalizeResult({ b: [2, 1], a: undefined, c: { y: 1, x: 2 } });
 * // Result.succeed('{"b":[2,1],"c":{"x":2,"y":1}}')
 * ```
 *
 * @param value - A JSON-shaped value.
 * @returns A `Result` succeeding with the canonical text, or failing with
 * {@link FingerprintError}.
 *
 * @public
 */
export const canonicalizeResult = (value: unknown): Result.Result<string, FingerprintError> =>
	Result.mapError(driftText(value), ({ path, detail }) => new FingerprintError({ path, detail }));

/**
 * The fingerprint of a JSON-shaped value: the lowercase SHA-256 hex digest
 * of its canonical JSON text.
 *
 * @remarks
 * Requires core's `Digest.Digest` in `R`. A digest cannot fail: a runtime
 * without WebCrypto is a defect, not a typed error. Built on
 * {@link canonicalizeResult}, so the two can never disagree. The canonical
 * rules are at the top of this module.
 *
 * @example
 * ```ts
 * import { Fingerprint } from "@effected/crypto";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const a = yield* Fingerprint.fromUnknown({ name: "main", rules: ["a", "b"] });
 *   const b = yield* Fingerprint.fromUnknown({ rules: ["a", "b"], name: "main" });
 *   return a === b; // true: key order is not drift
 * });
 * // provide Digest.layerWebCrypto (effect/crypto) or NodeCrypto.layerDigest
 * ```
 *
 * @param value - A JSON-shaped value.
 * @returns An `Effect` requiring `Digest.Digest` that succeeds with 64
 * lowercase hex characters.
 *
 * @public
 */
export const fromUnknown: (value: unknown) => Effect.Effect<string, FingerprintError, Digest.Digest> = Effect.fn(
	"effected.crypto.Fingerprint.of",
)(function* (value: unknown) {
	const text = yield* Effect.fromResult(canonicalizeResult(value));
	const digest = yield* Digest.Digest;
	return yield* digest.digestHex(Digest.sha256, utf8(text));
}, SpanSeal.seal);

/**
 * Decide what to do with a resource from three fingerprints: the one last
 * applied, the live one, and the desired one.
 *
 * @remarks
 * The rules, in order:
 *
 * 1. No `applied` baseline: `Apply`. The resource was never applied by
 *    this tool, so there is nothing to have drifted from.
 * 2. `live` differs from `applied`: `Drift`, carrying both. Somebody else
 *    changed the resource. This holds whether or not `desired` also
 *    changed: when both moved, the user most wants to be told before
 *    anything is overwritten, so drift wins over applying. It also holds
 *    when the out-of-band change happens to equal `desired`; compare
 *    `live` with `desired` yourself to treat that as converged.
 * 3. `desired` differs from `applied`: `Apply`.
 * 4. Otherwise: `Unchanged`.
 *
 * After an `Apply`, persist the desired fingerprint as the next run's
 * `applied`. Pure and synchronous: the fingerprints are already computed.
 *
 * @example
 * ```ts
 * import { Fingerprint } from "@effected/crypto";
 *
 * const decision = Fingerprint.decide({ applied: "aa", live: "bb", desired: "cc" });
 * // DriftDetected { _tag: "Drift", applied: "aa", live: "bb" }
 * ```
 *
 * @param input - The applied, live and desired fingerprints.
 * @returns The {@link DriftDecision.(DriftDecision:type)}.
 *
 * @public
 */
export const decide = (input: DecideInput): DriftDecision.DriftDecision => {
	const { applied, live, desired } = input;
	if (applied === undefined) return DriftDecision.DriftApply.make({});
	if (live !== applied) return DriftDecision.DriftDetected.make({ applied, live });
	if (desired !== applied) return DriftDecision.DriftApply.make({});
	return DriftDecision.DriftUnchanged.make({});
};
