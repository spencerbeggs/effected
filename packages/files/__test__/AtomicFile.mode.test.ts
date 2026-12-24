// `mode` on AtomicFile.write and AtomicFile.update: the bits the written file ends with, and that no byte is ever in a
// file with other bits.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { Path } from "effect";
import { Effect, Exit, FileSystem, PlatformError } from "effect";
import type { AtomicFileOptions, AtomicFileWriteError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/tokens.json";
const TEMP = /^\/work\/\.effected-[0-9a-z]+\.tmp$/;

const failure = (method: string, path: string, tag: "NotFound" | "PermissionDenied") =>
	PlatformError.systemError({ _tag: tag, module: "FileSystem", method, pathOrDescriptor: path });

const bitsOf = (path: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		return (yield* fs.stat(path)).mode & 0o7777;
	});

interface FirstWrite {
	readonly path: string;
	readonly bits: number;
	readonly size: number;
}

/**
 * Records what each opened file is at the moment its `writeAll` starts, over an `open` that lands with `narrowed(mode)`
 * bits, as a umask would leave it. A real write by an unprivileged process clears setuid and setgid, so this one does.
 */
const watching = (narrowed: (mode: number) => number = (mode) => mode) => {
	const writes: Array<FirstWrite> = [];
	const faults: MemoryFileSystemFaultsFactory = (base) => ({
		open: (path, options) =>
			Effect.map(
				base.open(path, {
					...options,
					...(options?.mode === undefined ? {} : { mode: narrowed(options.mode) }),
				}),
				(file) =>
					MemoryFileSystem.wrapFile(file, {
						writeAll: (bytes) =>
							Effect.gen(function* () {
								const before = yield* base.stat(path);
								writes.push({ path, bits: before.mode & 0o7777, size: Number(before.size) });
								yield* file.writeAll(bytes);
								yield* base.chmod(path, before.mode & 0o1777);
							}),
					}),
			),
	});
	return { writes, faults };
};

/** A link whose destination exists with loose bits. The tests that use it have `realPath` answer NotFound for it. */
const LEXICAL: MemoryFileSystemSeed = {
	"/other/landing.json": MemoryFileSystem.file("a much longer old content", { mode: 0o644 }),
	"/other/deep": MemoryFileSystem.directory(),
	"/work/alias": MemoryFileSystem.symlink("/other/deep"),
	[TARGET]: MemoryFileSystem.symlink("alias/../landing.json"),
};

