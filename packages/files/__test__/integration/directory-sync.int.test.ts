// @module-tag int
// On the real disk through Effect's Node file system: a file or a directory opened for reading takes a sync, and a lock is refreshed in place through a handle opened to read and write.

import { mkdtemp, readFile, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { TestClock } from "effect/testing";
import { AtomicDirectory, AtomicFile } from "../../src/index.js";

const scene = Effect.acquireRelease(
	Effect.promise(async () => realpath(await mkdtemp(join(tmpdir(), "effected-directory-sync-")))),
	(base) => Effect.promise(() => rm(base, { recursive: true, force: true })),
);

describe("on the real disk", () => {
	describe.skipIf(process.platform === "win32")("syncDirectory", () => {
		/** The Node file system, recording the path of each sync once it has succeeded. */
		const recording = () => {
			const synced: Array<string> = [];
			const layer = MemoryFileSystem.layerFaulty((base) => ({
				open: (path, options) =>
					Effect.map(base.open(path, options), (file) =>
						MemoryFileSystem.wrapFile(file, {
							sync: () => Effect.tap(file.sync, () => Effect.sync(() => void synced.push(path))),
						}),
					),
			})).pipe(Layer.provideMerge(NodeServices.layer));
			return { synced, layer };
		};
		const text = (path: string) => Effect.promise(() => readFile(path, "utf8"));

		it.effect("write, create and update sync the target's directory after the temp", () => {
			const { synced, layer } = recording();
			return Effect.gen(function* () {
				const base = yield* scene;
				const target = join(base, "a.json");
				yield* AtomicFile.create(target, "created", { syncDirectory: true });
				assert.lengthOf(synced, 2);
				assert.strictEqual(synced[1], base);
				yield* AtomicFile.write(target, "written", { syncDirectory: true });
				assert.lengthOf(synced, 4);
				assert.strictEqual(synced[3], base);
				yield* AtomicFile.update(target, (now) => Effect.succeed(`${now}, updated`), { syncDirectory: true });
				assert.lengthOf(synced, 6);
				assert.strictEqual(synced[5], base);
				assert.strictEqual(yield* text(target), "written, updated");
				assert.deepStrictEqual(yield* Effect.promise(() => readdir(base)), ["a.json"]);
			}).pipe(Effect.provide(layer));
		});

		it.effect("AtomicDirectory.write syncs the new tree and the directory that holds it", () => {
			const { synced, layer } = recording();
			return Effect.gen(function* () {
				const base = yield* scene;
				const root = join(base, "pkg");
				const staging = join(base, ".pkg.staging");
				yield* AtomicDirectory.write(root, [["lib/a.txt", "old"]]);
				assert.deepStrictEqual(synced, []);
				yield* AtomicDirectory.write(root, [["lib/a.txt", "new"]], { syncDirectory: true });
				assert.deepStrictEqual(synced, [join(staging, "lib", "a.txt"), staging, join(staging, "lib"), base]);
				assert.strictEqual(yield* text(join(root, "lib", "a.txt")), "new");
				assert.deepStrictEqual(yield* Effect.promise(() => readdir(base)), ["pkg"]);
			}).pipe(Effect.provide(layer));
		});
	});

	it.effect("refreshEvery dates the lock again and leaves nothing behind", () => {
		const refreshed = Deferred.makeUnsafe<void>();
		const layer = MemoryFileSystem.layerFaulty((base) => ({
			open: (path, options) =>
				options?.flag === "r+"
					? Effect.map(base.open(path, options), (file) =>
							MemoryFileSystem.wrapFile(file, {
								writeAll: (bytes) => Effect.andThen(file.writeAll(bytes), Deferred.succeed(refreshed, undefined)),
							}),
						)
					: undefined,
		})).pipe(Layer.provideMerge(NodeServices.layer));
		return Effect.gen(function* () {
			const base = yield* scene;
			const lock = join(base, "a.lock");
			const inside = yield* Deferred.make<void>();
			const holder = yield* AtomicFile.withLock(
				lock,
				Effect.andThen(Deferred.succeed(inside, undefined), Effect.never),
				{ refreshEvery: "5 minutes", mode: 0o600 },
			).pipe(Effect.forkChild);
			yield* Deferred.await(inside);
			yield* TestClock.adjust("5 minutes");
			yield* Deferred.await(refreshed);
			const text = yield* Effect.promise(() => readFile(lock, "utf8"));
			assert.strictEqual((JSON.parse(text) as { at?: number }).at, 5 * 60_000);
			yield* Fiber.interrupt(holder);
			assert.deepStrictEqual(yield* Effect.promise(() => readdir(base)), []);
		}).pipe(Effect.provide(layer));
	});
});
