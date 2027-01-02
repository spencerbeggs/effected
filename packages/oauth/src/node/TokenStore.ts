/**
 * Keeps one person's sign-in where several processes share it: the service,
 * its layers over a file, the system keychain and memory, and a double for
 * tests.
 *
 * @packageDocumentation
 */

import { NodeRunOnce } from "@effected/commands/node";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import type { Aead, Digest, SecureRandom } from "effect/crypto";
import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type { ChildProcessSpawner } from "effect/process";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import { identify, identityOf } from "../internal/identity.js";
import type * as TokenSet from "../TokenSet.js";
import type { KeychainItem } from "./internal/keychain.js";
import { keychainOf } from "./internal/keychain.js";
import { Platform } from "./internal/platform.js";
import { withPreflight } from "./internal/preflight.js";
import type { Sealed } from "./internal/storeFile.js";
import { MAX_BYTES, newKey, open, parse, plainText, sealedText, shortDigest } from "./internal/storeFile.js";

/** How long `withLock` waits for a lock another caller has. */
const LOCK_TIMEOUT: Duration.Input = "90 seconds";

/** How often it looks again: a look is a few file system calls, and a refresh takes longer than this. */
const LOCK_RETRY = Schedule.spaced("100 millis");

/**
 * How old a lock can be, and how far ahead of the clock, before its holder counts as gone although its process id runs:
 * after a crash that id may be another program's. A day is also longer than most sleeps of a laptop.
 */
const LOCK_AGE: Duration.Input = "24 hours";

/** How many times an encrypted file is tried when it is another one each time. */
const TRIES = 3;

/**
 * What a {@link TokenStore.TokenStore} keeps for one sign-in.
 *
 * @public
 */
export interface SignInRecord {
	/** The person's tokens. */
	readonly tokens: TokenSet.TokenSet;
	/**
	 * A refresh of `tokens` that has begun, written before its request is sent.
	 * A record that still has it was left by a refresh that did not finish, so
	 * the issuer may have spent the refresh token.
	 */
	readonly pending?: {
		/**
		 * Which refresh this is, new for each one. One that finds another id here,
		 * or none, has lost the lock meanwhile, and the record is not its own.
		 */
		readonly id: string;
		/** When the request was sent, in milliseconds since the epoch. */
		readonly sentAt: number;
		/** Whether it was sent a second time. */
		readonly resent: boolean;
	};
}

/**
 * Which sign-in a {@link TokenStore.TokenStore} keeps, and where.
 *
 * @remarks
 * `issuer`, `clientId` and `resource` must be the client's own, or
 * `Session.make` dies. So write them once, as a constant for both:
 *
 * ```ts
 * import { OAuthClient } from "@effected/oauth";
 * import { TokenStore } from "@effected/oauth/node";
 *
 * const identity = {
 *   issuer: "https://issuer.example.com",
 *   clientId: "example-client",
 *   resource: "https://api.example.com",
 * };
 *
 * const Store = TokenStore.layer({ ...identity, directory: "/home/person/.local/share/example" });
 * const client = OAuthClient.make({ ...identity, scopes: ["read", "offline_access"] });
 * ```
 *
 * @public
 */
export interface Options {
	/**
	 * The directory of the file. It is made when it is first needed, for its
	 * owner alone. One that exists keeps its permissions. A relative path is
	 * resolved once, when the layer is built. `AppDirs` of `@effected/xdg`
	 * answers a directory for the application's data.
	 */
	readonly directory: string;
	/** The issuer, as the client has it. */
	readonly issuer: string;
	/** The client id. */
	readonly clientId: string;
	/** The `resource` the tokens are for, where the client asks for one. Another resource is another sign-in. */
	readonly resource?: string;
}

