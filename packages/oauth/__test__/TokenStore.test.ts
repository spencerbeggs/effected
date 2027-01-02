import { spawnSync } from "node:child_process";
import { hostname } from "node:os";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import type { FileSystem } from "effect";
import {
	Context,
	Deferred,
	Effect,
	Exit,
	Fiber,
	FileSystem as Files,
	Layer,
	Option,
	Path,
	PlatformError,
	Redacted,
	Scope,
} from "effect";
import { Aead, CryptoError } from "effect/crypto";
import { TestClock } from "effect/testing";
import { open } from "../src/node/internal/storeFile.js";
import { Session, TokenStore } from "../src/node.js";
import * as TokenSet from "../src/TokenSet.js";
import { assertNoSecret, everyText, holdsSecret, recordSpans, spanText } from "./support/client.js";
import { NOISE } from "./support/keychain.js";
import { anHourLater, makeWorld, outcome } from "./support/session.js";
import type { FileLayer } from "./support/store.js";
import { Crypto, DIGEST, DIRECTORY, FILE, PENDING, RECORD, makeMachine, plainOf } from "./support/store.js";

const OTHER: TokenStore.SignInRecord = {
	tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make("secret-new-access") }),
};

const reasonOf = <A, R>(effect: Effect.Effect<A, TokenStore.TokenStoreError, R>) =>
	Effect.map(Effect.flip(effect), (error) => {
		assert.instanceOf(error, TokenStore.TokenStoreError);
		return error.reason;
	});

const assertStored = (store: TokenStore.Shape, record: TokenStore.SignInRecord) =>
	Effect.map(store.read, (read) =>
		assert.deepStrictEqual(Option.getOrUndefined(Option.map(read, plainOf)), plainOf(record)),
	);

const denied = (method: string) =>
	Effect.fail(PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method }));

/**
 * Runs `effect` while the clock goes on, for a keychain that hangs. In steps, because the spawn comes only after real
 * WebCrypto work, which no clock drives. How long the limit is, is tested in keychain.test.ts.
 */
const whileTimePasses = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Effect.gen(function* () {
		const running = yield* Effect.forkChild(effect, { startImmediately: true });
		while (running.pollUnsafe() === undefined) {
			yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)));
			yield* TestClock.adjust("1 second");
		}
		return yield* Fiber.join(running);
	});

/** For a test that lets the lock's whole limit pass, which is hundreds of looks at the lock, on a machine that is busy. */
const LONG_WAIT = 30_000;

const HOUR = 3_600_000;

/** A store of each kind, new for every test. */
const KINDS = {
	layerFile: Effect.flatMap(makeMachine(), ({ store }) => store("layerFile")),
	"layerKeychain on macOS": Effect.flatMap(makeMachine("darwin"), ({ store }) => store("layerKeychain")),
	"layerKeychain on Linux": Effect.flatMap(makeMachine("linux"), ({ store }) => store("layerKeychain")),
	layer: Effect.flatMap(makeMachine("darwin"), ({ store }) => store("layer")),
	"layer on Windows": Effect.flatMap(makeMachine("win32"), ({ store }) => store("layer")),
	layerMemory: Effect.map(Layer.build(TokenStore.layerMemory), Context.get(TokenStore.TokenStore)),
};

