import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Option } from "effect";
import type { MemoryFileSystemHandle } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";

const seeded = MemoryFileSystem.makeHandle({
	"/d/a.txt": "abc",
	"/d/b.txt": "abc",
	"/d/link": MemoryFileSystem.symlink("/d/a.txt"),
	"/d/pipe": MemoryFileSystem.special("FIFO"),
	"/d/sub": MemoryFileSystem.directory(),
});

const ENTRIES = ["/", "/d", "/d/a.txt", "/d/b.txt", "/d/link", "/d/pipe", "/d/sub"];

/** Runs `use` against the handle's own volume, as the code under test would hold it. */
const withVolume = <A, E>(use: (handle: MemoryFileSystemHandle, fs: FileSystem.FileSystem) => Effect.Effect<A, E>) =>
	Effect.flatMap(seeded, (handle) =>
		FileSystem.FileSystem.use((fs) => use(handle, fs)).pipe(Effect.provide(handle.layer)),
	);

const serviceIdentity = (info: FileSystem.File.Info) => ({
	dev: Number(info.dev),
	ino: Number(Option.getOrThrow(info.ino)),
});

const identity = ({ dev, ino }: { readonly dev: number; readonly ino: number }) => ({ dev, ino });

describe("dev and ino", () => {
	it.effect("live entries of every kind have distinct inodes on one device", () =>
		withVolume(({ sync }) =>
			Effect.sync(() => {
				const stats = ENTRIES.map((path) => sync.lstat(path));
				assert.strictEqual(new Set(stats.map((s) => s.ino)).size, ENTRIES.length);
				assert.strictEqual(new Set(stats.map((s) => s.dev)).size, 1);
			}),
		),
	);

	it.effect("the service, the view and both ports report the same numbers", () =>
		withVolume(({ sync, promises, volume }, fs) =>
			Effect.gen(function* () {
				for (const path of ENTRIES) {
					const literal = serviceIdentity(yield* fs.lstat(path));
					assert.deepStrictEqual(identity(volume.lstat(path) ?? assert.fail(path)), literal, path);
					assert.deepStrictEqual(identity(sync.lstat(path)), literal, path);
					assert.deepStrictEqual(identity(yield* Effect.promise(() => promises.lstat(path))), literal, path);
					const followed = serviceIdentity(yield* fs.stat(path));
					assert.deepStrictEqual(identity(sync.stat(path)), followed, path);
					assert.deepStrictEqual(identity(yield* Effect.promise(() => promises.stat(path))), followed, path);
				}
			}),
		),
	);

	it.effect("a link's lstat is its own entry, and its stat is the target's", () =>
		withVolume(({ sync }) =>
			Effect.sync(() => {
				assert.notStrictEqual(sync.lstat("/d/link").ino, sync.stat("/d/link").ino);
				assert.strictEqual(sync.stat("/d/link").ino, sync.lstat("/d/a.txt").ino);
			}),
		),
	);

	it.effect("a rename and a write keep the inode, and a hard link shares it", () =>
		withVolume(({ sync }, fs) =>
			Effect.gen(function* () {
				const before = sync.stat("/d/a.txt").ino;
				yield* fs.link("/d/a.txt", "/d/hard");
				assert.strictEqual(sync.stat("/d/hard").ino, before);
				yield* fs.rename("/d/a.txt", "/d/sub/moved.txt");
				yield* fs.writeFileString("/d/sub/moved.txt", "longer than before");
				assert.strictEqual(sync.stat("/d/sub/moved.txt").ino, before);
				// The surviving name still reaches the same entry.
				assert.strictEqual(sync.stat("/d/hard").ino, before);

				const directory = sync.stat("/d/sub").ino;
				yield* fs.rename("/d/sub", "/moved");
				assert.strictEqual(sync.stat("/moved").ino, directory);
			}),
		),
	);

	it.effect("a file replaced at its path gets the replacement's inode, and a removed inode is never reused", () =>
		withVolume(({ sync }, fs) =>
			Effect.gen(function* () {
				const original = sync.stat("/d/a.txt").ino;
				const replacement = sync.stat("/d/b.txt").ino;
				yield* fs.rename("/d/b.txt", "/d/a.txt");
				assert.strictEqual(sync.stat("/d/a.txt").ino, replacement);

				yield* fs.remove("/d/a.txt");
				yield* fs.writeFileString("/d/a.txt", "abc");
				assert.notInclude([original, replacement], sync.stat("/d/a.txt").ino);
			}),
		),
	);

	it.effect("an open handle's stat tells that its path now names another file", () =>
		withVolume(({ sync }, fs) =>
			Effect.scoped(
				Effect.gen(function* () {
					const file = yield* fs.open("/d/a.txt");
					assert.deepStrictEqual(identity(sync.stat("/d/a.txt")), serviceIdentity(yield* file.stat));
					yield* fs.rename("/d/b.txt", "/d/a.txt");
					assert.notStrictEqual(sync.stat("/d/a.txt").ino, serviceIdentity(yield* file.stat).ino);
				}),
			),
		),
	);
});
