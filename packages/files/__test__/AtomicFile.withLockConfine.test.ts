// AtomicFile.withLock under `confineTo` when a directory above the lock becomes a link out of the root after the lock
// path was checked. The directory is moved out and a link left in its place, so the lock, with this call's own token or
// the very bytes that were judged stale, is at the end of the link: only the confinement check can tell. The change
// always lands between two whole calls of `withLock`, never inside the window of a check and the call it guards.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem, Option, PlatformError } from "effect";
import { TestClock } from "effect/testing";
import type { AtomicFileLockOwner, AtomicFileWithLockError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const LOCK = "/root/git/a.lock";
const GUARD = `${LOCK}.takeover`;
const MOVED = "/outside/git/a.lock";
const DIRECTORY: MemoryFileSystemSeed = {
	"/root/git": MemoryFileSystem.directory(),
	"/outside": MemoryFileSystem.directory(),
};
const confined = { confineTo: "/root" };

const seeded = (seed: MemoryFileSystemSeed, faults?: MemoryFileSystemFaultsFactory) =>
	MemoryFileSystem.layerWithPath({ ...DIRECTORY, ...seed }, faults === undefined ? {} : { faults });

/** Processes 100 and 200 are running and every other one is gone. */
const owner: AtomicFileLockOwner = { pid: 100, host: "here", isAlive: (asked) => asked === 100 || asked === 200 };
const record = (pid: number, token: string) => JSON.stringify({ pid, host: "here", at: 0, token });
const STALE = record(999, "stale");

/** Move the lock's directory out of the root and leave a link to it in its place. */
const moveOut = (fs: FileSystem.FileSystem): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.andThen(fs.rename("/root/git", "/outside/git"), fs.symlink("/outside/git", "/root/git"));

const outside = Effect.map(MemoryFileSystem.Volume, (volume) => volume.readDirectory("/outside/git"));

/** Let forked fibers run until they block. */
const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 200 }));

const assertRefused = (error: AtomicFileWithLockError) => {
	assert.strictEqual(error._tag, "AtomicFileLockError");
	if (error._tag !== "AtomicFileLockError") return;
	assert.strictEqual(error.operation, "confine");
	assert.strictEqual(error.lock, LOCK);
	assert.isTrue(error.isConfinementRefusal);
	assert.deepStrictEqual(error.refusalReason, Option.some("linked-directory" as const));
};

describe("AtomicFile.withLock, its directory linked out of the root after the check", () => {
	it.effect("the release removes nothing outside, and the effect's result stands", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const result = yield* AtomicFile.withLock(LOCK, Effect.as(moveOut(fs), "done"), confined);
			assert.strictEqual(result, "done");
			assert.deepStrictEqual(yield* outside, ["a.lock"]);
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("control: with the directory back in place the release removes the lock", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const back = Effect.andThen(fs.remove("/root/git"), fs.rename("/outside/git", "/root/git"));
			yield* AtomicFile.withLock(LOCK, Effect.andThen(moveOut(fs), back), confined);
			assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/root/git"), []);
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("control: unconfined, the lock is released wherever its path leads", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* AtomicFile.withLock(LOCK, moveOut(fs));
			assert.deepStrictEqual(yield* outside, []);
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("a refresh writes nothing outside, and the effect goes on", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const volume = yield* MemoryFileSystem.Volume;
			const inside = yield* Deferred.make<void>();
			const done = yield* Deferred.make<string>();
			const fiber = yield* AtomicFile.withLock(
				LOCK,
				Effect.andThen(Deferred.succeed(inside, undefined), Deferred.await(done)),
				{ ...confined, refreshEvery: "5 minutes" },
			).pipe(Effect.forkChild);
			yield* Deferred.await(inside);
			const taken = volume.text(LOCK);
			// The refresh runs: it dates the lock while the directory is in place.
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			const refreshed = volume.text(LOCK);
			assert.notStrictEqual(refreshed, taken);
			yield* moveOut(fs);
			yield* TestClock.adjust("5 minutes");
			yield* settle;
			assert.strictEqual(volume.text(MOVED), refreshed);
			yield* Deferred.succeed(done, "done");
			assert.strictEqual(yield* Fiber.join(fiber), "done");
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("a takeover renames nothing outside", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { ...confined, owner })));
			assert.strictEqual((yield* MemoryFileSystem.Volume).text(MOVED), STALE);
			assert.deepStrictEqual(yield* outside, ["a.lock", "a.lock.takeover"]);
		}).pipe(
			Effect.provide(
				seeded({ [LOCK]: STALE }, (base) => ({
					link: (from, to) => (to === GUARD ? Effect.andThen(base.link(from, to), moveOut(base)) : undefined),
				})),
			),
		),
	);

	it.effect("a stale guard that is outside by now is not removed", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { ...confined, owner })));
			assert.deepStrictEqual(yield* outside, ["a.lock", "a.lock.takeover"]);
		}).pipe(
			Effect.provide(
				seeded({ [LOCK]: STALE, [GUARD]: STALE }, (base) => ({
					link: (from, to) =>
						to === GUARD ? Effect.ensuring(base.link(from, to), Effect.orDie(moveOut(base))) : undefined,
				})),
			),
		),
	);

	for (const [what, found] of [
		["the claimed stale lock is not removed", STALE],
		["a live lock that was claimed is not linked back", record(200, "fresh")],
	] as const) {
		it.effect(`once the takeover renamed the lock, ${what} outside`, () =>
			Effect.gen(function* () {
				assertRefused(yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { ...confined, owner })));
				const volume = yield* MemoryFileSystem.Volume;
				const entries = (yield* outside) ?? [];
				assert.strictEqual(entries.length, 2);
				assert.include(entries, "a.lock.takeover");
				const claimed = entries.find((entry) => entry.endsWith(".stale")) ?? "";
				assert.strictEqual(volume.text(`/outside/git/${claimed}`), found);
			}).pipe(
				Effect.provide(
					seeded({ [LOCK]: STALE }, (base) => ({
						rename: (from, to) =>
							from === LOCK
								? base
										.writeFileString(LOCK, found)
										.pipe(Effect.andThen(base.rename(from, to)), Effect.andThen(moveOut(base)))
								: undefined,
					})),
				),
			),
		);
	}

	it.effect("a wait for a held lock is refused at its next look, not told who holds the one outside", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const fiber = yield* AtomicFile.withLock(LOCK, Effect.void, { ...confined, owner, timeout: "1 second" }).pipe(
				Effect.flip,
				Effect.forkChild,
			);
			yield* settle;
			yield* moveOut(fs);
			yield* TestClock.adjust("2 seconds");
			assertRefused(yield* Fiber.join(fiber));
		}).pipe(Effect.provide(seeded({ [LOCK]: record(200, "theirs") }))),
	);
});