for (const [kind, make] of Object.entries(KINDS)) {
	describe(kind, () => {
		it.effect("keeps one sign-in: none, then what was written last, then none", () =>
			Effect.gen(function* () {
				const store = yield* make;
				assert.isTrue(Option.isNone(yield* store.read));
				yield* store.write(PENDING);
				yield* assertStored(store, PENDING);
				yield* store.write(OTHER);
				yield* assertStored(store, OTHER);
				yield* store.clear;
				assert.isTrue(Option.isNone(yield* store.read));
				yield* store.clear;
				yield* store.write(RECORD);
				yield* assertStored(store, RECORD);
			}),
		);

		it.effect("runs one fiber at a time under the lock", () =>
			Effect.gen(function* () {
				const store = yield* make;
				let inside = 0;
				let peak = 0;
				const step = store.withLock(
					Effect.gen(function* () {
						inside += 1;
						peak = Math.max(peak, inside);
						yield* Effect.sleep("1 second");
						inside -= 1;
						return "done";
					}),
				);
				const all = yield* Effect.forkChild(Effect.all([step, step, step], { concurrency: "unbounded" }), {
					startImmediately: true,
				});
				yield* TestClock.adjust("10 seconds");
				assert.deepStrictEqual(yield* Fiber.join(all), ["done", "done", "done"]);
				assert.strictEqual(peak, 1);
			}),
		);

		it.effect("answers as the effect does, and lets go however it ends", () =>
			Effect.gen(function* () {
				const store = yield* make;
				// An error of the store's own type is the effect's as well, and is not taken for the lock's.
				const own = TokenStore.TokenStoreError.make({ reason: "malformed", message: "from inside" });
				assert.strictEqual(yield* Effect.flip(store.withLock(Effect.fail(own))), own);
				assert.isTrue(Exit.hasDies(yield* Effect.exit(store.withLock(Effect.die("broken")))));
				assert.isTrue(Exit.hasInterrupts(yield* Effect.exit(store.withLock(Effect.interrupt))));
				const holding = yield* Effect.forkChild(store.withLock(Effect.never), { startImmediately: true });
				yield* TestClock.adjust("1 second");
				yield* Fiber.interrupt(holding);
				assert.strictEqual(yield* store.withLock(Effect.succeed("free")), "free");
			}),
		);

		it.effect(
			"is busy after 90 seconds, and a wait that is interrupted leaves no lock",
			() =>
				Effect.gen(function* () {
					const store = yield* make;
					const leave = yield* Deferred.make<void>();
					const holding = yield* Effect.forkChild(store.withLock(Deferred.await(leave)), { startImmediately: true });
					yield* TestClock.adjust("1 second");
					let ran = false;
					const waiter = store.withLock(
						Effect.sync(() => {
							ran = true;
						}),
					);
					const interrupted = yield* Effect.forkChild(waiter, { startImmediately: true });
					const waiting = yield* Effect.forkChild(waiter, { startImmediately: true });
					yield* TestClock.adjust("89 seconds");
					assert.isUndefined(waiting.pollUnsafe());
					yield* Fiber.interrupt(interrupted);
					yield* TestClock.adjust("2 seconds");
					assert.strictEqual(yield* reasonOf(Fiber.join(waiting)), "busy");
					assert.isFalse(ran);
					yield* Deferred.succeed(leave, undefined);
					yield* Fiber.join(holding);
					yield* waiter;
					assert.isTrue(ran);
				}),
			LONG_WAIT,
		);

		it.effect("leaves the effect the caller's own services", () =>
			Effect.gen(function* () {
				const store = yield* make;
				const scope = yield* Scope.make();
				let closed = false;
				const mine = yield* MemoryFileSystem.make;
				const seen = yield* store
					.withLock(
						Effect.gen(function* () {
							yield* Effect.addFinalizer(() =>
								Effect.sync(() => {
									closed = true;
								}),
							);
							return yield* Files.FileSystem;
						}),
					)
					.pipe(Effect.provideService(Files.FileSystem, mine), Scope.provide(scope));
				assert.strictEqual(seen, mine);
				assert.isFalse(closed);
				yield* Scope.close(scope, Exit.void);
				assert.isTrue(closed);
			}),
		);

		it.effect("puts no token in a span, whatever the effect under the lock answers", () =>
			Effect.gen(function* () {
				const store = yield* make;
				const { exit, spans } = yield* recordSpans(
					store.withLock(
						Effect.gen(function* () {
							yield* store.write(PENDING);
							yield* store.read;
							yield* store.protection;
							yield* store.clear;
							return "secret-old-access";
						}),
					),
				);
				assert.deepStrictEqual(exit, Exit.succeed("secret-old-access"));
				const names = spans.map(({ name }) => name);
				for (const operation of ["read", "write", "clear", "withLock", "protection"]) {
					assert.include(names, `effected.oauth.TokenStore.${operation}`);
				}
				for (const span of spans) {
					assert.strictEqual(span.status._tag, "Ended");
					assertNoSecret(spanText(span));
				}
			}),
		);
	});
}

