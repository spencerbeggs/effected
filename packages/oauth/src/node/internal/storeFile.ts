// What a sign-in's file is called and holds, in its plain and its encrypted form.
import * as MessageDigest from "@effected/crypto/MessageDigest";
import type { Digest } from "effect/crypto";
import { Aead, SecureRandom } from "effect/crypto";
import * as Effect from "effect/Effect";
import { Hex } from "effect/encoding";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { FromStored } from "../../internal/tokenSet.js";

/** The 32 hex digits that name a sign-in, or a place, without saying which it is. */
export const shortDigest = (message: string): Effect.Effect<string, never, Digest.Digest> =>
	Effect.map(MessageDigest.digest({ algorithm: "SHA-256", message, encoding: "hex" }), (hex) => hex.slice(0, 32));

const VERSION = Schema.Literal(1);

/** The most bytes a file may have. A token answer is far shorter, so a longer file is not ours. */
export const MAX_BYTES = 1024 * 1024;

const Record = Schema.Struct({
	tokens: FromStored,
	pending: Schema.optionalKey(Schema.Struct({ id: Schema.String, sentAt: Schema.Finite, resent: Schema.Boolean })),
});

/** A record as the store reads and writes it. */
export type StoredRecord = typeof Record.Type;

const Sealed = Schema.Struct({
	version: VERSION,
	protection: Schema.Literal("keychain"),
	nonce: Schema.Uint8ArrayFromBase64.check(Schema.makeFilter((bytes) => bytes.length === 12)),
	data: Schema.Uint8ArrayFromBase64,
});

/** The encrypted form: AES-256-GCM over the record's JSON. */
export type Sealed = typeof Sealed.Type;

const Plain = Schema.Struct({ version: VERSION, protection: Schema.Literal("file"), ...Record.fields });

const RecordJson = Schema.fromJsonString(Record);
const SealedJson = Schema.fromJsonString(Sealed);
const PlainJson = Schema.fromJsonString(Plain);
const FileJson = Schema.fromJsonString(Schema.Union([Plain, Sealed]));
const NewerJson = Schema.fromJsonString(Schema.Struct({ version: Schema.Finite.check(Schema.isGreaterThan(1)) }));

/** What `text` holds, or why it cannot be read. No text of it is in the answer. */
export const parse = (text: string): typeof Plain.Type | Sealed | "malformed" | "newer_version" =>
	Option.getOrElse(Schema.decodeUnknownOption(FileJson)(text), () =>
		Option.isSome(Schema.decodeUnknownOption(NewerJson)(text)) ? "newer_version" : "malformed",
	);

/** A record that its type allows and the file cannot hold is the caller's mistake. The message shows none of it. */
const written = (text: Option.Option<string>): Effect.Effect<string> =>
	Option.match(text, {
		onNone: () => Effect.die(new Error("TokenStore.write: pending.sentAt must be a finite number")),
		onSome: Effect.succeed,
	});

/** The text of the plain file for `record`. */
export const plainText = ({ tokens, pending }: StoredRecord): Effect.Effect<string> =>
	written(
		Schema.encodeOption(PlainJson)({
			version: 1,
			protection: "file",
			tokens,
			...(pending === undefined ? {} : { pending }),
		}),
	);

/** A new key: 32 random bytes, as 64 hex digits. */
export const newKey: Effect.Effect<Redacted.Redacted<string>, never, SecureRandom.SecureRandom> = Effect.map(
	SecureRandom.SecureRandom.use((random) => random.randomBytes(32)),
	(bytes) => Redacted.make(Hex.encode(bytes)),
);

/** Our own key text always decodes. One that did not would be refused below for its length. */
const aeadKey = (key: Redacted.Redacted<string>) =>
	Aead.key(
		Aead.aes256Gcm,
		Result.getOrElse(Hex.decode(Redacted.value(key)), () => new Uint8Array()),
	);

const bytesOf = (text: string) => new TextEncoder().encode(text);

/** What is bound to the ciphertext: a file under another name, or of another version or form, does not open. */
const boundTo = (name: string) => bytesOf(JSON.stringify([1, "keychain", name]));

/** The text of the encrypted file for `record`, bound to the file's `name`. */
export const sealedText = (
	record: StoredRecord,
	key: Redacted.Redacted<string>,
	name: string,
): Effect.Effect<string, never, Aead.Aead | SecureRandom.SecureRandom> =>
	Effect.gen(function* () {
		const plaintext = bytesOf(yield* written(Schema.encodeOption(RecordJson)(record)));
		const aead = yield* Aead.Aead;
		const nonce = yield* SecureRandom.SecureRandom.use((random) => random.randomBytes(12));
		const data = yield* aeadKey(key).pipe(
			Effect.flatMap((opened) => aead.encrypt(opened, plaintext, { nonce, aad: boundTo(name) })),
			// Only a runtime with no WebCrypto fails here.
			Effect.orDie,
		);
		return Schema.encodeSync(SealedJson)({ version: 1, protection: "keychain", nonce, data });
	});

/** The record in an encrypted file, or `undefined` where the file, its name or the key is not the one it was made with. */
export const open = (
	{ nonce, data }: Sealed,
	key: Redacted.Redacted<string>,
	name: string,
): Effect.Effect<StoredRecord | undefined, never, Aead.Aead> =>
	Effect.gen(function* () {
		const aead = yield* Aead.Aead;
		const plaintext = yield* aead.decrypt(yield* aeadKey(key), data, { nonce, aad: boundTo(name) });
		return Option.getOrUndefined(Schema.decodeUnknownOption(RecordJson)(new TextDecoder().decode(plaintext)));
	}).pipe(
		// Any other failure is the cipher's and says nothing of the file.
		Effect.catchIf(
			({ reason }) => reason._tag === "DecryptionFailed",
			() => Effect.succeed(undefined),
		),
		Effect.orDie,
	);
