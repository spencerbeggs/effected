import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";
import type { ConfigCodec } from "./ConfigCodec.js";
import { ConfigCodecError } from "./ConfigCodec.js";
import { ConfigMigrationError } from "./ConfigMigration.js";
import type { CryptoFailure } from "./internal/crypto.js";
import { IV_LENGTH, decrypt, deriveKey, encrypt, fromBase64, randomIv, toBase64 } from "./internal/crypto.js";

/**
 * Indicates that an encryption, decryption, key-derivation or base64 step
 * failed.
 *
 * @remarks
 * Its own error rather than a value on the generic `ConfigCodecError.operation`
 * union, so an encryption-only concern does not leak into every codec's error
 * type. `cause` preserves the underlying host failure structurally.
 *
 * @public
 */
export class ConfigEncryptionError extends Schema.TaggedError<ConfigEncryptionError>()("ConfigEncryptionError", {
	/** Which cryptographic stage failed. */
	phase: Schema.Literals(["key-derivation", "encrypt", "decrypt", "encoding"]),
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Config encryption failed during ${this.phase}`;
	}
}

/** Lift `internal/crypto`'s dependency-free failure into the public error. */
const toPublic = (failure: CryptoFailure): ConfigEncryptionError =>
	new ConfigEncryptionError({ phase: failure.phase, cause: failure.cause });

/** The fields of a diagnostic that locate it without quoting the text it points at. */
const POSITION_KEYS = ["code", "offset", "length", "line", "character"] as const;

/**
 * Replace an inner failure's `cause` with one that names its kind and keeps
 * only the positions of its diagnostics.
 *
 * The inner codec saw decrypted plaintext, and its failure quotes it: a TOML
 * diagnostic's message names the offending value, a YAML parse error keeps the
 * whole input, and a migration step may fail with the document itself. Kept
 * as is, every secret in a malformed file would reach `cause`, the
 * `ParseFailed` event and any log that inspects the error. A diagnostic keeps
 * its code and position, so `ConfigCodecError.diagnostic` and the message
 * still say where the parse failed; its text is dropped.
 */
const redactCause = (cause: unknown): unknown => {
	const record = typeof cause === "object" && cause !== null ? (cause as Record<string, unknown>) : undefined;
	const kind = typeof record?._tag === "string" ? record._tag : cause instanceof Error ? cause.name : typeof cause;
	const list = Array.isArray(record?.diagnostics)
		? record.diagnostics
		: Array.isArray(record?.errors)
			? record.errors
			: [];
	const diagnostics = list.flatMap((entry: unknown) => {
		if (typeof entry !== "object" || entry === null) return [];
		const source = entry as Record<string, unknown>;
		const kept: Record<string, unknown> = {};
		for (const key of POSITION_KEYS) {
			const value = source[key];
			if (typeof value === "string" || typeof value === "number") kept[key] = value;
		}
		return [kept];
	});
	return { _tag: "RedactedCause", kind, diagnostics };
};

/**
 * The inner codec's failure with its `cause` redacted, for the kit's own
 * error classes. A failure of any other type passes through unchanged: the
 * codec cannot know its shape.
 */
const redactInner = <E>(error: E): E => {
	if (error instanceof ConfigCodecError) {
		return new ConfigCodecError({
			codec: error.codec,
			operation: error.operation,
			cause: redactCause(error.cause),
			...(error.path === undefined ? {} : { path: error.path }),
		}) as E;
	}
	if (error instanceof ConfigMigrationError) {
		return new ConfigMigrationError({
			version: error.version,
			name: error.name,
			phase: error.phase,
			cause: redactCause(error.cause),
		}) as E;
	}
	return error;
};

/**
 * Key source union for {@link EncryptedCodec}.
 *
 * @remarks
 * Use {@link (EncryptedCodecKey:variable).fromCryptoKey} to supply a pre-derived
 * `CryptoKey`, or {@link (EncryptedCodecKey:variable).fromPassphrase} to derive
 * one via PBKDF2 at first use.
 *
 * @public
 */
export type EncryptedCodecKey =
	| { readonly _tag: "CryptoKey"; readonly key: Effect.Effect<CryptoKey, ConfigEncryptionError> }
	| { readonly _tag: "Passphrase"; readonly passphrase: string; readonly salt: Uint8Array };

/**
 * Convenience constructors for {@link (EncryptedCodecKey:type)}.
 *
 * @public
 */
export const EncryptedCodecKey = {
	/**
	 * Use a pre-derived `CryptoKey` effect directly.
	 *
	 * @remarks
	 * The effect is resolved once per codec instance and its **success** is
	 * reused for every encrypt/decrypt operation. A failure or an interruption
	 * is not cached — the next operation resolves it again. Supply your own
	 * `Effect.retry` inside this effect to bound retries; wrap it in
	 * `Effect.cached` yourself if you want a failure to be terminal.
	 *
	 * A `throw` from it is a programmer bug and stays a defect; signal
	 * recoverable failure with `Effect.fail`.
	 */
	fromCryptoKey: (key: Effect.Effect<CryptoKey, ConfigEncryptionError>): EncryptedCodecKey => ({
		_tag: "CryptoKey",
		key,
	}),

	/**
	 * Derive a `CryptoKey` from a passphrase and salt via PBKDF2.
	 *
	 * @remarks
	 * Derivation runs lazily on the first encrypt/decrypt call. It is resolved
	 * once per codec instance and its **success** is reused for subsequent
	 * operations on that instance. A failure or an interruption is not cached —
	 * the next operation derives again.
	 */
	fromPassphrase: (passphrase: string, salt: Uint8Array): EncryptedCodecKey => ({
		_tag: "Passphrase",
		passphrase,
		salt,
	}),
} as const;

/** The key effect a codec instance resolves against, before memoization. */
const keyEffect = (keySource: EncryptedCodecKey): Effect.Effect<CryptoKey, ConfigEncryptionError> =>
	keySource._tag === "CryptoKey"
		? keySource.key
		: Effect.mapError(deriveKey(keySource.passphrase, keySource.salt), toPublic);

/**
 * Wrap any {@link (ConfigCodec:interface)} with AES-GCM encryption.
 *
 * @remarks
 * `stringify` serializes with the inner codec, generates a random 12-byte IV,
 * encrypts, prepends the IV to the ciphertext and base64-encodes the result.
 * `parse` reverses that: the first 12 bytes of the decoded envelope are the IV,
 * the remainder is the ciphertext, and the plaintext is handed to the inner
 * codec's `parse`.
 *
 * The envelope is decoded with core's `effect/encoding/Base64`. Whitespace
 * around it (a trailing newline, a BOM) is tolerated; whitespace inside it, or
 * missing padding, fails with phase `"encoding"`. `stringify` never produces
 * either.
 *
 * The error channel **widens** to `E | ConfigEncryptionError` rather than
 * flattening — the inner codec's failures stay distinguishable from
 * cryptographic ones.
 *
 * The inner codec works on decrypted plaintext, and its failures quote it.
 * A `ConfigCodecError` or `ConfigMigrationError` from it therefore arrives
 * with its `cause` replaced by `{ _tag: "RedactedCause", kind, diagnostics }`:
 * `kind` names the original failure, and each diagnostic keeps only its
 * `code`, `offset`, `length`, `line` and `character`. `codec`, `operation`,
 * `path`, the migration step's fields, `ConfigCodecError.diagnostic` and the
 * message are unchanged, so a caller still learns which step failed and
 * where. A failure of any other type, from a codec of your own, passes
 * through as it is: keep plaintext out of it yourself. The result plugs straight into `ConfigFile.layer`,
 * `ConfigFile.testLayer` and `ConfigFile.read`, whose error unions widen with
 * it; a `ConfigFile.Service` key names the widened error as its third type
 * argument.
 *
 * @example
 * ```ts
 * import { EncryptedCodec, EncryptedCodecKey, JsonCodec } from "@effected/config-file";
 *
 * const salt = new Uint8Array(16); // use a stored, random per-deployment salt
 * const codec = EncryptedCodec(JsonCodec, EncryptedCodecKey.fromPassphrase("correct horse", salt));
 * ```
 *
 * @public
 */
export function EncryptedCodec<E>(
	inner: ConfigCodec<E>,
	keySource: EncryptedCodecKey,
): ConfigCodec<E | ConfigEncryptionError> {
	const name = `encrypted(${inner.name})`;

	// Memoize so the key is resolved once per codec instance, even across forked
	// fibers.
	//
	// Only SUCCESS may be memoized. `Effect.cached` alone memoizes the whole
	// `Exit`, so a failed KMS round-trip would be replayed forever. The exit-keyed
	// TTL keeps a success for good and expires a failure at once: concurrent
	// waiters share the one in-flight resolution (and its failure), and the next
	// caller resolves again. Core never caches an interrupt — that is the
	// abandoning fiber's property, not the key effect's — so no exit hook is
	// needed. Lazy either way: nothing runs until the first parse/stringify.
	const getKey: Effect.Effect<CryptoKey, ConfigEncryptionError> = Effect.runSync(
		Effect.cachedWithTTL(keyEffect(keySource), (exit) => (Exit.isSuccess(exit) ? Duration.infinity : Duration.zero)),
	);

	return {
		name,
		parse: (raw) =>
			Effect.gen(function* () {
				// Validate the envelope before resolving the key: malformed input must
				// not be able to force a key resolution, which may be a KMS round-trip.
				const combined = yield* Effect.mapError(fromBase64(raw), toPublic);

				if (combined.length <= IV_LENGTH) {
					return yield* Effect.fail(
						new ConfigEncryptionError({ phase: "decrypt", cause: new Error("Ciphertext too short to contain IV") }),
					);
				}

				const key = yield* getKey;
				const iv = combined.slice(0, IV_LENGTH);
				const ciphertext = combined.slice(IV_LENGTH);
				const plaintext = yield* Effect.mapError(decrypt(key, iv, ciphertext), toPublic);

				return yield* Effect.mapError(inner.parse(new TextDecoder().decode(plaintext)), redactInner);
			}),
		stringify: (value) =>
			Effect.gen(function* () {
				const key = yield* getKey;
				const serialized = yield* Effect.mapError(inner.stringify(value), redactInner);

				const encoded = new TextEncoder().encode(serialized);
				const iv = yield* Effect.mapError(randomIv, toPublic);
				const ciphertext = yield* Effect.mapError(encrypt(key, iv, encoded), toPublic);

				return toBase64(iv, ciphertext);
			}),
	};
}