describe("the file", () => {
	it.effect("is named by the issuer, the client and the resource, so each has its own", () =>
		Effect.gen(function* () {
			const { disk, store } = yield* makeMachine();
			const variants = [
				{},
				{ resource: "https://api.example.com" },
				{ clientId: "other-client" },
				{ issuer: "https://other.example.com" },
			];
			const records = variants.map((_, index) => ({
				tokens: TokenSet.TokenSet.make({ accessToken: Redacted.make(`token-${index}`) }),
			}));
			const stores = yield* Effect.forEach(variants, (over) => store("layerFile", over));
			yield* Effect.forEach(stores, (each, index) => each.write(records[index] ?? RECORD));
			for (const [index, each] of stores.entries()) yield* assertStored(each, records[index] ?? RECORD);
			assert.lengthOf(disk.volume.paths(), variants.length);
			assert.include(disk.volume.paths(), FILE);
		}),
	);

	it.effect("is 0600 in a new directory of 0700, whose new parents are as usual", () =>
		Effect.gen(function* () {
			const { store, modeOf } = yield* makeMachine();
			yield* (yield* store("layerFile")).write(RECORD);
			assert.strictEqual(yield* modeOf(FILE), 0o600);
			assert.strictEqual(yield* modeOf(DIRECTORY), 0o700);
			assert.strictEqual(yield* modeOf("/home/person/.local/share"), 0o755);
		}),
	);

	it.effect("leaves the mode of a directory that is there alone", () =>
		Effect.gen(function* () {
			const { store, modeOf } = yield* makeMachine("linux", {
				[DIRECTORY]: MemoryFileSystem.directory({ mode: 0o755 }),
			});
			const one = yield* store("layerFile");
			yield* one.withLock(one.write(RECORD));
			assert.strictEqual(yield* modeOf(DIRECTORY), 0o755);
		}),
	);

	it.effect("is tightened by a read and by a write, where it is looser", () =>
		Effect.gen(function* () {
			const { disk, store, modeOf } = yield* makeMachine();
			const one = yield* store("layerFile");
			yield* one.write(RECORD);
			for (const step of [one.read, one.protection, one.write(OTHER)]) {
				yield* disk.fileSystem.chmod(FILE, 0o644);
				yield* step;
				assert.strictEqual(yield* modeOf(FILE), 0o600);
			}
		}),
	);

	it.effect("is read where its mode cannot be changed", () =>
		Effect.gen(function* () {
			const machine = yield* makeMachine(
				"linux",
				{},
				{
					faults: { chmod: (path) => (path === FILE ? denied("chmod") : undefined) },
				},
			);
			const one = yield* machine.store("layerFile");
			yield* one.write(RECORD);
			machine.disk.remove(FILE);
			const text = JSON.stringify({ version: 1, protection: "file", tokens: { accessToken: "secret-new-access" } });
			machine.disk.write(FILE, text);
			yield* assertStored(one, OTHER);
		}),
	);

	it.effect("is written first to a new file that nobody else can read", () =>
		Effect.gen(function* () {
			const opened: Array<readonly [string, FileSystem.OpenFlag | undefined, number | undefined]> = [];
			const { store } = yield* makeMachine(
				"linux",
				{},
				{
					spies: {
						open: (path, options) => {
							if (options?.flag !== "r" && options?.flag !== undefined) opened.push([path, options.flag, options.mode]);
						},
					},
				},
			);
			yield* (yield* store("layerFile")).write(RECORD);
			assert.lengthOf(opened, 1);
			const [path, flag, mode] = opened[0] ?? [];
			assert.match(String(path), new RegExp(`^${DIRECTORY}/\\.effected-.*\\.tmp$`));
			assert.deepStrictEqual([flag, mode], ["wx", 0o600]);
		}),
	);

	it.effect("stays as it was where the new one cannot be put in place", () =>
		Effect.gen(function* () {
			let broken = false;
			const { disk, store } = yield* makeMachine(
				"linux",
				{},
				{
					faults: { rename: () => (broken ? denied("rename") : undefined) },
				},
			);
			const one = yield* store("layerFile");
			yield* one.write(RECORD);
			broken = true;
			assert.strictEqual(yield* reasonOf(one.write(OTHER)), "io");
			yield* assertStored(one, RECORD);
			assert.deepStrictEqual(disk.volume.paths(), [FILE]);
		}),
	);

	for (const target of ["/elsewhere/file", "/elsewhere/missing"]) {
		it.effect(`replaces a link to ${target}, and never writes where it leads`, () =>
			Effect.gen(function* () {
				const text = JSON.stringify({ version: 1, protection: "file", tokens: { accessToken: "secret-new-access" } });
				const { disk, store, modeOf } = yield* makeMachine("linux", {
					"/elsewhere/file": MemoryFileSystem.file(text, { mode: 0o644 }),
					[FILE]: MemoryFileSystem.symlink(target),
				});
				const one = yield* store("layerFile");
				yield* one.write(RECORD);
				assert.isUndefined(disk.volume.readLink(FILE));
				yield* assertStored(one, RECORD);
				assert.strictEqual(disk.volume.text("/elsewhere/file"), text);
				assert.strictEqual(yield* modeOf("/elsewhere/file"), 0o644);
				assert.isFalse(disk.volume.has("/elsewhere/missing"));
			}),
		);
	}

	it.effect("that is no file, or cannot be used, is io", () =>
		Effect.gen(function* () {
			for (const entry of [MemoryFileSystem.directory(), MemoryFileSystem.special("FIFO")]) {
				let reads = 0;
				const count = () => {
					reads += 1;
				};
				const spies = { open: count, readFile: count, readFileString: count };
				const { store } = yield* makeMachine("linux", { [FILE]: entry }, { spies });
				const one = yield* store("layerFile");
				assert.strictEqual(yield* reasonOf(one.read), "io");
				assert.strictEqual(yield* reasonOf(one.write(RECORD)), "io");
				// A real pipe would never answer a read.
				assert.strictEqual(reads, 0);
			}
			const blocked = yield* makeMachine("linux", { "/home/person": "a file" });
			const one = yield* blocked.store("layerFile");
			assert.strictEqual(yield* reasonOf(one.write(RECORD)), "io");
			assert.strictEqual(yield* reasonOf(one.withLock(Effect.void)), "io");
			const linked = yield* makeMachine("linux", { [`${FILE}.lock`]: MemoryFileSystem.symlink("/elsewhere") });
			assert.strictEqual(yield* reasonOf((yield* linked.store("layerFile")).withLock(Effect.void)), "io");
		}),
	);

	it.effect("above 1 MiB is malformed, and is not read", () =>
		Effect.gen(function* () {
			const text = JSON.stringify({ version: 1, protection: "file", tokens: { accessToken: "secret-new-access" } });
			const limit = 1024 * 1024;
			let reads = 0;
			const count = () => {
				reads += 1;
			};
			const spies = { open: count, readFile: count, readFileString: count };
			const { disk, store } = yield* makeMachine("linux", { [FILE]: text.padEnd(limit) }, { spies });
			const one = yield* store("layerFile");
			yield* assertStored(one, OTHER);
			assert.isAbove(reads, 0);
			for (const linked of [false, true]) {
				disk.remove(FILE);
				disk.write(linked ? "/elsewhere" : FILE, text.padEnd(limit + 1));
				if (linked) disk.symlink("/elsewhere", FILE);
				reads = 0;
				assert.strictEqual(yield* reasonOf(one.read), "malformed");
				assert.strictEqual(yield* reasonOf(one.write(RECORD)), "malformed");
				assert.strictEqual(reads, 0);
			}
			yield* one.clear;
			assert.isTrue(Option.isNone(yield* one.read));
		}),
	);

	it.effect("is never written so large that it could not be read again", () =>
		Effect.gen(function* () {
			const { store } = yield* makeMachine("darwin");
			for (const layer of ["layerFile", "layerKeychain"] as const) {
				const one = yield* store(layer);
				yield* one.write(RECORD);
				const tokens = TokenSet.TokenSet.make({ accessToken: Redacted.make("secret-new-access".repeat(65_000)) });
				const exit = yield* Effect.exit(one.write({ tokens }));
				assert.isTrue(Exit.hasDies(exit));
				assert.isFalse(holdsSecret(everyText(exit)));
				yield* assertStored(one, RECORD);
				yield* one.clear;
			}
		}),
	);

	it.effect("is not made by a read, a clear or a question", () =>
		Effect.gen(function* () {
			const { disk, store } = yield* makeMachine();
			const one = yield* store("layer");
			yield* one.read;
			yield* one.protection;
			yield* one.clear;
			assert.isFalse(disk.volume.has(DIRECTORY));
		}),
	);

	it.effect("refuses a time that is no number, and shows no token", () =>
		Effect.gen(function* () {
			const { disk, store } = yield* makeMachine();
			for (const layer of ["layerFile", "layerKeychain"] as const) {
				const exit = yield* Effect.exit(
					(yield* store(layer)).write({ ...RECORD, pending: { id: "refresh-1", sentAt: Number.NaN, resent: false } }),
				);
				assert.isTrue(Exit.hasDies(exit));
				assertNoSecret(everyText(exit));
			}
			assert.deepStrictEqual(disk.volume.paths(), []);
		}),
	);
});

