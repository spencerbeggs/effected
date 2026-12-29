// AtomicFile.readFileStringOption over a real in-memory volume: a file that is
// not there is Option.none(), and every other read failure stays a failure.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Option, PlatformError } from "effect";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/app.toml";

const failure = (_tag: PlatformError.SystemErrorTag) =>
	PlatformError.systemError({ _tag, module: "FileSystem", method: "readFile", pathOrDescriptor: TARGET });

describe("AtomicFile.readFileStringOption", () => {
	it.effect("reads a file that is there as Some of its text, as readFileString reads it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const text = yield* AtomicFile.readFileStringOption(TARGET);
			assert.deepStrictEqual(text, Option.some("a = 1\n"));
			assert.deepStrictEqual(text, Option.some(yield* fs.readFileString(TARGET)));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "a = 1\n" }))),
	);

	it.effect("drops a leading byte order mark, as readFileString does", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* AtomicFile.readFileStringOption(TARGET), Option.some("a"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: new Uint8Array([0xef, 0xbb, 0xbf, 0x61]) }))),
	);

	it.effect("reads an absent file as None", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* AtomicFile.readFileStringOption(TARGET), Option.none());
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }))),
	);

	it.effect("reads a file under an absent directory as None", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* AtomicFile.readFileStringOption("/nowhere/app.toml"), Option.none());
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({}))),
	);

	it.effect("reads a dangling symbolic link as None", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.symlink("/work/gone.toml", TARGET);
			assert.deepStrictEqual(yield* AtomicFile.readFileStringOption(TARGET), Option.none());
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }))),
	);

	it.effect("fails reading a directory rather than answering None", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readFileStringOption("/work"));
			assert.strictEqual(error._tag, "PlatformError");
			assert.notStrictEqual(error.reason._tag, "NotFound");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }))),
	);

	for (const tag of ["PermissionDenied", "Unknown", "InvalidData"] as const) {
		it.effect(`fails ${tag} unchanged`, () => {
			const injected = failure(tag);
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.readFileStringOption(TARGET));
				assert.strictEqual(error, injected);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({ [TARGET]: "x" }, { faults: { readFile: () => Effect.fail(injected) } }),
				),
			);
		});
	}

	it.effect("answers None by the reason tag alone, an encoding passed or not", () => {
		const calls: Array<string> = [];
		return Effect.gen(function* () {
			assert.deepStrictEqual(yield* AtomicFile.readFileStringOption(TARGET, "utf-8"), Option.none());
			assert.deepStrictEqual(calls, [TARGET]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "x" },
					{
						faults: {
							readFile: (path) =>
								Effect.suspend(() => {
									calls.push(path);
									return Effect.fail(failure("NotFound"));
								}),
						},
					},
				),
			),
		);
	});
});
