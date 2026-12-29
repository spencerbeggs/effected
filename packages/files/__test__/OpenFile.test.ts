// OpenFile: the typed read of an open file's descriptor, and where Linux says the file is.

import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Option, PlatformError } from "effect";
import { OpenFile } from "../src/index.js";
import { onLinux } from "./openedFiles.js";

const seed = { "/work/a.txt": "a", "/work/link": MemoryFileSystem.symlink("a.txt") };

const bare: FileSystem.File = {
	[FileSystem.FileTypeId]: FileSystem.FileTypeId,
	stat: Effect.die("unused"),
	sync: Effect.void,
	seek: () => Effect.succeed(BigInt(0)),
	read: () => Effect.succeed(0),
	readAlloc: () => Effect.succeed(Option.none()),
	truncate: () => Effect.void,
	write: () => Effect.succeed(0),
	writeAll: () => Effect.void,
};

describe("OpenFile.descriptor", () => {
	it.effect("is the number the file carries, through a wrapper too", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const file = yield* fs.open("/work/a.txt");
			const descriptor = OpenFile.descriptor(file);
			assert.isTrue(Option.isSome(descriptor));
			assert.deepStrictEqual(OpenFile.descriptor(MemoryFileSystem.wrapFile(file, {})), descriptor);
		}).pipe(Effect.scoped, Effect.provide(MemoryFileSystem.layerWith(seed))),
	);

	it("is None for a file with no descriptor, or with something else under that name", () => {
		const carrying = (fd: unknown) => OpenFile.descriptor(Object.assign({}, bare, { fd }));
		assert.deepStrictEqual(OpenFile.descriptor(bare), Option.none());
		for (const fd of [undefined, "3", -1, 1.5, Number.NaN, { fd: 3 }]) {
			assert.deepStrictEqual(carrying(fd), Option.none(), String(fd));
		}
		assert.deepStrictEqual(carrying(0), Option.some(0));
	});
});

describe("OpenFile.truePath", () => {
	it.effect("answers the path behind the link the file was opened through", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const file = yield* fs.open("/work/link");
			assert.deepStrictEqual(yield* OpenFile.truePath(file), Option.some("/work/a.txt"));
		}).pipe(Effect.scoped, Effect.provide(onLinux(seed))),
	);

	it.effect("is None where the platform does not say, whatever way the lookup fails", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const file = yield* fs.open("/work/a.txt");
			assert.deepStrictEqual(yield* OpenFile.truePath(file), Option.none());
			assert.deepStrictEqual(yield* OpenFile.truePath(bare), Option.none());
			const refusing = MemoryFileSystem.makeFaulty(fs, {
				readLink: (path) =>
					Effect.fail(
						PlatformError.systemError({
							_tag: "PermissionDenied",
							module: "FileSystem",
							method: "readLink",
							pathOrDescriptor: path,
						}),
					),
			});
			assert.deepStrictEqual(
				yield* Effect.provideService(OpenFile.truePath(file), FileSystem.FileSystem, refusing),
				Option.none(),
			);
		}).pipe(Effect.scoped, Effect.provide(MemoryFileSystem.layerWith(seed))),
	);
});