describe("a file that cannot be read", () => {
	const plain = JSON.stringify({ version: 1, protection: "file", tokens: { accessToken: "secret-old-access" } });
	const BAD = [
		["empty", "", "malformed"],
		["cut short", plain.slice(0, -5), "malformed"],
		["no object", "[1]", "malformed"],
		["without a version", '{"protection":"file","tokens":{"accessToken":"secret-old-access"}}', "malformed"],
		["of version 0", plain.replace('"version":1', '"version":0'), "malformed"],
		["without tokens", '{"version":1,"protection":"file"}', "malformed"],
		["of an unknown protection", plain.replace('"file"', '"other"'), "malformed"],
		["without its nonce", '{"version":1,"protection":"keychain","data":"AAAA"}', "malformed"],
		["without the id of its refresh", plain.replace(/}$/, ',"pending":{"sentAt":1,"resent":false}}'), "malformed"],
		["of version 2", plain.replace('"version":1', '"version":2'), "newer_version"],
		["of version 2 in another shape", '{"version":2}', "newer_version"],
	] as const;
	for (const [what, text, reason] of BAD) {
		it.effect(`${what} is ${reason}, stays as it is, and only clear removes it`, () =>
			Effect.gen(function* () {
				for (const layer of ["layerFile", "layerKeychain", "layer"] as const) {
					const { disk, keychain, store } = yield* makeMachine("darwin", { [FILE]: text });
					const one = yield* store(layer);
					for (const step of [one.read, one.write(RECORD), one.protection]) {
						const { exit, spans } = yield* recordSpans(Effect.flip(step));
						assert.strictEqual(Exit.isSuccess(exit) ? exit.value.reason : undefined, reason);
						for (const shown of [everyText(exit), ...spans.map(spanText)]) assertNoSecret(shown);
					}
					assert.strictEqual(disk.volume.text(FILE), text);
					assert.strictEqual(keychain.items.size, 0);
					yield* one.clear;
					assert.isFalse(disk.volume.has(FILE));
				}
			}),
		);
	}
});

