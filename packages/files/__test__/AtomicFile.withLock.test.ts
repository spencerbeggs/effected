// AtomicFile.withLock over a real in-memory volume, under TestClock: a lock file held for an effect's duration and
// released on every exit, with a stale lock (too old, dated in the future, or its holder gone) taken over by exactly
// one taker.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Cause, Deferred, Effect, Exit, Fiber, FileSystem, PlatformError, Result } from "effect";
import { TestClock } from "effect/testing";
import type { AtomicFileLockOwner } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const LOCK = "/work/settle.lock";
const GUARD = `${LOCK}.takeover`;
const WORK: MemoryFileSystemSeed = { "/work": MemoryFileSystem.directory() };
const MINUTE = 60 * 1000;

const seeded = (seed: MemoryFileSystemSeed, faults?: MemoryFileSystemFaultsFactory) =>
	MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults });

/** The owner double: process 100 on host "here", with processes 100 and 200 running and every other one gone. */
const owner = (pid = 100): AtomicFileLockOwner => ({
	pid,
	host: "here",
	isAlive: (asked) => asked === 100 || asked === 200,
});

/** A lock file as this package writes it. */
const held = (record: { pid: number; at: number; host?: string; token?: string }) =>
	JSON.stringify({ token: "theirs", ...record });

/** What is left in /work besides the directory itself. */
const left = Effect.gen(function* () {
	const volume = yield* MemoryFileSystem.Volume;
	return volume.readDirectory("/work");
});

/** Let forked fibers run until they block. */
const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 200 }));