/**
 * The store could not do what was asked. What it kept is as it was before,
 * apart from a `clear`.
 *
 * @remarks
 * `reason` is the routing key:
 *
 * - `locked`: there is an encrypted sign-in, and its key cannot be read here,
 *   for example over ssh, in a sandbox or while the keychain is locked. It may
 *   work again elsewhere or later, so do not start another sign-in by yourself.
 *   It is lost for good where the keychain item was deleted or the file was
 *   moved to another directory. This cannot be told apart, and then only
 *   `clear` and a new sign-in help.
 * - `busy`: another caller held the lock for the whole wait of 90 seconds, or
 *   the file was replaced each time it was read, or a `Session` found in the
 *   middle of a refresh that another program had taken the lock, or a
 *   `Session` was stopped twice while it held the lock, for about a day or by a
 *   clock that was set that far. Try again.
 * - `malformed`: the file is not one a store wrote, was changed or renamed, or
 *   is larger than 1 MiB. Only `clear` removes it.
 * - `newer_version`: a later version of this package wrote the file. Only
 *   `clear` removes it.
 * - `io`: the file system refused.
 * - `keychain_unavailable`: `layerKeychain` has no keychain to keep a new key
 *   in. Nothing was written.
 *
 * It holds no token, no key, no path and no text of the file or of a keychain
 * program.
 *
 * @public
 */
export class TokenStoreError extends Schema.TaggedError<TokenStoreError>()("TokenStoreError", {
	/** Why it failed; the routing key. */
	reason: Schema.Literals(["locked", "busy", "malformed", "newer_version", "io", "keychain_unavailable"]),
	/** What happened, for a person. */
	message: Schema.String,
}) {}

const MESSAGES: Readonly<Record<TokenStoreError["reason"], string>> = {
	locked: "the stored sign-in is encrypted, and its key cannot be read from the system keychain here",
	busy: "another program is still using the stored sign-in",
	malformed: "the stored sign-in cannot be read: its file is damaged or was not written by this program",
	newer_version: "the stored sign-in was written by a newer version of this program",
	io: "the file of the stored sign-in could not be used",
	keychain_unavailable: "the system keychain cannot be used here",
};

const failed = (reason: TokenStoreError["reason"]) => TokenStoreError.make({ reason, message: MESSAGES[reason] });

/**
 * The operations of a {@link TokenStore.TokenStore}.
 *
 * @public
 */
export interface Shape {
	/** The sign-in, or none where nothing is stored. */
	readonly read: Effect.Effect<Option.Option<SignInRecord>, TokenStoreError>;
	/**
	 * Stores `record` in place of what is there. A file that is `malformed`, of a
	 * `newer_version` or `locked` is not replaced: it fails with that reason.
	 * A record too large for a file of 1 MiB is a defect. Call it inside
	 * `withLock`.
	 */
	readonly write: (record: SignInRecord) => Effect.Effect<void, TokenStoreError>;
	/**
	 * Removes the sign-in, whatever its file holds, and then its key. It
	 * succeeds where nothing is stored, and where the key cannot be removed: a
	 * key without its file opens nothing. Call it inside `withLock`.
	 *
	 * It removes the store's own path alone. Tokens can outlive it in a
	 * `.effected-*.tmp` file beside it, private as well, that a process killed in
	 * the middle of a `write` left. Where that path is a link, the file behind it
	 * stays.
	 */
	readonly clear: Effect.Effect<void, TokenStoreError>;
	/**
	 * Runs `effect` while no other caller of `withLock` runs, in this process or
	 * another, and answers what it answers.
	 *
	 * @remarks
	 * `read`, `write` and `clear` take no lock themselves. Put a `write` or a
	 * `clear` in here together with the `read` it depends on, and with the
	 * request between them. A `read` alone needs no lock, since a file is
	 * replaced whole. Do not call it inside itself: the inner call waits for the
	 * outer one, and fails as `busy`.
	 *
	 * It waits up to 90 seconds for its turn, then fails as `busy` without
	 * running `effect`. The lock is released however `effect` ends, so bound what
	 * `effect` does.
	 *
	 * The lock of `layerMemory` has no age. That of the file layers lasts for up
	 * to 24 hours: a holder that is suspended for longer, as on a laptop that
	 * sleeps, can lose it while it is still alive, and is not told. The `id` of
	 * `pending` shows it whether the stored record is still its own.
	 *
	 * A holder of a file layer's lock that died loses it at once. That is told by
	 * its process id on the same host. Where another process has that id by now,
	 * or the host's name has changed, the lock stays until it is 24 hours old.
	 * The same limit holds for a lock dated ahead of the clock.
	 */
	readonly withLock: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E | TokenStoreError, R>;
	/**
	 * What protects the stored sign-in, or would protect a new one where nothing
	 * is stored: a key in the system `"keychain"`, the permissions of a
	 * `"file"`, or nothing but this process's `"memory"`.
	 *
	 * @remarks
	 * For a new one it is what a look at the keychain promises, and nothing is
	 * stored to find out. A keychain that answers may still refuse a new key, and
	 * on Linux a locked keyring looks like an empty one. Ask again after a
	 * `write` to know.
	 */
	readonly protection: Effect.Effect<"keychain" | "file" | "memory", TokenStoreError>;
}