for (const platform of ["darwin", "linux"]) {
	const encrypted = (layer: FileLayer = "layerKeychain") =>
		Effect.gen(function* () {
			const machine = yield* makeMachine(platform);
			const one = yield* machine.store(layer);
			yield* one.write(RECORD);
			const text = machine.disk.volume.text(FILE) ?? "";
			return { ...machine, one, text };
		});

	describe(`the encrypted file on ${platform}`, () => {
		it.effect("holds no token, and its key is in no argument", () =>
			Effect.gen(function* () {
				const { keychain, text, one, modeOf } = yield* encrypted();
				assert.isFalse(holdsSecret(text));
				const body = JSON.parse(text);
				assert.deepStrictEqual(Object.keys(body).sort(), ["data", "nonce", "protection", "version"]);
				assert.isFalse(holdsSecret(atob(body.data)));
				assert.strictEqual(body.protection, "keychain");
				assert.strictEqual(yield* modeOf(FILE), 0o600);
				const [[item, key] = ["", ""]] = [...keychain.items];
				assert.match(key, /^[0-9a-f]{64}$/);
				assert.isTrue(item.startsWith(`effected-oauth-${DIGEST}/`));
				yield* assertStored(one, RECORD);
				for (const { args } of keychain.spawns) assert.notInclude(args.join(" "), key);
				assert.notInclude(text, key);
				// Asked for, made, and read back before it was relied on; and then once for the read.
				assert.deepStrictEqual(keychain.steps(), ["find", "add", "find", "find"]);
			}),
		);

		it.effect("keeps its key and takes a new nonce with each write", () =>
			Effect.gen(function* () {
				const { disk, keychain, one, text } = yield* encrypted();
				const keys = [...keychain.items];
				const before = keychain.spawns.length;
				yield* one.write(RECORD);
				assert.notStrictEqual(JSON.parse(disk.volume.text(FILE) ?? "").nonce, JSON.parse(text).nonce);
				assert.deepStrictEqual([...keychain.items], keys);
				assert.lengthOf(keychain.spawns, before + 1);
				yield* assertStored(one, RECORD);
			}),
		);

		it.effect("with a changed byte is malformed, and is not replaced", () =>
			Effect.gen(function* () {
				const { disk, one, text } = yield* encrypted();
				const body = JSON.parse(text);
				const flip = (base64: string, at: number) => {
					const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
					bytes[at] = (bytes[at] ?? 0) ^ 1;
					return btoa(String.fromCharCode(...bytes));
				};
				for (const changed of [
					{ ...body, data: flip(body.data, 3) },
					{ ...body, data: flip(body.data, atob(body.data).length - 1) },
					{ ...body, nonce: flip(body.nonce, 0) },
					{ ...body, nonce: btoa("short") },
					{ ...body, data: "" },
					{ ...body, nonce: btoa("sixteen bytes!!!") },
				]) {
					const bad = JSON.stringify(changed);
					disk.write(FILE, bad);
					assert.strictEqual(yield* reasonOf(one.read), "malformed");
					assert.strictEqual(yield* reasonOf(one.write(OTHER)), "malformed");
					assert.strictEqual(disk.volume.text(FILE), bad);
				}
			}),
		);

		it.effect("under another sign-in's name is malformed, even with its own key there", () =>
			Effect.gen(function* () {
				const { disk, keychain, store, text } = yield* encrypted();
				const other = yield* store("layerKeychain", { resource: "https://api.example.com" });
				yield* other.write(OTHER);
				const [name = ""] = disk.volume.paths().filter((path) => path !== FILE);
				const [first, second] = [...keychain.items];
				keychain.items.set(second?.[0] ?? "", first?.[1] ?? "");
				disk.write(name, text);
				assert.strictEqual(yield* reasonOf(other.read), "malformed");
			}),
		);

		for (const fault of ["locked", "no_session", "not_installed", "hangs", "killed", "gone"] as const) {
			it.effect(`is locked and stays where the key is ${fault}, and no new key is made`, () =>
				Effect.gen(function* () {
					const { disk, keychain, store, text } = yield* encrypted();
					if (fault === "gone") keychain.items.clear();
					else keychain.state.fault = fault;
					const items = [...keychain.items];
					for (const layer of ["layer", "layerKeychain"] as const) {
						const one = yield* store(layer);
						for (const step of [one.read, one.write(OTHER)]) {
							const { exit, spans } = yield* recordSpans(whileTimePasses(Effect.flip(step)));
							assert.strictEqual(Exit.isSuccess(exit) ? exit.value.reason : undefined, "locked");
							for (const shown of [everyText(exit), ...spans.map(spanText)]) {
								assertNoSecret(shown);
								assert.notInclude(shown, NOISE);
							}
						}
						// It is still the keychain that protects it.
						assert.strictEqual(yield* one.protection, "keychain");
					}
					assert.strictEqual(disk.volume.text(FILE), text);
					assert.deepStrictEqual([...keychain.items], items);
					assert.deepStrictEqual(keychain.steps(), ["find", "add", "find", "find", "find", "find", "find"]);
				}),
			);
		}

		it.effect("is looked at again where a sign-out or a new sign-in came between the file and its key", () =>
			Effect.gen(function* () {
				const { disk, keychain, one, text } = yield* encrypted();
				const keys = [...keychain.items];
				yield* one.clear;
				yield* one.write(OTHER);
				const newText = disk.volume.text(FILE) ?? "";
				const newKeys = [...keychain.items];
				const plain = JSON.stringify({ version: 1, protection: "file", tokens: { accessToken: "secret-new-access" } });
				const put = (body: string, held: typeof keys) => {
					if (disk.volume.has(FILE)) disk.remove(FILE);
					if (body !== "") disk.write(FILE, body);
					keychain.items.clear();
					for (const [item, key] of held) keychain.items.set(item, key);
				};
				/** Reads the first sign-in's file, which `change` replaces while the keychain is asked for its key. */
				const readWhile = (change: () => void) =>
					Effect.suspend(() => {
						put(text, keys);
						keychain.state.during = () => {
							keychain.state.during = () => {};
							change();
						};
						return one.read;
					});
				assert.isTrue(Option.isNone(yield* readWhile(() => put("", []))));
				for (const [body, held] of [
					[newText, newKeys],
					[plain, []],
				] as const) {
					const read = yield* readWhile(() => put(body, [...held]));
					assert.deepStrictEqual(Option.getOrUndefined(Option.map(read, plainOf)), plainOf(OTHER));
				}
			}),
		);

		it.effect("that changes at every look is busy, after three", () =>
			Effect.gen(function* () {
				const { disk, keychain, one, text } = yield* encrypted();
				keychain.items.clear();
				const before = keychain.spawns.length;
				let changes = 0;
				keychain.state.during = () => {
					changes += 1;
					disk.write(FILE, text.padEnd(text.length + changes));
				};
				assert.strictEqual(yield* reasonOf(one.read), "busy");
				assert.lengthOf(keychain.spawns, before + 3);
			}),
		);

		it.effect("is io, and not locked, where the directory's real path cannot be read", () =>
			Effect.gen(function* () {
				let broken = false;
				const faults = {
					realPath: (path: string) => (broken && path === DIRECTORY ? denied("realPath") : undefined),
				};
				const { disk, keychain, store } = yield* makeMachine(platform, {}, { faults });
				const [strict, either] = [yield* store("layerKeychain"), yield* store("layer")];
				broken = true;
				for (const one of [strict, either]) {
					assert.strictEqual(yield* reasonOf(one.write(RECORD)), "io");
					assert.isFalse(disk.volume.has(FILE));
				}
				assert.lengthOf(keychain.spawns, 0);
				assert.strictEqual(yield* either.protection, "keychain");
				broken = false;
				yield* strict.write(RECORD);
				broken = true;
				assert.strictEqual(yield* reasonOf(strict.read), "io");
				assert.strictEqual(yield* reasonOf(strict.write(OTHER)), "io");
				yield* strict.clear;
				assert.isFalse(disk.volume.has(FILE));
			}),
		);

		it.effect("is bound to its version, its form and its name", () =>
			Effect.gen(function* () {
				const { keychain, text } = yield* encrypted();
				const { nonce, data } = JSON.parse(text);
				const bytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
				const [hex = ""] = [...keychain.items.values()];
				const opened = yield* Effect.gen(function* () {
					const aead = yield* Aead.Aead;
					const raw = Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
					const key = yield* Aead.key(Aead.aes256Gcm, raw);
					const aad = new TextEncoder().encode(JSON.stringify([1, "keychain", `${DIGEST}.json`]));
					return yield* aead.decrypt(key, bytes(data), { nonce: bytes(nonce), aad });
				}).pipe(Effect.provide(Crypto));
				assert.isTrue(holdsSecret(new TextDecoder().decode(opened)));
			}),
		);

		it.effect("is locked for layerFile, which runs no keychain program", () =>
			Effect.gen(function* () {
				const { disk, keychain, store, text } = yield* encrypted();
				const before = keychain.spawns.length;
				const one = yield* store("layerFile");
				assert.strictEqual(yield* reasonOf(one.read), "locked");
				assert.strictEqual(yield* reasonOf(one.write(OTHER)), "locked");
				assert.strictEqual(yield* one.protection, "keychain");
				assert.strictEqual(disk.volume.text(FILE), text);
				yield* one.clear;
				assert.isFalse(disk.volume.has(FILE));
				assert.lengthOf(keychain.spawns, before);
			}),
		);

		it.effect("is cleared before its key, and the key only once the file is gone", () =>
			Effect.gen(function* () {
				const { disk, keychain, one } = yield* encrypted();
				yield* one.clear;
				assert.isFalse(disk.volume.has(FILE));
				assert.strictEqual(keychain.items.size, 0);

				const stuck = yield* makeMachine(
					platform,
					{},
					{
						faults: { remove: (path) => (path === FILE ? denied("remove") : undefined) },
					},
				);
				const other = yield* stuck.store("layer");
				yield* other.write(RECORD);
				assert.strictEqual(yield* reasonOf(other.clear), "io");
				assert.strictEqual(stuck.keychain.items.size, 1);
				yield* assertStored(other, RECORD);
			}),
		);

		it.effect("is cleared where the key cannot be removed, and a key without a file is used again", () =>
			Effect.gen(function* () {
				const { disk, keychain, one } = yield* encrypted();
				const keys = [...keychain.items];
				keychain.state.fault = "no_session";
				yield* one.clear;
				assert.isFalse(disk.volume.has(FILE));
				keychain.state.fault = "none";
				yield* one.write(OTHER);
				assert.deepStrictEqual([...keychain.items], keys);
				yield* assertStored(one, OTHER);
			}),
		);

		it.effect("in one directory does not depend on that in another", () =>
			Effect.gen(function* () {
				const { disk, keychain, one, store } = yield* encrypted();
				const work = yield* store("layerKeychain", { directory: "/home/person/work" });
				yield* work.write(OTHER);
				assert.strictEqual(new Set(keychain.items.values()).size, 2);
				yield* one.clear;
				yield* assertStored(work, OTHER);
				// The same directory by another path is the same sign-in.
				disk.symlink("/home/person/work", "/home/person/link");
				yield* assertStored(yield* store("layerKeychain", { directory: "/home/person/link" }), OTHER);
			}),
		);
	});

	describe(`a new file on ${platform}`, () => {
		const REFUSALS = {
			"has no session": { fault: "no_session" },
			"is not installed": { fault: "not_installed" },
			hangs: { fault: "hangs" },
			"refuses a new key": { refusesNew: true },
			"gives back another key": { keepsWrong: true },
		} as const;
		for (const [what, state] of Object.entries(REFUSALS)) {
			it.effect(`where the keychain ${what} is plain for layer, and none for layerKeychain`, () =>
				Effect.gen(function* () {
					const { disk, keychain, store } = yield* makeMachine(platform);
					Object.assign(keychain.state, state);
					const strict = yield* store("layerKeychain");
					assert.strictEqual(yield* reasonOf(whileTimePasses(strict.write(RECORD))), "keychain_unavailable");
					assert.deepStrictEqual(disk.volume.paths(), []);
					// A keychain that does not answer a look is not asked for more.
					assert.deepStrictEqual(keychain.steps(), "fault" in state ? ["find"] : keychain.steps().slice(0, 3));
					const one = yield* store("layer");
					keychain.items.clear();
					yield* whileTimePasses(one.write(RECORD));
					assert.strictEqual(JSON.parse(disk.volume.text(FILE) ?? "").protection, "file");
					assert.strictEqual(yield* one.protection, "file");
					yield* assertStored(one, RECORD);
				}),
			);
		}

		it.effect("where a plain one is there stays plain for layer, which does not ask the keychain", () =>
			Effect.gen(function* () {
				const { disk, keychain, store } = yield* makeMachine(platform);
				yield* (yield* store("layerFile")).write(RECORD);
				const one = yield* store("layer");
				yield* assertStored(one, RECORD);
				yield* one.write(OTHER);
				assert.strictEqual(JSON.parse(disk.volume.text(FILE) ?? "").protection, "file");
				assert.lengthOf(keychain.spawns, 0);
			}),
		);

		it.effect("where a plain one is there is encrypted by layerKeychain's next write, or stays", () =>
			Effect.gen(function* () {
				const { disk, keychain, store } = yield* makeMachine(platform);
				yield* (yield* store("layerFile")).write(RECORD);
				const plain = disk.volume.text(FILE);
				const one = yield* store("layerKeychain");
				keychain.state.fault = "no_session";
				yield* assertStored(one, RECORD);
				assert.strictEqual(yield* one.protection, "file");
				assert.strictEqual(yield* reasonOf(one.write(OTHER)), "keychain_unavailable");
				assert.strictEqual(disk.volume.text(FILE), plain);
				keychain.state.fault = "none";
				yield* one.write(OTHER);
				assert.isFalse(holdsSecret(disk.volume.text(FILE) ?? ""));
				yield* assertStored(one, OTHER);
			}),
		);

		it.effect("would be protected as protection says, which stores nothing", () =>
			Effect.gen(function* () {
				const { disk, keychain, store } = yield* makeMachine(platform);
				const [either, strict, file] = [
					yield* store("layer"),
					yield* store("layerKeychain"),
					yield* store("layerFile"),
				];
				assert.strictEqual(yield* either.protection, "keychain");
				assert.strictEqual(yield* strict.protection, "keychain");
				assert.strictEqual(yield* file.protection, "file");
				keychain.state.fault = "no_session";
				assert.strictEqual(yield* either.protection, "file");
				assert.strictEqual(yield* reasonOf(strict.protection), "keychain_unavailable");
				assert.isTrue(keychain.steps().every((step) => step === "find"));
				assert.deepStrictEqual(disk.volume.paths(), []);
			}),
		);
	});
}

