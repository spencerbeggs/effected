// AtomicFile.withLock's `refreshEvery`, under TestClock: the lock is dated again while the effect runs, never when it is
// no longer this call's, and the refresh has ended before the lock is released.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Exit, Fiber, FileSystem, Option, PlatformError } from "effect";
import { TestClock } from "effect/testing";
import type { AtomicFileWithLockOptions } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const LOCK = "/work/a.lock";
const WORK: MemoryFileSystemSeed = { "/work": MemoryFileSystem.directory() };
const MINUTE = 60_000;
const refreshing: AtomicFileWithLockOptions = { staleAfter: "15 minutes", refreshEvery: "5 minutes" };

const seeded = (faults?: MemoryFileSystemFaultsFactory) =>
	MemoryFileSystem.layerWithPath(WORK, faults === undefined ? {} : { faults });

/** Let forked fibers run until they block. */
const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 200 }));

/** A holder that keeps the lock until `done`, forked and already inside. */
const holding = Effect.fnUntraced(function* (options: AtomicFileWithLockOptions) {
	const inside = yield* Deferred.make<void>();
	const done = yield* Deferred.make<void, string>();
	const fiber = yield* AtomicFile.withLock(
		LOCK,
		Effect.andThen(Deferred.succeed(inside, undefined), Deferred.await(done)),
		options,
	).pipe(Effect.forkChild);
	yield* Deferred.await(inside);
	return { fiber, done };
});

const recorded = Effect.map(MemoryFileSystem.Volume, (volume) => ({
	at: (JSON.parse(volume.text(LOCK) ?? "{}") as { at?: number }).at,
	length: (volume.text(LOCK) ?? "").length,
}));