/** A store's own part, before {@link serviceOf} adds what all of them share. */
interface Parts extends Omit<Shape, "withLock"> {
	/** Runs `effect` under the lock. */
	readonly hold: <R>(effect: Effect.Effect<boolean, never, R>) => Effect.Effect<boolean, TokenStoreError, R>;
}

/** The service over `parts`, with its spans. */
const serviceOf = ({ read, write, clear, hold, protection }: Parts): Shape => ({
	read: read.pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.TokenStore.read")),
	write: Effect.fn("effected.oauth.TokenStore.write")((record: SignInRecord) => write(record), SpanSeal.seal),
	clear: clear.pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.TokenStore.clear")),
	// The effect's own end goes around the lock and not through it: the lock's spans would end with it, and it may be a
	// token. It also keeps the effect's errors apart from the lock's.
	withLock: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
		Effect.flatMap(Deferred.make<A, E>(), (ended) =>
			hold(Deferred.into(effect, ended)).pipe(
				SpanSeal.seal,
				Effect.withSpan("effected.oauth.TokenStore.withLock"),
				Effect.andThen(Deferred.await(ended)),
			),
		),
	protection: protection.pipe(SpanSeal.seal, Effect.withSpan("effected.oauth.TokenStore.protection")),
});

/** The system keychain as one store uses it: each step asks it anew, and no key is kept between them. */
interface Keys {
	readonly find: Effect.Effect<Redacted.Redacted<string> | undefined, TokenStoreError>;
	/** A key for a store that has no encrypted file, or `undefined` where the keychain does not keep one. */
	readonly obtain: Effect.Effect<Redacted.Redacted<string> | undefined, TokenStoreError>;
	/** Whether a new key would probably be kept. */
	readonly reachable: Effect.Effect<boolean>;
	readonly remove: Effect.Effect<void>;
	readonly seal: (record: SignInRecord, key: Redacted.Redacted<string>) => Effect.Effect<string>;
	readonly open: (sealed: Sealed, key: Redacted.Redacted<string>) => Effect.Effect<SignInRecord | undefined>;
}

type KeyServices = Aead.Aead | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner;

/**
 * `item` names the key, and fails where that cannot be told. `likelyItem` then names it as well as it can, for the steps
 * that rely on no key.
 */
const keysOf = (
	name: string,
	item: Effect.Effect<KeychainItem, TokenStoreError>,
	likelyItem: Effect.Effect<KeychainItem>,
): Effect.Effect<Keys, never, KeyServices> =>
	Effect.gen(function* () {
		const services = yield* Effect.context<KeyServices>();
		const keychain = keychainOf(yield* Platform);
		const provided = Effect.provideContext(services);
		const look = <E>(named: Effect.Effect<KeychainItem, E>) =>
			Effect.gen(function* () {
				return keychain === undefined ? ({ _tag: "Unreachable" } as const) : yield* keychain.find(yield* named);
			}).pipe(provided);
		const find = Effect.map(look(item), (found) => (found._tag === "Found" ? found.key : undefined));
		return {
			find,
			obtain: Effect.gen(function* () {
				const found = yield* look(item);
				if (found._tag === "Found") return found.key;
				if (found._tag === "Unreachable" || keychain === undefined) return undefined;
				const key = yield* newKey;
				if (!(yield* keychain.add(yield* item, key))) return undefined;
				const kept = yield* find;
				return kept !== undefined && Redacted.value(kept) === Redacted.value(key) ? key : undefined;
			}).pipe(provided),
			reachable: Effect.map(look(likelyItem), ({ _tag }) => _tag !== "Unreachable"),
			remove: Effect.gen(function* () {
				if (keychain !== undefined) yield* keychain.remove(yield* likelyItem);
			}).pipe(provided),
			seal: (record, key) => provided(sealedText(record, key, name)),
			open: (sealed, key) => provided(open(sealed, key, name)),
		};
	});

/** What the file holds. */
type Stored =
	| { readonly _tag: "Nothing" }
	| { readonly _tag: "Plain"; readonly record: SignInRecord }
	| { readonly _tag: "Encrypted"; readonly sealed: Sealed; readonly text: string };