describe("a platform with no keychain", () => {
	it.effect("keeps a plain file, and refuses layerKeychain a new one", () =>
		Effect.gen(function* () {
			const { disk, keychain, store } = yield* makeMachine("win32");
			const strict = yield* store("layerKeychain");
			assert.strictEqual(yield* reasonOf(strict.write(RECORD)), "keychain_unavailable");
			assert.strictEqual(yield* reasonOf(strict.protection), "keychain_unavailable");
			const one = yield* store("layer");
			assert.strictEqual(yield* one.protection, "file");
			yield* one.write(RECORD);
			assert.strictEqual(JSON.parse(disk.volume.text(FILE) ?? "").protection, "file");
			yield* one.clear;
			assert.lengthOf(keychain.spawns, 0);
		}),
	);
});

describe("a cipher that cannot run", () => {
	it.effect("is a defect, and does not make the file malformed", () =>
		Effect.gen(function* () {
			const reason = new CryptoError.InvalidArgument({ description: "no cipher" });
			const broken = Aead.Aead.of({
				generateKey: () => Effect.die("unused"),
				encrypt: () => Effect.die("unused"),
				decrypt: () => Effect.fail(new CryptoError.CryptoError({ module: "Aead", method: "decrypt", reason })),
			});
			const sealed = {
				version: 1,
				protection: "keychain",
				nonce: new Uint8Array(12),
				data: new Uint8Array(32),
			} as const;
			const exit = yield* open(sealed, Redacted.make("0".repeat(64)), "name").pipe(
				Effect.provideService(Aead.Aead, broken),
				Effect.exit,
			);
			assert.isTrue(Exit.hasDies(exit));
		}),
	);
});