describe("AtomicFile.write mode", () => {
	it.effect("a new file gets the mode", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { mode: 0o600 });
			assert.strictEqual(yield* bitsOf(TARGET), 0o600);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }))),
	);

	const existing: ReadonlyArray<readonly [string, AtomicFileOptions]> = [
		["followed", {}],
		['links: "replace"', { links: "replace" }],
		["confined", { confineTo: "/work" }],
	];
	for (const [label, options] of existing) {
		it.effect(`an existing 0644 file is rewritten with the mode: ${label}`, () =>
			Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", { ...options, mode: 0o600 });
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(TARGET), "new");
				assert.strictEqual(yield* bitsOf(TARGET), 0o600);
			}).pipe(
				Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.file("old", { mode: 0o644 }) })),
			),
		);
	}

	it.effect('links: "replace" gives the mode to the file that replaces a link, never to its destination', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace", mode: 0o600 });
			assert.strictEqual(yield* bitsOf(TARGET), 0o600);
			assert.strictEqual(yield* bitsOf("/outside.json"), 0o644);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/outside.json": MemoryFileSystem.file("outside", { mode: 0o644 }),
					[TARGET]: MemoryFileSystem.symlink("/outside.json"),
				}),
			),
		),
	);

	it.effect("without a mode an existing file keeps its bits", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.strictEqual(yield* bitsOf(TARGET), 0o640);
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.file("old", { mode: 0o640 }) })),
		),
	);

	it.effect("the temp is opened with the mode, not the existing file's", () => {
		const modes: Array<unknown> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { mode: 0o600 });
			assert.deepStrictEqual(modes, [0o600]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.file("old", { mode: 0o644 }) },
					{ spies: { open: (_path, options) => void modes.push(options?.mode) } },
				),
			),
		);
	});

	for (const [label, options] of existing) {
		it.effect(`the temp has the mode before its first byte, whatever open left it with: ${label}`, () => {
			const { writes, faults } = watching((mode) => mode & ~0o077);
			return Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", { ...options, mode: 0o660 });
				assert.strictEqual(writes.length, 1);
				assert.match(writes[0]?.path ?? "", TEMP);
				assert.strictEqual(writes[0]?.bits, 0o660);
				assert.strictEqual(writes[0]?.size, 0);
				assert.strictEqual(yield* bitsOf(TARGET), 0o660);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.file("old", { mode: 0o644 }) }, { faults }),
				),
			);
		});
	}

	it.effect("setuid and setgid bits survive the write that clears them", () => {
		const { faults } = watching();
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { mode: 0o6755 });
			assert.strictEqual(yield* bitsOf(TARGET), 0o6755);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }, { faults })));
	});

	it.effect("a chmod that fails before the write leaves the old file and no temp, and writes nothing", () => {
		const { writes, faults } = watching();
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { mode: 0o600 }));
			assert.strictEqual(error.operation, "chmod");
			assert.deepStrictEqual(writes, []);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(volume.readDirectory("/work"), ["tokens.json"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{
						faults: (base) => ({
							...faults(base),
							chmod: (path) => Effect.fail(failure("chmod", path, "PermissionDenied")),
						}),
					},
				),
			),
		);
	});

	describe("written through a link realPath cannot follow", () => {
		it.effect("a dangling link's new file has the mode before its first byte", () => {
			const { writes, faults } = watching((mode) => mode & ~0o077);
			return Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", { mode: 0o660 });
				assert.deepStrictEqual(writes, [{ path: TARGET, bits: 0o660, size: 0 }]);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/work/made.json"), "new");
				assert.strictEqual(volume.readLink(TARGET), "made.json");
				assert.strictEqual(yield* bitsOf("/work/made.json"), 0o660);
			}).pipe(
				Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.symlink("made.json") }, { faults })),
			);
		});

		it.effect("an existing 0644 destination is tightened while it is empty", () => {
			const { writes, faults } = watching();
			return Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", { mode: 0o600 });
				assert.deepStrictEqual(writes, [{ path: TARGET, bits: 0o600, size: 0 }]);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/other/landing.json"), "new");
				assert.strictEqual(yield* bitsOf("/other/landing.json"), 0o600);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(LEXICAL, {
						faults: (base) => ({
							...faults(base),
							realPath: (path) => (path === TARGET ? Effect.fail(failure("realPath", path, "NotFound")) : undefined),
						}),
					}),
				),
			);
		});

		it.effect("an existing destination whose bits cannot be set keeps its content and its bits", () => {
			const { writes, faults } = watching();
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { mode: 0o600 }));
				assert.strictEqual(error.operation, "write-through");
				assert.deepStrictEqual(writes, []);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/other/landing.json"), "a much longer old content");
				assert.strictEqual(yield* bitsOf("/other/landing.json"), 0o644);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(LEXICAL, {
						faults: (base) => ({
							...faults(base),
							realPath: (path) => (path === TARGET ? Effect.fail(failure("realPath", path, "NotFound")) : undefined),
							chmod: (path) => Effect.fail(failure("chmod", path, "PermissionDenied")),
						}),
					}),
				),
			);
		});

		it.effect("an existing destination that cannot be opened to be kept is not opened to be emptied", () => {
			const opened: Array<unknown> = [];
			return Effect.gen(function* () {
				const written = yield* Effect.exit(AtomicFile.write(TARGET, "new", { mode: 0o600 }));
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/other/landing.json"), "a much longer old content");
				assert.strictEqual(yield* bitsOf("/other/landing.json"), 0o644);
				assert.deepStrictEqual(opened, ["r+"]);
				assert.strictEqual((yield* Effect.flip(written)).operation, "write-through");
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(LEXICAL, {
						spies: { open: (_path, options) => void opened.push(options?.flag) },
						faults: {
							realPath: (path) => (path === TARGET ? Effect.fail(failure("realPath", path, "NotFound")) : undefined),
							// A file that its owner may write and not read answers like this.
							open: (path, options) =>
								options?.flag === "r+" ? Effect.fail(failure("open", path, "PermissionDenied")) : undefined,
						},
					}),
				),
			);
		});

		it.effect("a destination whose bits cannot be set gets no byte", () => {
			const { writes, faults } = watching();
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { mode: 0o600 }));
				assert.strictEqual(error.operation, "write-through");
				assert.deepStrictEqual(writes, []);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(
						{ [TARGET]: MemoryFileSystem.symlink("made.json") },
						{
							faults: (base) => ({
								...faults(base),
								chmod: (path) => Effect.fail(failure("chmod", path, "PermissionDenied")),
							}),
						},
					),
				),
			);
		});
	});

	const diesUntouched = (write: Effect.Effect<void, AtomicFileWriteError, FileSystem.FileSystem | Path.Path>) =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(write);
			assert.isTrue(Exit.hasDies(exit));
			assert.isFalse(Exit.hasFails(exit));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(volume.readDirectory("/work"), ["tokens.json"]);
		});
	for (const mode of [0o10000, -1, 1.5, Number.NaN, "600"]) {
		it.effect(`mode ${JSON.stringify(mode)} (${String(mode)}) is a defect, and nothing is written`, () =>
			diesUntouched(AtomicFile.write(TARGET, "new", { mode: mode as number })).pipe(
				Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old" })),
			),
		);
	}
});

