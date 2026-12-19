// What the files package does on Windows, where Effect's Node file system refuses an `open` with `noFollow` before it
// opens anything: a memory volume that answers as that adapter does.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, PlatformError } from "effect";
import { AtomicFile } from "../src/index.js";

const TARGET = "/root/a.bin";
const confined = AtomicFile.readBytes(TARGET, { maxBytes: 100, confineTo: "/root" });

const windows = (seed: MemoryFileSystemSeed, faults: MemoryFileSystemFaultsFactory = () => ({})) =>
	MemoryFileSystem.layerFaulty(() => ({
		open: (_path, options) =>
			options?.noFollow === true
				? Effect.fail(
						PlatformError.badArgument({
							module: "FileSystem",
							method: "open",
							description: "noFollow is not supported on this platform",
						}),
					)
				: undefined,
	})).pipe(Layer.provideMerge(MemoryFileSystem.layerWithPath(seed, { faults })));

describe("on Windows", () => {
	it.effect("a confined readBytes reads the file", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual((yield* confined).bytes, new TextEncoder().encode("hello"));
		}).pipe(Effect.provide(windows({ [TARGET]: "hello" }))),
	);

	it.effect("a link put at the target just before the open is refused, its content not returned", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(confined);
			assert.strictEqual(error._tag, "AtomicFileBytesError");
			if (error._tag === "AtomicFileBytesError") assert.strictEqual(error.operation, "confine");
		}).pipe(
			Effect.provide(
				windows({ [TARGET]: "hello", "/outside": "SECRET" }, (base) => ({
					open: (path, options) =>
						base
							.remove(path)
							.pipe(Effect.andThen(base.symlink("/outside", path)), Effect.andThen(base.open(path, options))),
				})),
			),
		),
	);

	it.effect("withLock takes over a lock whose holder is gone", () =>
		Effect.gen(function* () {
			const owner = { pid: 100, host: "here", isAlive: (pid: number) => pid === 100 };
			assert.strictEqual(yield* AtomicFile.withLock("/root/x.lock", Effect.succeed("ran"), { owner }), "ran");
		}).pipe(Effect.provide(windows({ "/root/x.lock": JSON.stringify({ token: "t", pid: 999, at: 0, host: "here" }) }))),
	);
});