describe("the lock", () => {
	/** A lock as `AtomicFile.withLock` records one, taken at the epoch. */
	const lockOf = (pid: number) => JSON.stringify({ pid, host: hostname(), at: 0, token: "theirs" });

	it.effect("of a process that is gone is taken over at once", () =>
		Effect.gen(function* () {
			const { pid } = spawnSync(process.execPath, ["-e", ""]);
			const { disk, store } = yield* makeMachine("linux", { [`${FILE}.lock`]: lockOf(pid) });
			assert.strictEqual(yield* (yield* store("layerFile")).withLock(Effect.succeed("mine")), "mine");
			assert.isFalse(disk.volume.has(`${FILE}.lock`));
		}),
	);

	it.effect(
		"of a process that runs keeps it for most of a day, whatever the clock says",
		() =>
			Effect.gen(function* () {
				for (const [then, now] of [
					[0, 23 * HOUR],
					[23 * HOUR, 0],
				] as const) {
					yield* TestClock.setTime(now);
					const lock = JSON.stringify({ pid: process.pid, host: hostname(), at: then, token: "theirs" });
					const { disk, store } = yield* makeMachine("linux", { [`${FILE}.lock`]: lock });
					const waiting = yield* Effect.forkChild((yield* store("layerFile")).withLock(Effect.void), {
						startImmediately: true,
					});
					yield* TestClock.adjust("91 seconds");
					assert.strictEqual(yield* reasonOf(Fiber.join(waiting)), "busy");
					assert.strictEqual(disk.volume.text(`${FILE}.lock`), lock);
				}
			}),
		LONG_WAIT,
	);

	it.effect("is lost after a day, since its process id may be another program's by then", () =>
		Effect.gen(function* () {
			for (const [then, now] of [
				[0, 25 * HOUR],
				[25 * HOUR, 0],
			] as const) {
				yield* TestClock.setTime(now);
				const lock = JSON.stringify({ pid: process.pid, host: hostname(), at: then, token: "theirs" });
				const { store } = yield* makeMachine("linux", { [`${FILE}.lock`]: lock });
				const taking = yield* Effect.forkChild((yield* store("layerFile")).withLock(Effect.succeed("mine")), {
					startImmediately: true,
				});
				yield* TestClock.adjust("91 seconds");
				assert.strictEqual(yield* Fiber.join(taking), "mine");
			}
		}),
	);

	it.effect("is one for every store on the same file, and its file is private", () =>
		Effect.gen(function* () {
			const { store, modeOf } = yield* makeMachine();
			const [one, two] = [yield* store("layerFile"), yield* store("layer")];
			const entered = yield* Deferred.make<void>();
			const leave = yield* Deferred.make<void>();
			const holding = yield* Effect.forkChild(
				one.withLock(Effect.andThen(Deferred.succeed(entered, undefined), Deferred.await(leave))),
			);
			yield* Deferred.await(entered);
			assert.strictEqual(yield* modeOf(`${FILE}.lock`), 0o600);
			assert.strictEqual(yield* modeOf(DIRECTORY), 0o700);
			const waiting = yield* Effect.forkChild(two.withLock(Effect.succeed("second")), { startImmediately: true });
			yield* TestClock.adjust("1 second");
			assert.isUndefined(waiting.pollUnsafe());
			yield* Deferred.succeed(leave, undefined);
			yield* Fiber.join(holding);
			yield* TestClock.adjust("1 second");
			assert.strictEqual(yield* Fiber.join(waiting), "second");
		}),
	);
});