/** The same, opened: `seal` encrypts the next record with the same key. */
type Opened =
	| Exclude<Stored, { readonly _tag: "Encrypted" }>
	| {
			readonly _tag: "Opened";
			readonly record: SignInRecord;
			readonly seal: (record: SignInRecord) => Effect.Effect<string>;
	  };

type FileServices = FileSystem.FileSystem | Path.Path;

const io = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.mapError(effect, () => failed("io"));

/**
 * A store in one file. `form` is that of a new file: plain, encrypted or else a failure, or encrypted where that works.
 * Without `keysFor` an encrypted file stays shut.
 */
const fileStore = <R = never>(
	options: Options,
	form: "plain" | "encrypted" | "either",
	keysFor?: (...args: Parameters<typeof keysOf>) => Effect.Effect<Keys, never, R>,
): Effect.Effect<Shape, never, R | FileServices | Digest.Digest> =>
	Effect.gen(function* () {
		const services = yield* Effect.context<FileServices | Digest.Digest>();
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const digest = yield* shortDigest(JSON.stringify(identityOf(options)));
		const directory = path.resolve(options.directory);
		const name = `${digest}.json`;
		const file = path.join(directory, name);
		// The directory is the item's account: a program with a directory per person has one key for each, and clearing one
		// sign-in does not take another's. By its real path, so that a link to it leads to the same key.
		const itemIn = (place: string): Effect.Effect<KeychainItem> =>
			shortDigest(place).pipe(
				Effect.map((account) => ({ name: `effected-oauth-${digest}`, account })),
				Effect.provideContext(services),
			);
		const realPath = fs.realPath(directory);
		const keys =
			keysFor === undefined
				? undefined
				: yield* keysFor(
						name,
						Effect.flatMap(io(realPath), itemIn),
						realPath.pipe(
							Effect.orElseSucceed(() => directory),
							Effect.flatMap(itemIn),
						),
					);

		/** The file and what kind of entry it is; its permissions are tightened where they are looser than ours. */
		const look: Effect.Effect<Stored, TokenStoreError> = Effect.gen(function* () {
			const entry = yield* fs.lstat(file);
			// A link is read through, as any path is, and its target's permissions are not ours to change.
			const { type, size } = entry.type === "SymbolicLink" ? yield* fs.stat(file) : entry;
			// A read of anything else, such as a pipe, might never end.
			if (type !== "File") return yield* failed("io");
			if (entry.type === "File" && (entry.mode & 0o077) !== 0) yield* Effect.ignore(fs.chmod(file, 0o600));
			if (Number(size) > MAX_BYTES) return yield* failed("malformed");
			const text = yield* fs.readFileString(file);
			const found = parse(text);
			if (typeof found === "string") return yield* failed(found);
			return found.protection === "keychain"
				? { _tag: "Encrypted" as const, sealed: found, text }
				: { _tag: "Plain" as const, record: recordOf(found) };
		}).pipe(
			Effect.catchTag("PlatformError", (error) =>
				error.reason._tag === "NotFound" ? Effect.succeed({ _tag: "Nothing" as const }) : Effect.fail(failed("io")),
			),
		);

		/** The record and key of an encrypted file. A key that is not found is no proof that it is gone, so that is `locked`. */
		const unlock = (sealed: Sealed) =>
			Effect.gen(function* () {
				const key = keys === undefined ? undefined : yield* keys.find;
				if (keys === undefined || key === undefined) return yield* failed("locked");
				const record = yield* keys.open(sealed, key);
				if (record === undefined) return yield* failed("malformed");
				return { _tag: "Opened" as const, record, seal: (next: SignInRecord) => keys.seal(next, key) };
			});

		/**
		 * What the file holds, opened. While the keychain is asked, another process may clear or replace the file and its
		 * key, and the answer to that is not that this one is `locked` or `malformed`. So a failure counts only for a file
		 * that is still the same.
		 */
		const load: Effect.Effect<Opened, TokenStoreError> = Effect.gen(function* () {
			let found = yield* look;
			for (let tried = 0; tried < TRIES; tried += 1) {
				if (found._tag !== "Encrypted") return found;
				const opened = yield* Effect.result(unlock(found.sealed));
				if (Result.isSuccess(opened)) return opened.success;
				const now = yield* look;
				if (now._tag === "Encrypted" && now.text === found.text) return yield* opened.failure;
				found = now;
			}
			return found._tag === "Encrypted" ? yield* failed("busy") : found;
		});

		/** The text that replaces `found`. Every failure comes before anything is written. */
		const textFor = (found: Opened, record: SignInRecord): Effect.Effect<string, TokenStoreError> =>
			Effect.gen(function* () {
				if (found._tag === "Opened") return yield* found.seal(record);
				if (keys === undefined || (form === "either" && found._tag === "Plain")) return yield* plainText(record);
				const key = yield* keys.obtain;
				if (key !== undefined) return yield* keys.seal(record, key);
				return form === "either" ? yield* plainText(record) : yield* failed("keychain_unavailable");
			});

		const makeDirectory = Effect.suspend(() =>
			fs.makeDirectory(directory, { mode: 0o700 }).pipe(
				Effect.catchIf(
					(error) => error.reason._tag === "AlreadyExists",
					() => Effect.void,
				),
			),
		);
		/** Its parents get the usual permissions: a recursive call would give them this mode as well. */
		const ensureDirectory = makeDirectory.pipe(
			Effect.catchIf(
				(error) => error.reason._tag === "NotFound",
				() => Effect.andThen(fs.makeDirectory(path.dirname(directory), { recursive: true }), makeDirectory),
			),
			io,
		);

		const parts: Parts = {
			read: Effect.gen(function* () {
				const found = yield* load;
				return found._tag === "Nothing" ? Option.none() : Option.some(found.record);
			}),
			write: (record) =>
				Effect.gen(function* () {
					yield* ensureDirectory;
					const bytes = new TextEncoder().encode(yield* textFor(yield* load, record));
					if (bytes.length > MAX_BYTES) {
						return yield* Effect.die(new Error("TokenStore.write: the record is too large for its file"));
					}
					// `replace` puts a new file where a link was, so the tokens never go where a link leads. `confineTo` would add
					// nothing, since no directory lies between this one and the file, and it refuses every write on a file system
					// without inode numbers.
					yield* io(AtomicFile.write(file, bytes, { mode: 0o600, links: "replace" }));
				}).pipe(Effect.provideContext(services)),
			clear: Effect.gen(function* () {
				yield* io(fs.remove(file, { force: true }));
				if (keys !== undefined) yield* keys.remove;
			}),
			hold: <R2>(effect: Effect.Effect<boolean, never, R2>) =>
				Effect.contextWith((caller: Context.Context<R2>) =>
					ensureDirectory.pipe(
						Effect.andThen(
							// With the caller's own services: these ones are for the lock.
							AtomicFile.withLock(`${file}.lock`, Effect.provideContext(effect, caller), {
								owner: NodeRunOnce.liveness,
								timeout: LOCK_TIMEOUT,
								retry: LOCK_RETRY,
								staleAfter: LOCK_AGE,
								clockSkew: LOCK_AGE,
								mode: 0o600,
							}).pipe(Effect.mapError((error) => failed(error._tag === "AtomicFileLockBusyError" ? "busy" : "io"))),
						),
						Effect.provideContext(services),
					),
				),
			protection: Effect.gen(function* () {
				const found = yield* look;
				if (found._tag !== "Nothing") return found._tag === "Plain" ? "file" : "keychain";
				if (keys === undefined) return "file";
				if (yield* keys.reachable) return "keychain";
				return form === "either" ? "file" : yield* failed("keychain_unavailable");
			}),
		};
		const store = identify(serviceOf(parts), options);
		if (form !== "encrypted" || keys === undefined) return store;
		// Only here can the keychain stop a sign-in. For `layer` the look would be for nothing, and a locked keychain may ask
		// the person for its password each time. The key of an encrypted file was read with it.
		return withPreflight(
			store,
			Effect.gen(function* () {
				if ((yield* look)._tag !== "Encrypted" && !(yield* keys.reachable))
					return yield* failed("keychain_unavailable");
			}),
		);
	});

