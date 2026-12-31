/**
 * The identity of one generated image, derived from the parameters that produce it.
 *
 * @packageDocumentation
 */

import * as Sha256Hex from "@effected/crypto/Sha256Hex";
import * as StableJson from "@effected/crypto/StableJson";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import { Digest } from "effect/crypto";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { Attr } from "./internal/telemetry.js";

/** NUL, built at run time: a bundler may print a `\0` escape as a raw byte, which makes git read a bundle as binary. */
const NUL = String.fromCodePoint(0);

/**
 * Options for {@link ImageCacheKey.fromParams}.
 *
 * @public
 */
export interface Options {
	/** The generator's identity: change it when the template changes, and every old key misses. */
	readonly salt: string;
	/** A grouping tag the backend records (store can invalidate by it); not part of the digest. */
	readonly namespace: string;
}

/**
 * Cache-key parameters that could not be turned into a key.
 *
 * @remarks
 * `encode`: the parameter schema rejected the params. `non-json`: the encoded form holds a value canonical JSON
 * cannot carry (a `Date`, a `bigint`, a non-finite number, a class instance), and `detail` is `@effected/crypto`'s
 * `StableJson.StableJsonError` message, naming where it sits. The SHA-256 digest itself has no typed
 * failure, so it is not a reason.
 *
 * @public
 */
export class ImageCacheKeyError extends Schema.TaggedError<ImageCacheKeyError>()("ImageCacheKeyError", {
	/** Which step failed. */
	reason: Schema.Literals(["encode", "non-json"]),
	/** What exactly was wrong. */
	detail: Schema.String,
	/** The schema error (`encode`). */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `Cannot derive an image cache key (${this.reason}): ${this.detail}`;
	}
}

/**
 * The identity of one generated image: a SHA-256 digest of the salt and the schema-encoded parameters.
 *
 * @public
 */
export class ImageCacheKey extends Schema.Class<ImageCacheKey>("ImageCacheKey")({
	/**
	 * Lower-case hex SHA-256 of `salt`, a NUL, and the canonical JSON of the encoded params
	 * (`@effected/crypto`'s `StableJson.encodeResult`). Decoding accepts the digits
	 * in any case and lowers them (`@effected/crypto`'s `Sha256Hex.Sha256Hex`).
	 */
	digest: Sha256Hex.Sha256Hex,
	/** The salt the digest was derived with. */
	salt: Schema.String,
	/** The grouping tag. */
	namespace: Schema.String,
}) {}

/**
 * Derive a key.
 *
 * @remarks
 * `params` are encoded through `schema`, so a transformation participates and the key reflects the wire form. The
 * digest is core `Digest`'s SHA-256, so `Digest.Digest` is required — provide `Digest.layerWebCrypto` from
 * `effect/crypto`, or a platform family layer such as `NodeCrypto.layerDigest`. `NodeServices.layer` does not
 * include it.
 *
 * @public
 */
export function fromParams<S extends Schema.ConstraintEncoder<unknown>>(
	schema: S,
	params: S["Type"],
	options: Options,
): Effect.Effect<ImageCacheKey, ImageCacheKeyError, Digest.Digest> {
	return Effect.gen(function* () {
		const encoded = yield* Schema.encodeEffect(schema)(params).pipe(
			Effect.mapError((cause) => new ImageCacheKeyError({ reason: "encode", detail: cause.message, cause })),
		);
		const canonical = StableJson.encodeResult(encoded);
		if (Result.isFailure(canonical))
			return yield* new ImageCacheKeyError({ reason: "non-json", detail: canonical.failure.message });
		const digest = yield* Digest.Digest;
		const hex = yield* digest.digestHex(
			Digest.sha256,
			new TextEncoder().encode(`${options.salt}${NUL}${canonical.success}`),
		);
		return ImageCacheKey.make({
			digest: Sha256Hex.Sha256Hex.make(hex),
			salt: options.salt,
			namespace: options.namespace,
		});
	}).pipe(
		SpanSeal.seal,
		Effect.withSpan("effected.images.ImageCacheKey.fromParams", {
			attributes: { [Attr.namespace]: options.namespace },
		}),
	);
}