describe("layerMemory", () => {
	it.effect("says so, and each build starts empty", () =>
		Effect.gen(function* () {
			const build = Effect.map(Layer.build(Layer.fresh(TokenStore.layerMemory)), Context.get(TokenStore.TokenStore));
			const [one, two] = [yield* build, yield* build];
			yield* one.write(RECORD);
			assert.strictEqual(yield* one.protection, "memory");
			assert.isTrue(Option.isNone(yield* two.read));
		}),
	);
});

describe("makeTest", () => {
	const unstubbed: ReadonlyArray<
		readonly [string, (store: TokenStore.Shape) => Effect.Effect<unknown, TokenStore.TokenStoreError>, string]
	> = [
		["read", ({ read }) => read, "TokenStore.makeTest: read was read but not stubbed — pass a `read` override."],
		["clear", ({ clear }) => clear, "TokenStore.makeTest: clear was read but not stubbed — pass a `clear` override."],
		[
			"protection",
			({ protection }) => protection,
			"TokenStore.makeTest: protection was read but not stubbed — pass a `protection` override.",
		],
		[
			"write",
			({ write }) => write(RECORD),
			"TokenStore.makeTest: write() was called but not stubbed — pass a `write` override.",
		],
	];
	for (const [member, run, message] of unstubbed) {
		it.effect(`${member} dies when it is run, and not before`, () =>
			Effect.gen(function* () {
				const step = run(TokenStore.makeTest());
				const exit = yield* Effect.exit(step);
				if (Exit.isSuccess(exit)) return assert.fail(`${member} succeeded`);
				const defects = exit.cause.reasons.map((reason) => (reason._tag === "Die" ? reason.defect : reason._tag));
				assert.deepStrictEqual(
					defects.map((defect) => (defect instanceof Error ? defect.message : defect)),
					[message],
				);
			}),
		);
	}

	it.effect("withLock runs its effect, and ends as that does", () =>
		Effect.gen(function* () {
			const { withLock } = TokenStore.makeTest();
			assert.strictEqual(yield* withLock(Effect.succeed("answer")), "answer");
			assert.strictEqual(yield* Effect.flip(withLock(Effect.fail("failure"))), "failure");
		}),
	);

	it.effect("takes each override as it is, and opens no span", () =>
		Effect.gen(function* () {
			const overrides: TokenStore.Shape = {
				read: Effect.succeedNone,
				write: () => Effect.void,
				clear: Effect.void,
				withLock: (effect) => effect,
				protection: Effect.succeed("keychain"),
			};
			const store = TokenStore.makeTest(overrides);
			assert.deepStrictEqual(store, overrides);
			const { spans } = yield* recordSpans(store.withLock(Effect.andThen(store.read, store.write(RECORD))));
			assert.lengthOf(spans, 0);
		}),
	);
});

describe("layerTest, beneath a real session", () => {
	/** A session of the world's client over the double. */
	const sessionOver = (overrides: Partial<TokenStore.Shape>, { client }: Pick<Session.Options<never>, "client">) =>
		Effect.provide(Session.make({ client }), TokenStore.layerTest(overrides));

	it.effect("a sign-in whose key cannot be read is locked", () =>
		Effect.gen(function* () {
			const world = yield* makeWorld();
			const locked = TokenStore.TokenStoreError.make({ reason: "locked", message: "the keychain is locked" });
			const session = yield* sessionOver({ read: Effect.fail(locked) }, world);
			assert.strictEqual(yield* Effect.flip(session.accessToken), locked);
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	it.effect("an ended sign-in over a disk that takes no write fails as io, and sends nothing", () =>
		Effect.gen(function* () {
			const world = yield* makeWorld();
			const tokens = yield* world.grant;
			yield* anHourLater;
			const io = TokenStore.TokenStoreError.make({ reason: "io", message: "the disk is full" });
			const session = yield* sessionOver({ read: Effect.succeedSome({ tokens }), write: () => Effect.fail(io) }, world);
			assert.strictEqual(yield* outcome(session.accessToken), "TokenStoreError io");
			assert.deepStrictEqual(yield* world.sent, []);
		}),
	);

	it.effect("a double made from a store of another sign-in goes with any client", () =>
		Effect.gen(function* () {
			const world = yield* makeWorld();
			const { store } = yield* makeMachine();
			const other = yield* store("layerFile", { clientId: "another-client" });
			const session = yield* sessionOver(other, world);
			assert.strictEqual(yield* outcome(session.accessToken), "SignInRequiredError none");
		}),
	);
});

// `Path` is provided by the machine's disk as well; named here so that the relative case is about the store alone.
it.effect("a relative directory is resolved when the layer is built", () =>
	Effect.gen(function* () {
		const { disk, store } = yield* makeMachine();
		yield* (yield* store("layerFile", { directory: "relative" })).write(RECORD);
		const path = yield* Effect.provide(Path.Path, Path.layer);
		assert.deepStrictEqual(disk.volume.paths(), [path.resolve("relative", `${DIGEST}.json`)]);
	}),
);