const recordOf = ({ tokens, pending }: SignInRecord): SignInRecord => ({
	tokens,
	...(pending === undefined ? {} : { pending }),
});

const memoryStore: Effect.Effect<Shape> = Effect.gen(function* () {
	const kept = yield* Ref.make(Option.none<SignInRecord>());
	let held = false;
	const take = Effect.acquireRelease(
		Effect.suspend(() => {
			if (held) return Effect.fail(failed("busy"));
			held = true;
			return Effect.void;
		}),
		() =>
			Effect.sync(() => {
				held = false;
			}),
	).pipe(Effect.retry(LOCK_RETRY.pipe(Schedule.upTo({ duration: LOCK_TIMEOUT }))));
	return serviceOf({
		read: Ref.get(kept),
		write: (record) => Ref.set(kept, Option.some(record)),
		clear: Ref.set(kept, Option.none()),
		// In a scope of its own, so that one the effect asks for is still the caller's.
		hold: (effect) =>
			Effect.acquireUseRelease(
				Scope.make(),
				(scope) => Effect.andThen(Scope.provide(take, scope), effect),
				(scope) => Scope.close(scope, Exit.void),
			),
		protection: Effect.succeed("memory"),
	});
});

/**
 * Keeps one person's sign-in, for one issuer, client and resource, where
 * several processes share it.
 *
 * @remarks
 * Each file layer keeps it in one file in the directory, named by a digest of
 * the issuer, the client id and the resource. The file is replaced whole, is
 * synced to the disk first, and can be read by its owner alone (mode 0600). A
 * file found with looser permissions is tightened. On Windows a file mode
 * protects nothing: who can read the file there is decided by the directory's
 * own permissions, which in the person's profile are the person's. A power
 * failure right after a write can bring the old file back, and with it a
 * refresh token that is already spent and is then sent again, which can end
 * the sign-in.
 *
 * With `layerKeychain`, and with `layer` where the file was first made while
 * the keychain worked, the file is encrypted (AES-256-GCM), and its key is
 * kept in the login keychain of macOS or, through `secret-tool`, in the keyring
 * of a Linux desktop. A copy of the file alone is then useless without the
 * key. One that has the keychain too, such as a backup of the whole home
 * directory, is only as safe as the keychain's own password. It does not stop
 * another program that the same person runs: that one can ask the keychain as
 * this one does. The key belongs to the directory as well, so a file that was
 * moved to another one is `locked`. No other system has a keychain here,
 * Windows included. A keychain program that has not answered after 30 seconds
 * is stopped.
 *
 * Choose the layer once per application, so that all its processes use the
 * same one, and bind it to a constant. The layers need `FileSystem` and `Path`,
 * and `Digest`; the keychain ones need `Aead`, `SecureRandom` and
 * `ChildProcessSpawner` too. `NodeServices.layer` of `@effect/platform-node`
 * has the platform's, and `effect/crypto` the rest.
 *
 * @example
 * ```ts
 * import type { TokenSet } from "@effected/oauth";
 * import { TokenStore } from "@effected/oauth/node";
 * import { Effect, Layer, Option } from "effect";
 * import { Aead, Digest, SecureRandom } from "effect/crypto";
 *
 * const Crypto = Layer.mergeAll(
 *   Digest.layerWebCrypto,
 *   Aead.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto)),
 * );
 *
 * // Provide `NodeServices.layer` at the program's edge.
 * const Store = TokenStore.layer({
 *   directory: "/home/person/.local/share/example",
 *   issuer: "https://issuer.example.com",
 *   clientId: "example-client",
 * }).pipe(Layer.provide(Crypto));
 *
 * const keep = Effect.fn(function* (tokens: TokenSet.TokenSet) {
 *   const store = yield* TokenStore.TokenStore;
 *   yield* store.withLock(store.write({ tokens }));
 *   return yield* store.protection;
 * });
 *
 * const signedIn = TokenStore.TokenStore.use((store) => store.read).pipe(Effect.map(Option.isSome), Effect.provide(Store));
 * ```
 *
 * @public
 */