describe("AtomicFile.update mode", () => {
	const LOOSE: MemoryFileSystemSeed = { [TARGET]: MemoryFileSystem.file("old", { mode: 0o644 }) };
	const append = (text: string) => Effect.succeed(`${text}+`);

	for (const [what, options, bits] of [
		["tightens an existing file", { mode: 0o600 }, 0o600],
		["tightens a confined one", { mode: 0o600, confineTo: "/work" }, 0o600],
		["unset, keeps the file's bits", {}, 0o644],
	] as const) {
		it.effect(what, () =>
			Effect.gen(function* () {
				yield* AtomicFile.update(TARGET, append, options);
				assert.strictEqual(yield* bitsOf(TARGET), bits);
				assert.strictEqual((yield* MemoryFileSystem.Volume).text(TARGET), "old+");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(LOOSE))),
		);
	}

	it.effect("mayCreate: a new file gets the mode", () =>
		Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, () => Effect.succeed("new"), { mayCreate: true, mode: 0o600 });
			assert.strictEqual(yield* bitsOf(TARGET), 0o600);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work": MemoryFileSystem.directory() }))),
	);

	it.effect("the temp has the mode before its first byte", () => {
		const { writes, faults } = watching((mode) => mode & 0o400);
		return Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, append, { mode: 0o600 });
			assert.lengthOf(writes, 1);
			assert.match(writes[0]?.path ?? "", TEMP);
			assert.strictEqual(writes[0]?.bits, 0o600);
			assert.strictEqual(yield* bitsOf(TARGET), 0o600);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(LOOSE, { faults })));
	});

	it.effect("a mode that is not permission bits is a defect before the lock is taken or the file read", () =>
		Effect.gen(function* () {
			let ran = false;
			const exit = yield* Effect.exit(
				AtomicFile.update(
					TARGET,
					(text) => {
						ran = true;
						return Effect.succeed(text);
					},
					{ mode: 0o10000 },
				),
			);
			assert.isTrue(Exit.hasDies(exit));
			assert.isFalse(ran);
			assert.deepStrictEqual((yield* MemoryFileSystem.Volume).readDirectory("/work"), ["tokens.json"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(LOOSE))),
	);
});