describe("AtomicFile.withLock", () => {
	it.effect("holds the lock while the effect runs, returns its result, and removes the lock after", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* TestClock.setTime(5000);
			const result = yield* AtomicFile.withLock(
				LOCK,
				Effect.map(fs.readFileString(LOCK), (text) => JSON.parse(text) as Record<string, unknown>),
				{ owner: owner() },
			);
			assert.strictEqual(result.pid, 100);
			assert.strictEqual(result.host, "here");
			assert.strictEqual(result.at, 5000);
			assert.isString(result.token);
			assert.deepStrictEqual(yield* left, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("without an owner the lock records process 0 and no host", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const record = yield* AtomicFile.withLock(
				LOCK,
				Effect.map(fs.readFileString(LOCK), (text) => JSON.parse(text) as Record<string, unknown>),
			);
			assert.strictEqual(record.pid, 0);
			assert.isFalse("host" in record);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("releases the lock when the effect fails, and passes its error through", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.fail("boom" as const), { owner: owner() }));
			assert.strictEqual(error, "boom");
			assert.deepStrictEqual(yield* left, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("releases the lock when the effect dies", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(AtomicFile.withLock(LOCK, Effect.die("defect"), { owner: owner() }));
			assert.strictEqual(exit._tag, "Failure");
			assert.deepStrictEqual(yield* left, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("releases the lock when the effect is interrupted", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const inside = yield* Deferred.make<void>();
			const fiber = yield* AtomicFile.withLock(
				LOCK,
				Effect.andThen(Deferred.succeed(inside, undefined), Effect.never),
				{
					owner: owner(),
				},
			).pipe(Effect.forkChild);
			yield* Deferred.await(inside);
			assert.isTrue(yield* fs.exists(LOCK));
			yield* Fiber.interrupt(fiber);
			assert.deepStrictEqual(yield* left, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	describe("contention", () => {
		it.effect("a lock a running process holds fails AtomicFileLockBusyError naming it, and is left alone", () => {
			const theirs = held({ pid: 200, host: "here", at: 0 });
			return Effect.gen(function* () {
				let ran = false;
				const error = yield* Effect.flip(
					AtomicFile.withLock(
						LOCK,
						Effect.sync(() => {
							ran = true;
						}),
						{ owner: owner() },
					),
				);
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				if (error._tag !== "AtomicFileLockBusyError") return;
				assert.strictEqual(error.lock, LOCK);
				assert.deepStrictEqual(error.holder, { pid: 200, host: "here", at: 0 });
				assert.isFalse(ran);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(LOCK), theirs);
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(Effect.provide(seeded({ [LOCK]: theirs })));
		});

		it.effect("a second caller fails busy while the first holds the lock, and takes it once released", () =>
			Effect.gen(function* () {
				const inside = yield* Deferred.make<void>();
				const done = yield* Deferred.make<void>();
				const first = yield* AtomicFile.withLock(
					LOCK,
					Effect.andThen(Deferred.succeed(inside, undefined), Deferred.await(done)),
					{ owner: owner(100) },
				).pipe(Effect.forkChild);
				yield* Deferred.await(inside);
				const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { owner: owner(200) }));
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				if (error._tag === "AtomicFileLockBusyError") assert.strictEqual(error.holder?.pid, 100);
				yield* Deferred.succeed(done, undefined);
				yield* Fiber.join(first);
				assert.strictEqual(yield* AtomicFile.withLock(LOCK, Effect.succeed("second"), { owner: owner(200) }), "second");
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded(WORK))),
		);

		it.effect("with a timeout a caller waits for the holder to release, and the two never overlap", () =>
			Effect.gen(function* () {
				let active = 0;
				let overlap = false;
				const order: Array<string> = [];
				const inside = yield* Deferred.make<void>();
				const done = yield* Deferred.make<void>();
				const work = (name: string, body: Effect.Effect<void>) =>
					Effect.gen(function* () {
						active += 1;
						if (active > 1) overlap = true;
						order.push(name);
						yield* body;
						active -= 1;
					});
				const first = yield* AtomicFile.withLock(
					LOCK,
					work("first", Effect.andThen(Deferred.succeed(inside, undefined), Deferred.await(done))),
					{ owner: owner(100) },
				).pipe(Effect.forkChild);
				yield* Deferred.await(inside);
				const second = yield* AtomicFile.withLock(LOCK, work("second", Effect.void), {
					owner: owner(200),
					timeout: "1 second",
				}).pipe(Effect.forkChild);
				yield* TestClock.adjust("100 millis");
				assert.deepStrictEqual(order, ["first"]);
				yield* Deferred.succeed(done, undefined);
				yield* Fiber.join(first);
				yield* TestClock.adjust("100 millis");
				yield* Fiber.join(second);
				assert.deepStrictEqual(order, ["first", "second"]);
				assert.isFalse(overlap);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded(WORK))),
		);

		it.effect("a lock still held when the timeout ends fails AtomicFileLockBusyError", () =>
			Effect.gen(function* () {
				const fiber = yield* AtomicFile.withLock(LOCK, Effect.void, { owner: owner(), timeout: "1 second" }).pipe(
					Effect.flip,
					Effect.forkChild,
				);
				yield* TestClock.adjust("2 seconds");
				const error = yield* Fiber.join(fiber);
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 0 }) }))),
		);

		it.effect("the wait for a held lock is interruptible and leaves the holder's lock", () =>
			Effect.gen(function* () {
				const fiber = yield* AtomicFile.withLock(LOCK, Effect.void, { owner: owner(), timeout: "1 hour" }).pipe(
					Effect.forkChild,
				);
				yield* TestClock.adjust("1 second");
				yield* Fiber.interrupt(fiber);
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 0 }) }))),
		);
	});

	describe("stale locks", () => {
		/** Take the lock, answering what the lock file held while the effect ran. */
		const take = (options: Parameters<typeof AtomicFile.withLock>[2] = { owner: owner() }) =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				return yield* AtomicFile.withLock(
					LOCK,
					Effect.map(fs.readFileString(LOCK), (text) => JSON.parse(text) as { pid: number; at: number }),
					options,
				);
			});

		it.effect("a running holder's lock older than staleAfter is taken over", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(15 * MINUTE + 1);
				const mine = yield* take();
				assert.strictEqual(mine.pid, 100);
				assert.strictEqual(mine.at, 15 * MINUTE + 1);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 0 }) }))),
		);

		it.effect("a running holder's lock exactly staleAfter old is still held", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(15 * MINUTE);
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 0 }) }))),
		);

		it.effect("staleAfter sets the age", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(2001);
				assert.strictEqual((yield* take({ owner: owner(), staleAfter: "2 seconds" })).pid, 100);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 0 }) }))),
		);

		it.effect("a lock dated further ahead than clockSkew is taken over", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(MINUTE);
				assert.strictEqual((yield* take()).at, MINUTE);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 2 * MINUTE + 1 }) }))),
		);

		it.effect("a lock dated ahead within clockSkew is still held", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(MINUTE);
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 200, host: "here", at: 2 * MINUTE }) }))),
		);

		it.effect("a lock whose holder is not running is taken over at once", () =>
			Effect.gen(function* () {
				const mine = yield* take();
				assert.strictEqual(mine.pid, 100);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, host: "here", at: 0 }) }))),
		);

		it.effect("a lock that records no host is probed", () =>
			Effect.gen(function* () {
				assert.strictEqual((yield* take()).pid, 100);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, at: 0 }) }))),
		);

		it.effect("a lock recorded on another host is never probed, so only its age decides", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				yield* TestClock.setTime(15 * MINUTE + 1);
				assert.strictEqual((yield* take()).pid, 100);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, host: "elsewhere", at: 0 }) }))),
		);

		it.effect("without an owner nothing is probed, so a dead holder's lock is held until it ages out", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(take({}));
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				yield* TestClock.setTime(15 * MINUTE + 1);
				assert.strictEqual((yield* take({})).pid, 0);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, host: "here", at: 0 }) }))),
		);

		it.effect("a probe that throws settles nothing: the lock is held", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					take({
						owner: {
							pid: 100,
							isAlive: () => {
								throw new Error("no probe");
							},
						},
					}),
				);
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, at: 0 }) }))),
		);

		it.effect("a process id that names no one process is never probed", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(take({ owner: { pid: 100, isAlive: () => false } }));
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: -1, at: 0 }) }))),
		);

		it.effect("a file that is not this package's lock is judged by its modification time", () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(15 * MINUTE);
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				if (error._tag === "AtomicFileLockBusyError") assert.isUndefined(error.holder);
				yield* TestClock.setTime(15 * MINUTE + 1);
				assert.strictEqual((yield* take()).pid, 100);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded({ [LOCK]: MemoryFileSystem.file("", { mtime: 0 }) }))),
		);

		it.effect("of two takers of one stale lock exactly one wins", () =>
			Effect.gen(function* () {
				let entered = 0;
				const done = yield* Deferred.make<void>();
				const taker = (pid: number) =>
					AtomicFile.withLock(
						LOCK,
						Effect.andThen(
							Effect.sync(() => {
								entered += 1;
							}),
							Deferred.await(done),
						),
						{ owner: owner(pid) },
					).pipe(Effect.result, Effect.forkChild);
				const a = yield* taker(100);
				const b = yield* taker(200);
				yield* settle;
				assert.strictEqual(entered, 1);
				yield* Deferred.succeed(done, undefined);
				const results = [yield* Fiber.join(a), yield* Fiber.join(b)];
				assert.strictEqual(results.filter(Result.isSuccess).length, 1);
				for (const result of results) {
					if (Result.isFailure(result)) assert.strictEqual(result.failure._tag, "AtomicFileLockBusyError");
				}
				assert.strictEqual(entered, 1);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 999, host: "here", at: 0 }) }))),
		);

		it.effect("a lock created in the instant before the claim is put back, not removed", () => {
			const fresh = held({ pid: 200, host: "here", at: 0, token: "fresh" });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				if (error._tag === "AtomicFileLockBusyError") assert.strictEqual(error.holder?.pid, 200);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(LOCK), fresh);
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(
				Effect.provide(
					// Between the taker's last look and its rename, the stale holder releases and a new one takes the lock.
					seeded({ [LOCK]: held({ pid: 999, host: "here", at: 0 }) }, (base) => ({
						rename: (from, to) =>
							from === LOCK
								? base
										.remove(LOCK)
										.pipe(Effect.andThen(base.writeFileString(LOCK, fresh)), Effect.andThen(base.rename(from, to)))
								: undefined,
					})),
				),
			);
		});

		it.effect("a lock replaced before the taker's second look is left alone", () => {
			const fresh = held({ pid: 200, host: "here", at: 0, token: "fresh" });
			let swapped = false;
			return Effect.gen(function* () {
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(LOCK), fresh);
				assert.deepStrictEqual(yield* left, ["settle.lock"]);
			}).pipe(
				Effect.provide(
					// The guard's own create is the moment a rival finishes its takeover.
					seeded({ [LOCK]: held({ pid: 999, host: "here", at: 0 }) }, (base) => ({
						link: (from, to) => {
							if (to !== GUARD || swapped) return undefined;
							swapped = true;
							return base.writeFileString(LOCK, fresh).pipe(Effect.andThen(base.link(from, to)));
						},
					})),
				),
			);
		});

		it.effect("a guard a dead taker left is cleared and the takeover goes ahead", () =>
			Effect.gen(function* () {
				assert.strictEqual((yield* take()).pid, 100);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(
				Effect.provide(
					seeded({
						[LOCK]: held({ pid: 999, host: "here", at: 0 }),
						[GUARD]: held({ pid: 998, host: "here", at: 0 }),
					}),
				),
			),
		);

		it.effect("a guard a running taker holds fails busy and is left alone", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(take());
				assert.strictEqual(error._tag, "AtomicFileLockBusyError");
				assert.deepStrictEqual(yield* left, ["settle.lock", "settle.lock.takeover"]);
			}).pipe(
				Effect.provide(
					seeded({
						[LOCK]: held({ pid: 999, host: "here", at: 0 }),
						[GUARD]: held({ pid: 200, host: "here", at: 0 }),
					}),
				),
			),
		);

		it.effect("a lock taken over while its holder ran is left to the new holder on release", () => {
			const theirs = held({ pid: 200, host: "here", at: 0 });
			return Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				yield* AtomicFile.withLock(LOCK, Effect.andThen(fs.remove(LOCK), fs.writeFileString(LOCK, theirs)), {
					owner: owner(),
				});
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(LOCK), theirs);
			}).pipe(Effect.provide(seeded(WORK)));
		});

		describe("a record with no token, as another tool writes it", () => {
			/** A lock record with no token. */
			const foreign = (record: Record<string, unknown>) => JSON.stringify(record);

			it.effect("its holder not running, it is taken over at once", () =>
				Effect.gen(function* () {
					const mine = yield* take();
					assert.strictEqual(mine.pid, 100);
					assert.strictEqual(mine.at, 0);
					assert.deepStrictEqual(yield* left, []);
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 999, at: 0 }) }))),
			);

			it.effect("its holder running, it fails busy naming the pid and the time, and is left alone", () => {
				const theirs = foreign({ pid: 200, at: 7 });
				return Effect.gen(function* () {
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 200, at: 7 });
					const volume = yield* MemoryFileSystem.Volume;
					assert.strictEqual(volume.text(LOCK), theirs);
					assert.deepStrictEqual(yield* left, ["settle.lock"]);
				}).pipe(Effect.provide(seeded({ [LOCK]: theirs })));
			});

			it.effect("a host it records is reported", () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 200, host: "here", at: 0 });
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 200, host: "here", at: 0 }) }))),
			);

			it.effect("without an owner it goes stale by its `at`, not by a newer modification time", () =>
				Effect.gen(function* () {
					yield* TestClock.setTime(15 * MINUTE);
					const error = yield* Effect.flip(take({}));
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 999, at: 0 });
					yield* TestClock.setTime(15 * MINUTE + 1);
					assert.strictEqual((yield* take({})).pid, 0);
					assert.deepStrictEqual(yield* left, []);
				}).pipe(
					Effect.provide(
						seeded({ [LOCK]: MemoryFileSystem.file(foreign({ pid: 999, at: 0 }), { mtime: 15 * MINUTE }) }),
					),
				),
			);

			it.effect("a recent `at` holds it whatever the file's modification time", () =>
				Effect.gen(function* () {
					yield* TestClock.setTime(20 * MINUTE);
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 200, at: 10 * MINUTE });
				}).pipe(
					Effect.provide(
						seeded({ [LOCK]: MemoryFileSystem.file(foreign({ pid: 200, at: 10 * MINUTE }), { mtime: 0 }) }),
					),
				),
			);

			it.effect("an `at` in seconds holds it while the lock is recent, and goes stale by the same limit", () => {
				const NOW = 1_700_000_000_000;
				return Effect.gen(function* () {
					yield* TestClock.setTime(NOW);
					const error = yield* Effect.flip(take({}));
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					yield* TestClock.setTime(NOW + 15 * MINUTE + 1);
					assert.strictEqual((yield* take({})).pid, 0);
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 999, at: NOW / 1000 }) })));
			});

			it.effect("control: this package's own record is read in milliseconds only", () => {
				const NOW = 1_700_000_000_000;
				return Effect.gen(function* () {
					yield* TestClock.setTime(NOW);
					assert.strictEqual((yield* take({})).pid, 0);
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 999, at: NOW / 1000, token: "theirs" }) })));
			});

			it.effect("one that names another host is never probed, so only its age decides", () => {
				const asked: Array<number> = [];
				const probing: AtomicFileLockOwner = {
					pid: 100,
					host: "here",
					isAlive: (pid) => {
						asked.push(pid);
						return false;
					},
				};
				return Effect.gen(function* () {
					const error = yield* Effect.flip(take({ owner: probing }));
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 999, host: "elsewhere", at: 0 });
					assert.deepStrictEqual(asked, []);
					yield* TestClock.setTime(15 * MINUTE + 1);
					assert.strictEqual((yield* take({ owner: probing })).pid, 100);
					assert.deepStrictEqual(asked, []);
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 999, host: "elsewhere", at: 0 }) })));
			});

			it.effect("one with no host is probed with its pid", () => {
				const asked: Array<number> = [];
				return Effect.gen(function* () {
					yield* take({
						owner: {
							pid: 100,
							host: "here",
							isAlive: (pid) => {
								asked.push(pid);
								return false;
							},
						},
					});
					// Once at the first look, once more under the takeover guard.
					assert.deepStrictEqual(asked, [999, 999]);
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 999, at: 0 }) })));
			});

			// Each is dated to be stale by its content at once (pid 999 is gone, and `at` is 0 where it is a number), under
			// a modification time that holds it for 15 minutes more: only the modification-time rule gives these answers.
			for (const [name, text] of [
				["pid 0", foreign({ pid: 0, at: 0 })],
				["a negative pid", foreign({ pid: -1, at: 0 })],
				["a fractional pid", foreign({ pid: 1.5, at: 0 })],
				["a pid past the safe integers", foreign({ pid: 2 ** 53, at: 0 })],
				["a pid that is a string", foreign({ pid: "999", at: 0 })],
				["no pid", foreign({ at: 0 })],
				["an at that is a string", foreign({ pid: 999, at: "0" })],
				["no at", foreign({ pid: 999 })],
				["an at that is not finite", '{"pid":999,"at":1e999}'],
				["a host that is not a string", foreign({ pid: 999, host: 5, at: 0 })],
				["a token that is not a string, on a pid that names no process", foreign({ pid: 0, at: 0, token: 5 })],
				["an array", "[999,0]"],
			] as const) {
				it.effect(`${name} is not a record: the modification time decides and nothing is probed`, () => {
					let probed = false;
					const probing: AtomicFileLockOwner = {
						pid: 100,
						host: "here",
						isAlive: () => {
							probed = true;
							return false;
						},
					};
					return Effect.gen(function* () {
						yield* TestClock.setTime(30 * MINUTE);
						const error = yield* Effect.flip(take({ owner: probing }));
						assert.strictEqual(error._tag, "AtomicFileLockBusyError");
						if (error._tag !== "AtomicFileLockBusyError") return;
						assert.isUndefined(error.holder);
						assert.isFalse(probed);
						yield* TestClock.setTime(30 * MINUTE + 1);
						assert.strictEqual((yield* take({ owner: probing })).pid, 100);
						assert.isFalse(probed);
						assert.deepStrictEqual(yield* left, []);
					}).pipe(Effect.provide(seeded({ [LOCK]: MemoryFileSystem.file(text, { mtime: 15 * MINUTE }) })));
				});
			}

			it.effect("a token that is not a string leaves a record judged as one with no token", () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 200, at: 0 });
				}).pipe(Effect.provide(seeded({ [LOCK]: foreign({ pid: 200, at: 0, token: 5 }) }))),
			);

			it.effect("one that replaces this call's lock while it runs is left alone on release", () => {
				const theirs = foreign({ pid: 200, at: 0 });
				return Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					yield* AtomicFile.withLock(LOCK, Effect.andThen(fs.remove(LOCK), fs.writeFileString(LOCK, theirs)), {
						owner: owner(),
					});
					const volume = yield* MemoryFileSystem.Volume;
					assert.strictEqual(volume.text(LOCK), theirs);
					assert.deepStrictEqual(yield* left, ["settle.lock"]);
				}).pipe(Effect.provide(seeded(WORK)));
			});

			it.effect("a stale one replaced by another before the rename is put back, not removed", () => {
				const fresh = foreign({ pid: 200, at: 1 });
				return Effect.gen(function* () {
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					const volume = yield* MemoryFileSystem.Volume;
					assert.strictEqual(volume.text(LOCK), fresh);
					assert.deepStrictEqual(yield* left, ["settle.lock"]);
				}).pipe(
					Effect.provide(
						// Between the taker's last look and its rename, another tool replaces the stale record with its own.
						seeded({ [LOCK]: foreign({ pid: 999, at: 0 }) }, (base) => ({
							rename: (from, to) =>
								from === LOCK
									? base
											.remove(LOCK)
											.pipe(Effect.andThen(base.writeFileString(LOCK, fresh)), Effect.andThen(base.rename(from, to)))
									: undefined,
						})),
					),
				);
			});

			it.effect("a stale one replaced by another before the taker's second look is left alone", () => {
				const fresh = foreign({ pid: 200, at: 1 });
				let swapped = false;
				return Effect.gen(function* () {
					const error = yield* Effect.flip(take());
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					const volume = yield* MemoryFileSystem.Volume;
					assert.strictEqual(volume.text(LOCK), fresh);
					assert.deepStrictEqual(yield* left, ["settle.lock"]);
				}).pipe(
					Effect.provide(
						// The guard's own create is the moment another tool replaces the stale record with a live one.
						seeded({ [LOCK]: foreign({ pid: 999, at: 0 }) }, (base) => ({
							link: (from, to) => {
								if (to !== GUARD || swapped) return undefined;
								swapped = true;
								return base.writeFileString(LOCK, fresh).pipe(Effect.andThen(base.link(from, to)));
							},
						})),
					),
				);
			});
		});

		describe("a record with a token is judged as before", () => {
			it.effect("by its `at`, not by a newer modification time", () =>
				Effect.gen(function* () {
					yield* TestClock.setTime(15 * MINUTE + 1);
					assert.strictEqual((yield* take()).pid, 100);
				}).pipe(
					Effect.provide(
						seeded({
							[LOCK]: MemoryFileSystem.file(held({ pid: 200, host: "here", at: 0 }), { mtime: 15 * MINUTE }),
						}),
					),
				),
			);

			it.effect("one taken without an owner records pid 0, is reported, and is never probed", () =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(take({ owner: { pid: 100, isAlive: () => false } }));
					assert.strictEqual(error._tag, "AtomicFileLockBusyError");
					if (error._tag !== "AtomicFileLockBusyError") return;
					assert.deepStrictEqual(error.holder, { pid: 0, at: 0 });
					yield* TestClock.setTime(15 * MINUTE + 1);
					assert.strictEqual((yield* take()).pid, 100);
				}).pipe(Effect.provide(seeded({ [LOCK]: held({ pid: 0, at: 0 }) }))),
			);
		});
	});

	describe("an entry that is not a lock file", () => {
		const cases = [
			["Directory", MemoryFileSystem.directory()],
			["SymbolicLink", MemoryFileSystem.symlink("/elsewhere/lock")],
			["FIFO", MemoryFileSystem.special("FIFO")],
		] as const;
		for (const [entry, seed] of cases) {
			for (const confined of [false, true]) {
				it.effect(`${entry}${confined ? ", confined" : ""}`, () =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(
							AtomicFile.withLock(
								LOCK,
								Effect.void,
								confined ? { owner: owner(), confineTo: "/work" } : { owner: owner() },
							),
						);
						assert.strictEqual(error._tag, "AtomicFileLockConflictError");
						if (error._tag !== "AtomicFileLockConflictError") return;
						assert.strictEqual(error.entry, entry);
						assert.strictEqual(error.path, LOCK);
						const fs = yield* FileSystem.FileSystem;
						assert.isFalse(yield* fs.exists("/elsewhere/lock"));
						assert.deepStrictEqual(yield* left, ["settle.lock"]);
					}).pipe(Effect.provide(seeded({ [LOCK]: seed, "/elsewhere": MemoryFileSystem.directory() }))),
				);
			}
		}
	});

	describe("confineTo", () => {
		it.effect("takes and releases a lock inside the root", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* AtomicFile.withLock(LOCK, Effect.succeed(1), { confineTo: "/work" }), 1);
				assert.deepStrictEqual(yield* left, []);
			}).pipe(Effect.provide(seeded(WORK))),
		);

		it.effect("a lock under a directory that links out of the root is refused, and nothing is created outside", () =>
			Effect.gen(function* () {
				let ran = false;
				const error = yield* Effect.flip(
					AtomicFile.withLock(
						"/root/git/settle.lock",
						Effect.sync(() => {
							ran = true;
						}),
						{ confineTo: "/root" },
					),
				);
				assert.strictEqual(error._tag, "AtomicFileLockError");
				if (error._tag !== "AtomicFileLockError") return;
				assert.strictEqual(error.operation, "confine");
				assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(error.cause.reason.module, "AtomicFile");
				assert.isFalse(ran);
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(volume.readDirectory("/outside"), []);
			}).pipe(
				Effect.provide(
					seeded({ "/root/git": MemoryFileSystem.symlink("/outside"), "/outside": MemoryFileSystem.directory() }),
				),
			),
		);
	});

	for (const [what, seed] of [
		["the lock is free", WORK],
		["another process holds the lock", { [LOCK]: held({ pid: 200, host: "here", at: 0 }) }],
	] as const) {
		it.effect(`a mode that is not permission bits is a defect while ${what}`, () =>
			Effect.gen(function* () {
				const before = yield* left;
				const exit = yield* Effect.exit(AtomicFile.withLock(LOCK, Effect.void, { owner: owner(), mode: -1 }));
				assert.isTrue(Exit.isFailure(exit));
				if (!Exit.isFailure(exit)) return;
				assert.isTrue(Cause.hasDies(exit.cause));
				assert.include(
					Cause.pretty(exit.cause),
					"AtomicFile.withLock: mode must be an integer from 0 to 0o7777, received -1",
				);
				assert.deepStrictEqual(yield* left, before);
			}).pipe(Effect.provide(seeded(seed))),
		);
	}

	it.effect("a filesystem failure creating the lock fails AtomicFileLockError at create, its cause kept", () => {
		const injected = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "open",
			pathOrDescriptor: LOCK,
		});
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void));
			assert.strictEqual(error._tag, "AtomicFileLockError");
			if (error._tag !== "AtomicFileLockError") return;
			assert.strictEqual(error.operation, "create");
			assert.strictEqual(error.lock, LOCK);
			assert.strictEqual(error.cause, injected);
		}).pipe(Effect.provide(seeded(WORK, () => ({ open: () => Effect.fail(injected) }))));
	});

	it.effect("an absent lock directory fails AtomicFileLockError at create with NotFound", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void));
			assert.strictEqual(error._tag, "AtomicFileLockError");
			if (error._tag !== "AtomicFileLockError") return;
			assert.strictEqual(error.operation, "create");
			assert.strictEqual(error.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("a scope the effect needs is its caller's, not the lock's", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const seen: Array<boolean> = [];
			yield* Effect.scoped(
				Effect.andThen(
					AtomicFile.withLock(
						LOCK,
						Effect.addFinalizer(() => Effect.map(Effect.orDie(fs.exists(LOCK)), (exists) => void seen.push(exists))),
					),
					Effect.sync(() => assert.deepStrictEqual(seen, [])),
				),
			);
			// The finalizer ran when the caller's scope closed, after the lock was released.
			assert.deepStrictEqual(seen, [false]);
		}).pipe(Effect.provide(seeded(WORK))),
	);
});