describe("AtomicFile.withLock refreshEvery", () => {
	for (const [what, options, taken] of [
		["without it a holder older than staleAfter loses the lock", { staleAfter: "15 minutes" }, true],
		["with it the holder keeps the lock", refreshing, false],
	] as const) {
		it.effect(what, () =>
			Effect.gen(function* () {
				const { fiber, done } = yield* holding(options);
				for (let elapsed = 0; elapsed < 60; elapsed += 5) {
					yield* TestClock.adjust("5 minutes");
					yield* settle;
				}
				const second = yield* Effect.exit(AtomicFile.withLock(LOCK, Effect.void, { staleAfter: "15 minutes" }));
				assert.strictEqual(Exit.isSuccess(second), taken);
				if (!taken) {
					const error = Option.getOrThrow(Exit.findErrorOption(second));
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag === "AtomicFileLockBusyError")
						assert.deepStrictEqual(error.holder, { pid: 0, at: 60 * MINUTE });
				}
				yield* Deferred.succeed(done, undefined);
				yield* Fiber.join(fiber);
				assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/work"), []);
			}).pipe(Effect.provide(seeded())),
		);
	}

	it.effect("a holder that dies stops refreshing, so its lock goes stale from the last refresh", () =>
		Effect.gen(function* () {
			const volume = yield* MemoryFileSystem.Volume;
			const { fiber } = yield* holding(refreshing);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			const last = volume.text(LOCK) ?? "";
			yield* Fiber.interrupt(fiber);
			// The lock as a killed process leaves it.
			yield* (yield* FileSystem.FileSystem).writeFileString(LOCK, last);
			yield* TestClock.adjust("15 minutes");
			assert.strictEqual(volume.text(LOCK), last);
			const busy = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { staleAfter: "15 minutes" }));
			assert.strictEqual(busy._tag, "AtomicFileLockBusyError");
			yield* TestClock.adjust("1 millis");
			assert.strictEqual(
				yield* AtomicFile.withLock(LOCK, Effect.succeed("taken"), { staleAfter: "15 minutes" }),
				"taken",
			);
		}).pipe(Effect.provide(seeded())),
	);

	it.effect("a clock set back leaves a shorter record that still parses", () => {
		const faults: MemoryFileSystemFaultsFactory = (base) => ({
			open: (path, options) =>
				path === LOCK && options?.flag === "r+"
					? Effect.andThen(TestClock.setTime(5), base.open(path, options))
					: undefined,
		});
		return Effect.gen(function* () {
			yield* TestClock.setTime(1_000_000);
			const { fiber } = yield* holding(refreshing);
			const before = yield* recorded;
			assert.strictEqual(before.at, 1_000_000);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			// Spaces keep the length, so the old record's last bytes are never left after the new one.
			assert.deepStrictEqual(yield* recorded, { at: 5, length: before.length });
			yield* Fiber.interrupt(fiber);
			assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/work"), []);
		}).pipe(Effect.provide(seeded(faults)));
	});

	it.effect("a lock that is another holder's by now is not written, and is left on release", () =>
		Effect.gen(function* () {
			const volume = yield* MemoryFileSystem.Volume;
			const { fiber, done } = yield* holding(refreshing);
			const theirs = JSON.stringify({ pid: 200, at: 1, token: "theirs" });
			yield* (yield* FileSystem.FileSystem).writeFileString(LOCK, theirs);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			assert.strictEqual(volume.text(LOCK), theirs);
			yield* Deferred.succeed(done, undefined);
			yield* Fiber.join(fiber);
			assert.strictEqual(volume.text(LOCK), theirs);
		}).pipe(Effect.provide(seeded())),
	);

	it.effect("a lock taken over after the refresh opened it: the new holder's file is untouched", () => {
		const theirs = JSON.stringify({ pid: 200, at: 1, token: "theirs" });
		// Between the refresh's `open` and its read, a taker renames the lock away and creates its own.
		let swapped = 0;
		const faults: MemoryFileSystemFaultsFactory = (base) => ({
			open: (path, options) =>
				path === LOCK && options?.flag === "r+"
					? Effect.tap(base.open(path, options), () =>
							Effect.gen(function* () {
								swapped += 1;
								yield* base.rename(LOCK, "/work/claimed");
								yield* base.writeFileString(LOCK, theirs);
							}),
						)
					: undefined,
		});
		return Effect.gen(function* () {
			const volume = yield* MemoryFileSystem.Volume;
			const { fiber, done } = yield* holding(refreshing);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			assert.strictEqual(swapped, 1);
			assert.strictEqual(volume.text(LOCK), theirs);
			// The refresh did run: it wrote to the file it opened.
			assert.strictEqual((JSON.parse(volume.text("/work/claimed") ?? "{}") as { at?: number }).at, 5 * MINUTE);
			yield* Deferred.succeed(done, undefined);
			yield* Fiber.join(fiber);
		}).pipe(Effect.provide(seeded(faults)));
	});

	it.effect("a refresh that fails is ignored, and the next one is made", () => {
		let attempts = 0;
		const faults: MemoryFileSystemFaultsFactory = () => ({
			open: (path, options) => {
				if (path !== LOCK || options?.flag !== "r+") return undefined;
				attempts += 1;
				return attempts === 1
					? Effect.fail(
							PlatformError.systemError({
								_tag: "PermissionDenied",
								module: "FileSystem",
								method: "open",
								pathOrDescriptor: path,
							}),
						)
					: undefined;
			},
		});
		return Effect.gen(function* () {
			const { fiber, done } = yield* holding(refreshing);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			assert.strictEqual((yield* recorded).at, 0);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			assert.strictEqual((yield* recorded).at, 10 * MINUTE);
			yield* Deferred.succeed(done, undefined);
			yield* Fiber.join(fiber);
		}).pipe(Effect.provide(seeded(faults)));
	});

	for (const end of ["succeeds", "fails", "is interrupted"] as const) {
		it.effect(`no refresh is made once the effect ${end}`, () => {
			let refreshes = 0;
			const faults: MemoryFileSystemFaultsFactory = () => ({
				open: (path, options) => {
					if (path === LOCK && options?.flag === "r+") refreshes += 1;
					return undefined;
				},
			});
			return Effect.gen(function* () {
				const { fiber, done } = yield* holding(refreshing);
				yield* TestClock.adjust("5 minutes");
				yield* settle;
				assert.strictEqual(refreshes, 1);
				if (end === "is interrupted") yield* Fiber.interrupt(fiber);
				else yield* end === "succeeds" ? Deferred.succeed(done, undefined) : Deferred.fail(done, "boom");
				yield* Fiber.await(fiber);
				yield* TestClock.adjust("1 hour");
				yield* settle;
				assert.strictEqual(refreshes, 1);
				assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/work"), []);
			}).pipe(Effect.provide(seeded(faults)));
		});
	}

	it.effect("a refresh that has started ends before the lock is released", () =>
		Effect.gen(function* () {
			const started = yield* Deferred.make<void>();
			const proceed = yield* Deferred.make<void>();
			const calls: Array<string> = [];
			const faults: MemoryFileSystemFaultsFactory = (base) => ({
				open: (path, options) =>
					path === LOCK && options?.flag === "r+"
						? Effect.map(base.open(path, options), (file) =>
								MemoryFileSystem.wrapFile(file, {
									writeAll: (bytes) =>
										Deferred.succeed(started, undefined).pipe(
											Effect.andThen(Deferred.await(proceed)),
											Effect.andThen(file.writeAll(bytes)),
											Effect.andThen(Effect.sync(() => void calls.push("refreshed"))),
										),
								}),
							)
						: undefined,
				remove: (path) => {
					if (path === LOCK) calls.push("released");
					return undefined;
				},
			});
			yield* Effect.gen(function* () {
				const { fiber, done } = yield* holding(refreshing);
				yield* TestClock.adjust("5 minutes");
				yield* Deferred.await(started);
				yield* Deferred.succeed(done, undefined);
				yield* settle;
				assert.deepStrictEqual(calls, []);
				yield* Deferred.succeed(proceed, undefined);
				yield* Fiber.join(fiber);
				assert.deepStrictEqual(calls, ["refreshed", "released"]);
				assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/work"), []);
			}).pipe(Effect.provide(seeded(faults)));
		}),
	);

	for (const [what, options] of [
		["zero", { refreshEvery: 0 }],
		["as long as staleAfter", { refreshEvery: "15 minutes" }],
		["longer than a given staleAfter", { refreshEvery: "2 minutes", staleAfter: "1 minute" }],
	] as const) {
		it.effect(`an interval that is ${what} is a defect, and no lock is taken`, () =>
			Effect.gen(function* () {
				let ran = false;
				const exit = yield* Effect.exit(
					AtomicFile.withLock(
						LOCK,
						Effect.sync(() => {
							ran = true;
						}),
						options,
					),
				);
				assert.isTrue(Exit.hasDies(exit));
				assert.isFalse(ran);
			}).pipe(Effect.provide(seeded())),
		);
	}
});