// The instant before the takeover's rename, the stale lock's holder is gone and a running process has taken the lock, so
// the rename captures a live record: the only one there is until it is put back.
describe("AtomicFile.withLock, a live lock the takeover captured and could not put back", () => {
	const LIVE = record(200, "live");
	const injected = PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "injected" });
	const isClaimed = (path: string) => path.endsWith(".stale");
	const captured = Effect.gen(function* () {
		const volume = yield* MemoryFileSystem.Volume;
		const entries = volume.readDirectory("/root/git") ?? [];
		return entries.filter(isClaimed).map((entry) => volume.text(`/root/git/${entry}`));
	});
	const moveBack = (fs: FileSystem.FileSystem) =>
		Effect.andThen(fs.remove("/root/git"), fs.rename("/outside/git", "/root/git"));

	for (const [what, readFails] of [
		["read back", false],
		["whose read back failed", true],
	] as const) {
		it.effect(`one ${what} is kept when its directory is out for the put-back and in place again after`, () => {
			let out = false;
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { ...confined, owner }));
				if (readFails) {
					assert.strictEqual(error._tag, "AtomicFileLockError");
					if (error._tag === "AtomicFileLockError") assert.strictEqual(error.cause, injected);
				} else assertRefused(error);
				assert.isFalse(out);
				assert.deepStrictEqual(yield* captured, [LIVE]);
			}).pipe(
				Effect.provide(
					seeded({ [LOCK]: STALE }, (base) => ({
						rename: (from, to) =>
							from === LOCK
								? base.writeFileString(LOCK, LIVE).pipe(
										Effect.andThen(base.rename(from, to)),
										Effect.andThen(moveOut(base)),
										Effect.andThen(
											Effect.sync(() => {
												out = true;
											}),
										),
									)
								: undefined,
						open: (path) => (readFails && isClaimed(path) ? Effect.fail(injected) : undefined),
						// Only a refusal resolves the lock itself, so the directory returns once the put-back was refused.
						realPath: (path) => {
							if (path !== LOCK || !out) return undefined;
							out = false;
							return Effect.ensuring(base.realPath(path), Effect.orDie(moveBack(base)));
						},
					})),
				),
			);
		});
	}

	it.effect("one whose link back fails is kept, and the failure is reported", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { owner }));
			assert.strictEqual(error._tag, "AtomicFileLockError");
			if (error._tag !== "AtomicFileLockError") return;
			assert.strictEqual(error.operation, "takeover");
			assert.strictEqual(error.cause, injected);
			assert.deepStrictEqual(yield* captured, [LIVE]);
		}).pipe(
			Effect.provide(
				seeded({ [LOCK]: STALE }, (base) => ({
					rename: (from, to) =>
						from === LOCK ? Effect.andThen(base.writeFileString(LOCK, LIVE), base.rename(from, to)) : undefined,
					link: (from) => (isClaimed(from) ? Effect.fail(injected) : undefined),
				})),
			),
		),
	);

	it.effect("one whose place a third caller took is kept, and the call fails busy naming that caller", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.withLock(LOCK, Effect.void, { owner }));
			assert.strictEqual(error._tag, "AtomicFileLockBusyError");
			if (error._tag === "AtomicFileLockBusyError") assert.strictEqual(error.holder?.pid, 100);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text(LOCK), record(100, "third"));
			assert.deepStrictEqual(yield* captured, [LIVE]);
		}).pipe(
			Effect.provide(
				seeded({ [LOCK]: STALE }, (base) => ({
					rename: (from, to) =>
						from === LOCK ? Effect.andThen(base.writeFileString(LOCK, LIVE), base.rename(from, to)) : undefined,
					link: (from, to) =>
						isClaimed(from)
							? Effect.andThen(base.writeFileString(LOCK, record(100, "third")), base.link(from, to))
							: undefined,
				})),
			),
		),
	);
});
