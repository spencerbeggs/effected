// AtomicDirectory.write's `syncDirectory`: the staged tree is synced before the first rename, and the directory that holds
// the root after the second and before the old tree is removed.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, PlatformError } from "effect";
import { AtomicDirectory } from "../src/index.js";

const ROOT = "/cache/pkg";
const STAGING = "/cache/.pkg.staging";
const OLD = "/cache/.pkg.old";
const FILES = [
	["a.txt", "first"],
	["lib/deep/b.txt", "new"],
	["a.txt", "new"],
] as const;

const failure = (path: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method: "sync", pathOrDescriptor: path });

/** Records each rename, each removal and each sync by path; the sync of `failing` fails with `cause`. */
const recording = (failing?: string) => {
	const calls: Array<string> = [];
	const cause = failure(failing ?? "");
	const faults: MemoryFileSystemFaultsFactory = (base) => ({
		rename: (from, to) => {
			calls.push(`rename ${from} ${to}`);
			return undefined;
		},
		remove: (path) => {
			calls.push(`remove ${path}`);
			return undefined;
		},
		open: (path, options) =>
			Effect.map(base.open(path, options), (file) =>
				MemoryFileSystem.wrapFile(file, {
					sync: () => {
						calls.push(`sync ${path}`);
						return path === failing ? Effect.fail(cause) : undefined;
					},
				}),
			),
	});
	return { calls, cause, layer: MemoryFileSystem.layerWithPath({ "/cache/pkg/a.txt": "old" }, { faults }) };
};

describe("AtomicDirectory.write syncDirectory", () => {
	it.effect("syncs each file and directory of the new tree, swaps, syncs the parent, then removes the old tree", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicDirectory.write(ROOT, FILES, { syncDirectory: true });
			assert.deepStrictEqual(calls, [
				`remove ${STAGING}`,
				`remove ${OLD}`,
				`sync ${STAGING}/a.txt`,
				`sync ${STAGING}/lib/deep/b.txt`,
				`sync ${STAGING}`,
				`sync ${STAGING}/lib/deep`,
				`sync ${STAGING}/lib`,
				`rename ${ROOT} ${OLD}`,
				`rename ${STAGING} ${ROOT}`,
				"sync /cache",
				`remove ${OLD}`,
			]);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(`${ROOT}/a.txt`), "new");
			assert.deepStrictEqual(volume.readDirectory("/cache"), ["pkg"]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("an empty file set syncs the empty tree and the parent", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicDirectory.write(ROOT, [], { syncDirectory: true });
			assert.deepStrictEqual(
				calls.filter((call) => call.startsWith("sync")),
				[`sync ${STAGING}`, "sync /cache"],
			);
		}).pipe(Effect.provide(layer));
	});

	for (const options of [undefined, {}, { syncDirectory: false }]) {
		it.effect(`${JSON.stringify(options)} syncs nothing`, () => {
			const { calls, layer } = recording();
			return Effect.gen(function* () {
				yield* AtomicDirectory.write(ROOT, FILES, options);
				assert.isNotEmpty(calls);
				assert.isEmpty(calls.filter((call) => call.startsWith("sync")));
			}).pipe(Effect.provide(layer));
		});
	}

	for (const entry of [`${STAGING}/a.txt`, `${STAGING}/lib`]) {
		it.effect(`a failure to sync ${entry} is "write", and the live tree is untouched`, () => {
			const { cause, layer } = recording(entry);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicDirectory.write(ROOT, FILES, { syncDirectory: true }));
				assert.strictEqual(error.operation, "write");
				assert.strictEqual(error.path, entry);
				assert.strictEqual(error.cause, cause);
				assert.isFalse("replaced" in error);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(`${ROOT}/a.txt`), "old");
				assert.deepStrictEqual(volume.readDirectory(ROOT), ["a.txt"]);
			}).pipe(Effect.provide(layer));
		});
	}

	it.effect(
		"a failure to sync the parent is replaced: the new tree is live, the old one kept for the next call",
		() => {
			const { cause, layer } = recording("/cache");
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicDirectory.write(ROOT, FILES, { syncDirectory: true }));
				assert.strictEqual(error.operation, "promote");
				assert.strictEqual(error.replaced, true);
				assert.strictEqual(error.path, "/cache");
				assert.strictEqual(error.cause, cause);
				assert.include(error.message, "was replaced");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(`${ROOT}/a.txt`), "new");
				assert.strictEqual(volume.text(`${OLD}/a.txt`), "old");
				yield* AtomicDirectory.write(ROOT, FILES);
				assert.deepStrictEqual(volume.readDirectory("/cache"), ["pkg"]);
			}).pipe(Effect.provide(layer));
		},
	);
});