export class TokenStore extends Context.Service<TokenStore, Shape>()("@effected/oauth/TokenStore") {}

/**
 * A plain file, protected by its permissions. It never runs a keychain
 * program, so an encrypted file that another layer left is `locked`.
 *
 * @public
 */
export const layerFile = (
	options: Options,
): Layer.Layer<TokenStore, never, FileSystem.FileSystem | Path.Path | Digest.Digest> =>
	Layer.effect(TokenStore, fileStore(options, "plain"));

/**
 * An encrypted file, or none: where the keychain cannot keep a key, the
 * first `write` fails as `keychain_unavailable`. `Session.signIn` asks for
 * the keychain before it opens anything. A caller who writes without
 * `Session` can ask for `protection` where nothing is stored yet. A plain
 * file that is there is read, and encrypted by the next `write`.
 *
 * A store copied from this one, as in `{ ...store, write }`, keeps that
 * check of the keychain. Build a store that keeps its records elsewhere
 * member by member.
 *
 * @public
 */
export const layerKeychain = (
	options: Options,
): Layer.Layer<
	TokenStore,
	never,
	| FileSystem.FileSystem
	| Path.Path
	| Digest.Digest
	| Aead.Aead
	| SecureRandom.SecureRandom
	| ChildProcessSpawner.ChildProcessSpawner
