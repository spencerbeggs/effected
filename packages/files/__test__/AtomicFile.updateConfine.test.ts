// AtomicFile.update under `confineTo` when a directory above its lock becomes a link out of the root after the lock path
// was checked. The lock is an empty file with no token, so nothing but the confinement check tells this update's lock
// from another holder's at the end of the link.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { PlatformError } from "effect";
import { Deferred, Effect, Fiber, FileSystem, Option } from "effect";
import { TestClock } from "effect/testing";
import type { AtomicFileUpdateError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const TARGET = "/root/git/a";
const LOCK = `${TARGET}.lock`;
const confined = { confineTo: "/root" };

const seeded = (seed: MemoryFileSystemSeed) =>
	MemoryFileSystem.layerWithPath({ [TARGET]: "old", "/outside/git/a": "theirs", ...seed });

/** Move the target's directory aside and leave a link out of the root in its place. */
const linkOut = (fs: FileSystem.FileSystem): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.andThen(fs.rename("/root/git", "/root/moved"), fs.symlink("/outside/git", "/root/git"));

const outside = Effect.map(MemoryFileSystem.Volume, (volume) => volume.readDirectory("/outside/git"));

/** Let forked fibers run until they block. */
const settle = Effect.yieldNow.pipe(Effect.repeat({ times: 200 }));

const assertRefused = (error: AtomicFileUpdateError, operation: "lock" | "write") => {
	assert.strictEqual(error._tag, "AtomicFileStepError");
	if (error._tag !== "AtomicFileStepError") return;
	assert.strictEqual(error.operation, operation);
	assert.isTrue(error.isConfinementRefusal);
	assert.deepStrictEqual(error.refusalReason, Option.some("linked-directory" as const));
	assert.deepStrictEqual(error.linkLeads, Option.some("outside" as const));
};

describe("AtomicFile.update, its directory linked out of the root after the lock was checked", () => {
	it.effect("the release leaves another holder's lock outside, and its own where its directory went", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(
				AtomicFile.update(TARGET, () => Effect.as(Effect.orDie(linkOut(fs)), "new"), confined),
			);
			assertRefused(error, "write");
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(yield* outside, ["a", "a.lock"]);
			assert.strictEqual(volume.text("/outside/git/a.lock"), "theirs");
			assert.strictEqual(volume.text("/outside/git/a"), "theirs");
			assert.deepStrictEqual(volume.readDirectory("/root/moved"), ["a", "a.lock"]);
		}).pipe(Effect.provide(seeded({ "/outside/git/a.lock": "theirs" }))),
	);

	it.effect("a wait for a held lock is refused at its next attempt, and creates nothing outside", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			let ran = false;
			const fiber = yield* AtomicFile.update(
				TARGET,
				() =>
					Effect.sync(() => {
						ran = true;
						return "new";
					}),
				confined,
			).pipe(Effect.flip, Effect.forkChild);
			yield* settle;
			yield* linkOut(fs);
			yield* TestClock.adjust("25 millis");
			assertRefused(yield* Fiber.join(fiber), "lock");
			assert.isFalse(ran);
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(yield* outside, ["a"]);
			assert.deepStrictEqual(volume.readDirectory("/root/moved"), ["a", "a.lock"]);
		}).pipe(Effect.provide(seeded({ [LOCK]: "" }))),
	);

	it.effect("nothing is created or removed through a root named by a link that is moved while the lock is held", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const inside = yield* Deferred.make<void>();
			const done = yield* Deferred.make<void>();
			const fiber = yield* AtomicFile.update(
				"/named/git/a",
				() => Deferred.succeed(inside, undefined).pipe(Effect.andThen(Deferred.await(done)), Effect.as("new")),
				{ confineTo: "/named" },
			).pipe(Effect.exit, Effect.forkChild);
			yield* Deferred.await(inside);
			yield* Effect.andThen(fs.remove("/named"), fs.symlink("/outside", "/named"));
			yield* Deferred.succeed(done, undefined);
			yield* Fiber.join(fiber);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text("/outside/git/a.lock"), "theirs");
			assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/root/git"), ["a"]);
		}).pipe(Effect.provide(seeded({ "/outside/git/a.lock": "theirs", "/named": MemoryFileSystem.symlink("/root") }))),
	);

	it.effect("control: unconfined, the path is followed wherever it leads", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* Effect.exit(AtomicFile.update(TARGET, () => Effect.as(Effect.orDie(linkOut(fs)), "new")));
			assert.deepStrictEqual(yield* outside, ["a"]);
		}).pipe(Effect.provide(seeded({ "/outside/git/a.lock": "theirs" }))),
	);
});