> => Layer.effect(TokenStore, fileStore(options, "encrypted", keysOf));

/**
 * An encrypted file where the keychain works, and a plain one where it does
 * not. That is decided when a new file is made; after that `write` keeps the
 * form of the file it finds, so a plain file stays plain where the keychain
 * works, a new sign-in included. A `clear` before the next `write`, or
 * `layerKeychain`, changes that. An encrypted file whose key cannot be read is
 * `locked`, and is never replaced by a plain one. `protection` says which it
 * is, for a warning to the person.
 *
 * @public
 */
export const layer = (
	options: Options,
): Layer.Layer<
	TokenStore,
	never,
	| FileSystem.FileSystem
	| Path.Path
	| Digest.Digest
	| Aead.Aead
	| SecureRandom.SecureRandom
	| ChildProcessSpawner.ChildProcessSpawner
> => Layer.effect(TokenStore, fileStore(options, "either", keysOf));

/**
 * The memory of this process, for tests and for a sign-in that ends with the
 * program. Each build of it starts empty.
 *
 * @public
 */
export const layerMemory: Layer.Layer<TokenStore> = Layer.effect(TokenStore, memoryStore);

/** A member of {@link makeTest} that is a function, not stubbed. It dies when its effect is run and not when it is called. */
const uncalled = (member: string): Effect.Effect<never> =>
	Effect.die(new Error(`TokenStore.makeTest: ${member}() was called but not stubbed — pass a \`${member}\` override.`));

/** The same for a member that is an effect. */
const unread = (member: string): Effect.Effect<never> =>
	Effect.die(new Error(`TokenStore.makeTest: ${member} was read but not stubbed — pass a \`${member}\` override.`));

/**
 * A double for a store that fails as a test asks. `read`, `write`, `clear` and
 * `protection` die when they are run unless they are stubbed, and the defect
 * names the member.
 *
 * @remarks
 * `withLock` runs its effect unless it is stubbed: **a recorded exception to the
 * die-on-unstubbed rule.** `Session` reads, refreshes and writes inside it, so a
 * test of a failing `write` would otherwise have to restate it each time. It
 * keeps nobody out: for two callers at once use {@link TokenStore.layerMemory},
 * which has a real lock. That one is also the better double wherever the store
 * only has to work.
 *
 * It is for no issuer and no client id, so `Session.make` takes it with any
 * client.
 *
 * @public
 */
export const makeTest = (overrides: Partial<Shape> = {}): Shape => ({
	read: overrides.read ?? unread("read"),
	write: overrides.write ?? (() => uncalled("write")),
	clear: overrides.clear ?? unread("clear"),
	withLock: overrides.withLock ?? ((effect) => effect),
	protection: overrides.protection ?? unread("protection"),
});

/**
 * {@link TokenStore.makeTest} behind a `Layer`.
 *
 * @example
 * ```ts
 * import type { OAuthClient } from "@effected/oauth";
 * import { Session, TokenStore } from "@effected/oauth/node";
 * import { Effect } from "effect";
 *
 * declare const client: OAuthClient.OAuthClient;
 *
 * // A sign-in whose key the keychain does not give out here.
 * const Locked = TokenStore.layerTest({
 *   read: Effect.fail(TokenStore.TokenStoreError.make({ reason: "locked", message: "the keychain is locked" })),
 * });
 *
 * const error = Session.make({ client }).pipe(
 *   Effect.flatMap((session) => Effect.flip(session.accessToken)),
 *   Effect.provide(Locked),
 * );
 * ```
 *
 * @public
 */
export const layerTest = (overrides: Partial<Shape> = {}): Layer.Layer<TokenStore> =>
	Layer.succeed(TokenStore, makeTest(overrides));
