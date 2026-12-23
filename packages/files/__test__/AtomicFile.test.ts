// AtomicFile.write over a real in-memory volume, with faults injected on the
// steps a crash can interrupt.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Exit, Fiber, FileSystem, Latch, Option, Path, PlatformError, Random } from "effect";
import type { AtomicFileWriteError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const DIR = "/work";
const TARGET = "/work/config.json";

const failure = (method: string, path: string, tag: "NotFound" | "PermissionDenied" | "Unknown" = "Unknown") =>
	PlatformError.systemError({ _tag: tag, module: "FileSystem", method, pathOrDescriptor: path });

/** The `.effected-*` entries in the target's directory: the temp files left behind. */
const temps = Effect.gen(function* () {
	const volume = yield* MemoryFileSystem.Volume;
	return (volume.readDirectory(DIR) ?? []).filter((name) => name.startsWith(".effected-"));
});

/** A chain `/work/l0 -> l1 -> ... -> l<count-1> -> missing`, relative like a real link. */
const linkChain = (count: number): MemoryFileSystemSeed => {
	const seed: Record<string, ReturnType<typeof MemoryFileSystem.symlink>> = {};
	for (let index = 0; index < count; index++) {
		seed[`/work/l${index}`] = MemoryFileSystem.symlink(index === count - 1 ? "missing" : `l${index + 1}`);
	}
	return seed;
};

/** Replaces `writeAll` on every file opened, leaving the rest of the file real. */
const withWriteAll =
	(writeAll: () => Effect.Effect<void, PlatformError.PlatformError>): MemoryFileSystemFaultsFactory =>
	(base) => ({
		open: (path, options) =>
			Effect.map(base.open(path, options), (file) => MemoryFileSystem.wrapFile(file, { writeAll })),
	});

describe("AtomicFile.write", () => {
	it.effect("creates an absent file", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new é");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new é");
			assert.deepStrictEqual(volume.readDirectory(DIR), ["config.json"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
	);

	it.effect("replaces an existing file with text", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new");
			assert.deepStrictEqual(volume.readDirectory(DIR), ["config.json"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "a much longer old content" }))),
	);

	it.effect("replaces an existing file with bytes, verbatim", () =>
		Effect.gen(function* () {
			const bytes = new Uint8Array([0, 255, 1, 254]);
			yield* AtomicFile.write(TARGET, bytes);
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(volume.bytes(TARGET), bytes);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old" }))),
	);

	it.effect("an empty string writes an empty file", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old" }))),
	);

	it.effect("a failed rename leaves the old file intact and removes the temp", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{ faults: { rename: (from) => Effect.fail(failure("rename", from, "PermissionDenied")) } },
				),
			),
		),
	);

	it.effect("a failed write leaves the old file intact and removes the temp", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{ faults: withWriteAll(() => Effect.fail(failure("writeAll", TARGET, "PermissionDenied"))) },
				),
			),
		),
	);

	it.effect("the temp is written and synced before the rename", () => {
		const calls: Array<string> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(calls, ["writeAll", "sync", "rename"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{
						faults: (base) => ({
							open: (path, options) =>
								Effect.map(base.open(path, options), (file) =>
									MemoryFileSystem.wrapFile(file, {
										writeAll: () => {
											calls.push("writeAll");
											return undefined;
										},
										sync: () => {
											calls.push("sync");
											return undefined;
										},
									}),
								),
							rename: () => {
								calls.push("rename");
								return undefined;
							},
						}),
					},
				),
			),
		);
	});

	it.effect("a symlinked target keeps the link and changes the file it points to", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(TARGET), "/elsewhere/real.json");
			assert.strictEqual(volume.text("/elsewhere/real.json"), "new");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/elsewhere/real.json": "old",
					[TARGET]: MemoryFileSystem.symlink("/elsewhere/real.json"),
				}),
			),
		),
	);

	it.effect("a dangling symlink creates the file it points to and keeps the link", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(TARGET), "../elsewhere/real.json");
			assert.strictEqual(volume.text("/elsewhere/real.json"), "new");
			assert.deepStrictEqual(volume.readDirectory("/elsewhere"), ["real.json"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/elsewhere": MemoryFileSystem.directory(),
					[TARGET]: MemoryFileSystem.symlink("../elsewhere/real.json"),
				}),
			),
		),
	);

	it.effect("a dangling chain of links is followed to its end", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write("/work/l0", "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/work/missing"), "new");
			assert.strictEqual(volume.readLink("/work/l0"), "l1");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(linkChain(3)))),
	);

	it.effect("a chain of links too long to follow fails with the filesystem's error", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/l0", "new"));
			assert.strictEqual(error.cause.reason._tag, "BadResource");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/work/missing"));
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(linkChain(45)))),
	);

	it.effect("a cycle of links fails with what realPath reports", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/a", "new"));
			assert.notStrictEqual(error.cause.reason._tag, "NotFound");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/work/a": MemoryFileSystem.symlink("b"),
					"/work/b": MemoryFileSystem.symlink("a"),
				}),
			),
		),
	);

	it.effect("a realPath failure other than NotFound propagates", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{ faults: { realPath: (path) => Effect.fail(failure("realPath", path, "PermissionDenied")) } },
				),
			),
		),
	);

	it.effect("a stat failure other than NotFound propagates and nothing is written", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{ faults: { stat: (path) => Effect.fail(failure("stat", path, "PermissionDenied")) } },
				),
			),
		),
	);

	for (const [label, mode] of [
		["0600", 0o600],
		["0755", 0o755],
	] as const) {
		it.effect(`an existing ${label} file stays ${label}`, () =>
			Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new");
				const fs = yield* FileSystem.FileSystem;
				assert.strictEqual((yield* fs.stat(TARGET)).mode & 0o7777, mode);
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.file("old", { mode }) }))),
		);
	}

	it.effect("the existing mode survives a umask that narrows open's mode", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(TARGET)).mode & 0o7777, 0o664);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.file("old", { mode: 0o664 }) },
					{
						faults: (base) => ({
							open: (path, options) =>
								base.open(path, {
									...options,
									...(options?.mode === undefined ? {} : { mode: options.mode & ~0o022 }),
								}),
						}),
					},
				),
			),
		),
	);

	it.effect("the temp is opened with the existing mode", () => {
		const opened: Array<{ readonly path: string; readonly flag: unknown; readonly mode: unknown }> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.strictEqual(opened.length, 1);
			assert.match(opened[0]?.path ?? "", /^\/work\/\.effected-[0-9a-z]+\.tmp$/);
			assert.strictEqual(opened[0]?.flag, "wx");
			assert.strictEqual(opened[0]?.mode, 0o600);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.file("old", { mode: 0o600 }) },
					{
						faults: {
							open: (path, options) => {
								opened.push({ path, flag: options?.flag, mode: options?.mode });
								return undefined;
							},
						},
					},
				),
			),
		);
	});

	it.effect("the temp of an absent file names no mode", () => {
		const options: Array<object | undefined> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			assert.deepStrictEqual(options, [{ flag: "wx" }]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [DIR]: MemoryFileSystem.directory() },
					{
						faults: {
							open: (_path, given) => {
								options.push(given);
								return undefined;
							},
						},
					},
				),
			),
		);
	});

	it.effect("a 255-byte basename succeeds", () => {
		const name = "a".repeat(255);
		const long = `${DIR}/${name}`;
		return Effect.gen(function* () {
			yield* AtomicFile.write(long, "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(long), "new");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [long]: "old" },
					{
						// memfs has no name limit of its own, so this stands in for the host's ENAMETOOLONG.
						faults: {
							open: (path) =>
								(path.split("/").pop() ?? "").length > 255 ? Effect.fail(failure("open", path)) : undefined,
						},
					},
				),
			),
		);
	});

	it.effect("interruption during the write leaves the old file and no temp", () =>
		Effect.gen(function* () {
			const entered = yield* Latch.make();
			const held = yield* Latch.make();
			const layer = MemoryFileSystem.layerWithPath(
				{ [TARGET]: "old" },
				{ faults: withWriteAll(() => Effect.andThen(entered.open, held.await)) },
			);
			yield* Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(AtomicFile.write(TARGET, "new"));
				yield* entered.await;
				assert.strictEqual((yield* temps).length, 1, "the temp exists while the write is held");
				yield* Fiber.interrupt(fiber);
				const exit = yield* Fiber.await(fiber);
				assert.isTrue(Exit.hasInterrupts(exit));
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(TARGET), "old");
				assert.deepStrictEqual(yield* temps, []);
			}).pipe(Effect.provide(layer));
		}),
	);

	it.effect("interruption while the temp is being opened still removes the temp", () =>
		Effect.gen(function* () {
			const entered = yield* Latch.make();
			const held = yield* Latch.make();
			// The temp exists on the volume by the time open is held, as after the host's open returns.
			const layer = MemoryFileSystem.layerWithPath(
				{ [TARGET]: "old" },
				{
					faults: (base) => ({
						open: (path, options) =>
							base.open(path, options).pipe(Effect.tap(() => Effect.andThen(entered.open, held.await))),
					}),
				},
			);
			yield* Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(AtomicFile.write(TARGET, "new"));
				yield* entered.await;
				assert.strictEqual((yield* temps).length, 1, "the temp exists while open is held");
				const interrupting = yield* Effect.forkChild(Fiber.interrupt(fiber));
				yield* Effect.yieldNow;
				yield* held.open;
				yield* Fiber.join(interrupting);
				assert.isTrue(Exit.hasInterrupts(yield* Fiber.await(fiber)));
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(TARGET), "old");
				assert.deepStrictEqual(yield* temps, []);
			}).pipe(Effect.provide(layer));
		}),
	);

	it.effect("a temp name collision fails and leaves the other writer's file alone", () =>
		Effect.gen(function* () {
			const suffix = yield* Random.nextIntBetween(0, 0x7fffffff).pipe(Random.withSeed("collide"));
			const taken = `${DIR}/.effected-${suffix.toString(36)}.tmp`;
			yield* Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.write(TARGET, "new").pipe(Random.withSeed("collide")));
				assert.strictEqual(error.cause.reason._tag, "AlreadyExists");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(TARGET), "old");
				assert.strictEqual(volume.text(taken), "the other writer's");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old", [taken]: "the other writer's" })));
		}),
	);

	it.effect("a dangling link through a symlinked parent lands at the kernel's destination", () =>
		Effect.gen(function* () {
			const link = "/work/sub/alias/dl";
			yield* AtomicFile.write(link, "new");
			const fs = yield* FileSystem.FileSystem;
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/work/other/landing.txt"), "new");
			assert.isFalse(volume.has("/work/sub/landing.txt"));
			assert.strictEqual(yield* fs.realPath(link), "/work/other/landing.txt");
			assert.strictEqual(yield* fs.readFileString(link), "new");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/work/sub": MemoryFileSystem.directory(),
					"/work/sub/alias": MemoryFileSystem.symlink("/work/other/deep"),
					"/work/other/deep/dl": MemoryFileSystem.symlink("../landing.txt"),
				}),
			),
		),
	);

	it.effect("a dangling link with a symlink before .. lands at the kernel's destination", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const fs = yield* FileSystem.FileSystem;
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/other/landing.txt"), "new");
			assert.isFalse(volume.has("/work/landing.txt"), "a lexical alias/.. would land here");
			assert.strictEqual(volume.readLink(TARGET), "alias/../landing.txt");
			assert.strictEqual(yield* fs.readFileString(TARGET), "new");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/other/deep": MemoryFileSystem.directory(),
					"/work/alias": MemoryFileSystem.symlink("/other/deep"),
					[TARGET]: MemoryFileSystem.symlink("alias/../landing.txt"),
				}),
			),
		),
	);

	it.effect("a dangling link into an absent directory fails and creates nothing", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "NotFound");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(TARGET), "absent/landing.txt");
			assert.isFalse(volume.has("/work/absent"));
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.symlink("absent/landing.txt") })),
		),
	);

	it.effect("a link realPath cannot follow is written through, replacing the content and keeping the link", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/other/landing.txt"), "new");
			assert.isFalse(volume.has("/work/landing.txt"));
			assert.strictEqual(volume.readLink(TARGET), "alias/../landing.txt");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{
						"/other/landing.txt": "a much longer old content",
						"/other/deep": MemoryFileSystem.directory(),
						"/work/alias": MemoryFileSystem.symlink("/other/deep"),
						[TARGET]: MemoryFileSystem.symlink("alias/../landing.txt"),
					},
					{
						// Stands in for a realPath that applies link text lexically; memfs follows the link. The rename fault proves
						// that no temp path ran.
						faults: {
							realPath: (path) => (path === TARGET ? Effect.fail(failure("realPath", path, "NotFound")) : undefined),
							rename: (from) => Effect.fail(failure("rename", from)),
						},
					},
				),
			),
		),
	);

	it.effect("a dangling link's write failure surfaces as the error", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.method, "writeFile");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/work/made.txt"));
			assert.strictEqual(volume.readLink(TARGET), "made.txt");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.symlink("made.txt") },
					{ faults: { writeFile: (path) => Effect.fail(failure("writeFile", path, "PermissionDenied")) } },
				),
			),
		),
	);

	// memfs never enforces modes and its `access` checks existence only, so the refusal is driven by an `access` fault
	// that denies a writable check on the target. The real-disk behaviour is in the wave report.
	it.effect("a target the caller may not write is refused before any temp is created", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.method, "access");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(TARGET)).mode & 0o7777, 0o444);
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.file("old", { mode: 0o444 }) },
					{
						faults: {
							access: (path, options) =>
								options?.writable === true && path === TARGET
									? Effect.fail(failure("access", path, "PermissionDenied"))
									: undefined,
						},
					},
				),
			),
		),
	);

	it.effect("a writable target succeeds, and an absent target is not access-checked", () =>
		Effect.gen(function* () {
			const checked: Array<string> = [];
			yield* AtomicFile.write(TARGET, "new").pipe(
				Effect.provideService(FileSystem.FileSystem, {
					...(yield* FileSystem.FileSystem),
					access: (path: string, options?: { readonly writable?: boolean | undefined }) => {
						checked.push(`${path}:${options?.writable === true}`);
						return Effect.void;
					},
				}),
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new");
			assert.deepStrictEqual(checked, [`${TARGET}:true`]);
			yield* AtomicFile.write("/work/fresh.json", "x");
			assert.strictEqual(volume.text("/work/fresh.json"), "x");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old" }))),
	);

	it.effect("a target that is a directory fails and removes the temp", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/dir", "new"));
			assert.strictEqual(error._tag, "AtomicFileWriteError");
			assert.strictEqual(error.operation, "rename");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isTrue(volume.isDirectory("/work/dir"));
			assert.strictEqual(volume.text("/work/dir/inner.txt"), "keep");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/work/dir/inner.txt": "keep" }))),
	);

	it.effect("an absent parent directory fails and is not created", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/absent/config.json", "new"));
			assert.strictEqual(error.operation, "open");
			assert.strictEqual(error.cause.reason._tag, "NotFound");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/work/absent"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
	);
});

/** A target link planted in the checkout, pointing at a file outside it. */
const OUTSIDE = "/outside/secret.txt";

/** The `.effected-*` entries in `dir`. */
const tempsIn = (dir: string) =>
	Effect.gen(function* () {
		const volume = yield* MemoryFileSystem.Volume;
		return (volume.readDirectory(dir) ?? []).filter((name) => name.startsWith(".effected-"));
	});

describe("AtomicFile.write links option", () => {
	// The issue's table, one row per planted shape and mode.
	for (const links of [undefined, "follow"] as const) {
		const label = links === undefined ? "the default" : `links: "follow"`;
		const options = links === undefined ? undefined : { links };

		it.effect(`${label}: a link to an existing outside file overwrites it and keeps the link`, () =>
			Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", options);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(OUTSIDE), "new");
				assert.strictEqual(volume.readLink(TARGET), OUTSIDE);
				assert.deepStrictEqual(yield* tempsIn(DIR), []);
				assert.deepStrictEqual(yield* tempsIn("/outside"), []);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({ [OUTSIDE]: "outside", [TARGET]: MemoryFileSystem.symlink(OUTSIDE) }),
				),
			),
		);

		it.effect(`${label}: a dangling link creates the file it points to and keeps the link`, () =>
			Effect.gen(function* () {
				yield* AtomicFile.write(TARGET, "new", options);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(OUTSIDE), "new");
				assert.strictEqual(volume.readLink(TARGET), OUTSIDE);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({
						"/outside": MemoryFileSystem.directory(),
						[TARGET]: MemoryFileSystem.symlink(OUTSIDE),
					}),
				),
			),
		);
	}

	it.effect('links: "replace": a link to an existing outside file is replaced and the outside file is untouched', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), "outside");
			assert.strictEqual(volume.lstat(TARGET)?.kind, "file");
			assert.isUndefined(volume.readLink(TARGET));
			assert.strictEqual(volume.text(TARGET), "new");
			assert.deepStrictEqual(volume.readDirectory(DIR), ["config.json"]);
			assert.deepStrictEqual(volume.readDirectory("/outside"), ["secret.txt"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({ [OUTSIDE]: "outside", [TARGET]: MemoryFileSystem.symlink(OUTSIDE) }),
			),
		),
	);

	it.effect('links: "replace": a dangling link is replaced and nothing is created at its destination', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has(OUTSIDE));
			assert.deepStrictEqual(volume.readDirectory("/outside"), []);
			assert.strictEqual(volume.lstat(TARGET)?.kind, "file");
			assert.strictEqual(volume.text(TARGET), "new");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/outside": MemoryFileSystem.directory(),
					[TARGET]: MemoryFileSystem.symlink(OUTSIDE),
				}),
			),
		),
	);

	it.effect('links: "replace": a dangling link into an absent directory is replaced, where "follow" fails', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/work/absent"));
			assert.strictEqual(volume.text(TARGET), "new");
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.symlink("absent/landing.txt") })),
		),
	);

	it.effect('links: "replace": the temp is opened beside the link, never beside its destination', () => {
		const opened: Array<{ readonly path: string; readonly flag: unknown; readonly mode: unknown }> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			assert.strictEqual(opened.length, 1);
			assert.match(opened[0]?.path ?? "", /^\/work\/\.effected-[0-9a-z]+\.tmp$/);
			assert.strictEqual(opened[0]?.flag, "wx");
			// A link has no mode of its own worth keeping, and the outside file's is not consulted.
			assert.isUndefined(opened[0]?.mode);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [OUTSIDE]: MemoryFileSystem.file("outside", { mode: 0o600 }), [TARGET]: MemoryFileSystem.symlink(OUTSIDE) },
					{
						faults: {
							open: (path, options) => {
								opened.push({ path, flag: options?.flag, mode: options?.mode });
								return undefined;
							},
						},
					},
				),
			),
		);
	});

	it.effect('links: "replace": the outside file\'s mode does not reach the new file', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const fs = yield* FileSystem.FileSystem;
			assert.notStrictEqual((yield* fs.lstat(TARGET)).mode & 0o7777, 0o4711);
			assert.strictEqual((yield* fs.stat(OUTSIDE)).mode & 0o7777, 0o4711);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					[OUTSIDE]: MemoryFileSystem.file("outside", { mode: 0o4711 }),
					[TARGET]: MemoryFileSystem.symlink(OUTSIDE),
				}),
			),
		),
	);

	it.effect('links: "replace": a read-only outside file does not block replacing the link', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new");
			assert.strictEqual(volume.text(OUTSIDE), "outside");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [OUTSIDE]: "outside", [TARGET]: MemoryFileSystem.symlink(OUTSIDE) },
					{
						faults: {
							// Denies a writable check through the link or on the outside file itself.
							access: (path, options) =>
								options?.writable === true ? Effect.fail(failure("access", path, "PermissionDenied")) : undefined,
						},
					},
				),
			),
		),
	);

	it.effect('links: "replace": a regular file keeps its mode', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(TARGET)).mode & 0o7777, 0o640);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new");
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: MemoryFileSystem.file("old", { mode: 0o640 }) })),
		),
	);

	it.effect('links: "replace": a regular file the caller may not write is still refused', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { links: "replace" }));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.method, "access");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{
						faults: {
							access: (path, options) =>
								options?.writable === true ? Effect.fail(failure("access", path, "PermissionDenied")) : undefined,
						},
					},
				),
			),
		),
	);

	it.effect('links: "replace": an absent target is created', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "new");
			assert.deepStrictEqual(volume.readDirectory(DIR), ["config.json"]);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
	);

	it.effect('links: "replace": only the first link of a chain is replaced', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write("/work/l0", "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/work/l0"), "new");
			assert.strictEqual(volume.readLink("/work/l1"), "l2");
			assert.isFalse(volume.has("/work/missing"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(linkChain(3)))),
	);

	it.effect('links: "replace": a link in a cycle is replaced, not resolved', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write("/work/a", "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/work/a"), "new");
			assert.strictEqual(volume.readLink("/work/b"), "a");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/work/a": MemoryFileSystem.symlink("b"),
					"/work/b": MemoryFileSystem.symlink("a"),
				}),
			),
		),
	);

	it.effect('links: "replace": a symlinked parent directory is still traversed', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write("/work/alias/config.json", "new", { links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/outside/deep/config.json"), "new");
			assert.strictEqual(volume.readLink("/work/alias"), "/outside/deep");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/outside/deep": MemoryFileSystem.directory(),
					"/work/alias": MemoryFileSystem.symlink("/outside/deep"),
				}),
			),
		),
	);

	it.effect('links: "replace": a failed rename keeps the link and its destination and removes the temp', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { links: "replace" }));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(TARGET), OUTSIDE);
			assert.strictEqual(volume.text(OUTSIDE), "outside");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [OUTSIDE]: "outside", [TARGET]: MemoryFileSystem.symlink(OUTSIDE) },
					{ faults: { rename: (from) => Effect.fail(failure("rename", from, "PermissionDenied")) } },
				),
			),
		),
	);

	it.effect('links: "replace": an lstat failure other than NotFound propagates and nothing is written', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { links: "replace" }));
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.method, "lstat");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "old" },
					{ faults: { lstat: (path) => Effect.fail(failure("lstat", path, "PermissionDenied")) } },
				),
			),
		),
	);

	it.effect('links: "replace" never reads the link through realPath or stat', () => {
		const called: Array<string> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.write(TARGET, "new", { links: "replace" });
			assert.deepStrictEqual(
				called.filter((method) => method !== "lstat"),
				[],
			);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [OUTSIDE]: "outside", [TARGET]: MemoryFileSystem.symlink(OUTSIDE) },
					{
						faults: {
							lstat: () => {
								called.push("lstat");
								return undefined;
							},
							realPath: () => {
								called.push("realPath");
								return undefined;
							},
							stat: () => {
								called.push("stat");
								return undefined;
							},
							readLink: () => {
								called.push("readLink");
								return undefined;
							},
						},
					},
				),
			),
		);
	});

	it.effect("an unknown links value is a defect, and nothing is written", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				AtomicFile.write(TARGET, "new", { links: "nofollow" } as unknown as { readonly links: "replace" }),
			);
			if (Exit.isFailure(exit)) {
				assert.isTrue(Exit.hasDies(exit));
				assert.isFalse(Exit.hasFails(exit));
			} else {
				assert.fail("expected a defect, but the write succeeded");
			}
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "old");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: "old" }))),
	);
});

describe("AtomicFile.write confineTo option", () => {
	const ROOT = "/root";
	const NESTED = "/root/sub/config.json";
	const ESCAPE = "/outside/secret.json";

	/** The `.effected-*` entries left in `dir`. */
	const tempsIn = (dir: string) =>
		Effect.gen(function* () {
			const volume = yield* MemoryFileSystem.Volume;
			return (volume.readDirectory(dir) ?? []).filter((name) => name.startsWith(".effected-"));
		});

	/** Asserts a confinement refusal: the confine step, its cause PermissionDenied from AtomicFile itself. */
	const assertRefused = (error: AtomicFileWriteError) => {
		assert.strictEqual(error._tag, "AtomicFileWriteError");
		assert.strictEqual(error.operation, "confine");
		assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
		if (error.cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
		assert.strictEqual(error.cause.reason.module, "AtomicFile");
		assert.strictEqual(error.cause.reason.method, "write");
	};

	/** Once the temp has been opened (after planning), runs `swap` against the unfaulted filesystem. */
	const swapAfterTempOpen =
		(
			swap: (fs: FileSystem.FileSystem) => Effect.Effect<void, PlatformError.PlatformError>,
		): MemoryFileSystemFaultsFactory =>
		(base) => ({
			open: (path, options) =>
				path.includes(".effected-") ? Effect.tap(base.open(path, options), () => swap(base)) : undefined,
		});

	it.effect("creates and replaces files inside the root", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(NESTED, "new", { confineTo: ROOT });
			yield* AtomicFile.write("/root/top.json", "top", { confineTo: ROOT });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(NESTED), "new");
			assert.strictEqual(volume.text("/root/top.json"), "top");
			assert.deepStrictEqual(yield* tempsIn("/root/sub"), []);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [NESTED]: "old" }))),
	);

	it.effect("a target given through a symlinked root is written at the root's real path", () =>
		Effect.gen(function* () {
			yield* AtomicFile.write("/alias/sub/config.json", "new", { confineTo: "/alias" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(NESTED), "new");
			assert.strictEqual(volume.readLink("/alias"), ROOT);
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ [NESTED]: "old", "/alias": MemoryFileSystem.symlink(ROOT) })),
		),
	);

	it.effect("a link at the target is refused and neither it nor its destination changes", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(NESTED), ESCAPE);
			assert.strictEqual(volume.text(ESCAPE), "secret");
			assert.deepStrictEqual(yield* tempsIn("/root/sub"), []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({ [ESCAPE]: "secret", [NESTED]: MemoryFileSystem.symlink(ESCAPE) }),
			),
		),
	);

	it.effect('with links: "replace", a link at the target is replaced and its destination is untouched', () =>
		Effect.gen(function* () {
			yield* AtomicFile.write(NESTED, "new", { confineTo: ROOT, links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isUndefined(volume.readLink(NESTED));
			assert.strictEqual(volume.text(NESTED), "new");
			assert.strictEqual(volume.text(ESCAPE), "secret");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({ [ESCAPE]: "secret", [NESTED]: MemoryFileSystem.symlink(ESCAPE) }),
			),
		),
	);

	it.effect("a symlinked directory below the root is refused before any temp", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/outside/config.json"), "secret");
			assert.deepStrictEqual(yield* tempsIn("/outside"), []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/outside/config.json": "secret",
					[ROOT]: MemoryFileSystem.directory(),
					"/root/sub": MemoryFileSystem.symlink("/outside"),
				}),
			),
		),
	);

	it.effect("a link swapped in at a parent after planning is caught before the rename", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink("/root/sub"), "/outside");
			assert.strictEqual(volume.text("/outside/config.json"), "secret");
			assert.deepStrictEqual(yield* tempsIn("/outside"), []);
			assert.strictEqual(volume.text("/root/moved/config.json"), "old");
			// The removal by path leads through the new link and finds nothing, so the temp stays in the moved directory.
			assert.strictEqual((yield* tempsIn("/root/moved")).length, 1);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [NESTED]: "old", "/outside/config.json": "secret" },
					{
						faults: swapAfterTempOpen((fs) =>
							Effect.andThen(fs.rename("/root/sub", "/root/moved"), fs.symlink("/outside", "/root/sub")),
						),
					},
				),
			),
		),
	);

	it.effect("a link swapped in at a parent before the temp's open is caught by the check ahead of it", () => {
		let tempOpens = 0;
		return Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(tempOpens, 0);
			assert.strictEqual(volume.text("/outside/config.json"), "secret");
			assert.deepStrictEqual(yield* tempsIn("/outside"), []);
			assert.strictEqual(volume.text("/root/moved/config.json"), "old");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [NESTED]: "old", "/outside/config.json": "secret" },
					{
						// The access check is the last path call before the pre-open check.
						faults: (base) => ({
							access: (path, options) =>
								Effect.andThen(
									base.access(path, options),
									Effect.andThen(base.rename("/root/sub", "/root/moved"), base.symlink("/outside", "/root/sub")),
								),
							open: (path, options) =>
								path.includes(".effected-")
									? Effect.andThen(
											Effect.sync(() => {
												tempOpens++;
											}),
											base.open(path, options),
										)
									: undefined,
						}),
					},
				),
			),
		);
	});

	it.effect("a temp the open creates through a parent swapped in after the last check is removed on refusal", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			// The open followed the new link, so the temp landed outside the root; the refusal removes it there.
			assert.deepStrictEqual(yield* tempsIn("/outside"), []);
			assert.strictEqual(volume.text("/outside/config.json"), "secret");
			assert.deepStrictEqual(yield* tempsIn("/root/moved"), []);
			assert.strictEqual(volume.text("/root/moved/config.json"), "old");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [NESTED]: "old", "/outside/config.json": "secret" },
					{
						faults: (base) => ({
							open: (path, options) =>
								path.includes(".effected-")
									? Effect.andThen(
											Effect.andThen(base.rename("/root/sub", "/root/moved"), base.symlink("/outside", "/root/sub")),
											base.open(path, options),
										)
									: undefined,
						}),
					},
				),
			),
		),
	);

	it.effect("a link swapped in at the target after planning is caught before the rename", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(NESTED), ESCAPE);
			assert.strictEqual(volume.text(ESCAPE), "secret");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [NESTED]: "old", [ESCAPE]: "secret" },
					{ faults: swapAfterTempOpen((fs) => Effect.andThen(fs.remove(NESTED), fs.symlink(ESCAPE, NESTED))) },
				),
			),
		),
	);

	it.effect("a link swapped in at the target between the chmod and the rename is caught", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.readLink(NESTED), ESCAPE);
			assert.strictEqual(volume.text(ESCAPE), "secret");
			// The directory did not move, so the refusal removes the temp.
			assert.deepStrictEqual(yield* tempsIn("/root/sub"), []);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [NESTED]: "old", [ESCAPE]: "secret" },
					{
						faults: (base) => ({
							chmod: (path, mode) =>
								Effect.andThen(
									base.chmod(path, mode),
									Effect.andThen(base.remove(NESTED), base.symlink(ESCAPE, NESTED)),
								),
						}),
					},
				),
			),
		),
	);

	it.effect("a link swapped in above the root after planning is caught before the rename", () =>
		Effect.gen(function* () {
			assertRefused(yield* Effect.flip(AtomicFile.write("/top/root/config.json", "new", { confineTo: "/top/root" })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/outside/root/config.json"), "secret");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ "/top/root/config.json": "old", "/outside/root/config.json": "secret" },
					{
						faults: swapAfterTempOpen((fs) =>
							Effect.andThen(fs.rename("/top", "/moved"), fs.symlink("/outside", "/top")),
						),
					},
				),
			),
		),
	);

	for (const [label, target] of [
		["a .. escape", "/root/../outside/secret.json"],
		["an absolute path outside", ESCAPE],
		["a sibling sharing the root's prefix", "/rootling/secret.json"],
		["the root itself", ROOT],
	] as const) {
		it.effect(`${label} is refused and nothing is written`, () =>
			Effect.gen(function* () {
				assertRefused(yield* Effect.flip(AtomicFile.write(target, "new", { confineTo: ROOT })));
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(ESCAPE), "secret");
				assert.deepStrictEqual(yield* tempsIn("/outside"), []);
				assert.deepStrictEqual(yield* tempsIn("/rootling"), []);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({
						[ESCAPE]: "secret",
						[ROOT]: MemoryFileSystem.directory(),
						"/rootling": MemoryFileSystem.directory(),
					}),
				),
			),
		);
	}

	it.effect("an absent parent below the root fails NotFound and is not created", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/root/missing/config.json", "new", { confineTo: ROOT }));
			assert.strictEqual(error.cause.reason._tag, "NotFound");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/root/missing"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [ROOT]: MemoryFileSystem.directory() }))),
	);

	it.effect('links: "follow" with confineTo is a defect, and nothing is written', () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(AtomicFile.write(NESTED, "new", { confineTo: ROOT, links: "follow" }));
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit) && !Exit.hasFails(exit));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(NESTED), "old");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [NESTED]: "old" }))),
	);
});

describe("AtomicFile.checkConfined", () => {
	const ROOT = "/root";
	const NESTED = "/root/sub/config.json";
	const ESCAPE = "/outside/secret.json";
	const seed: MemoryFileSystemSeed = {
		[ESCAPE]: "secret",
		[ROOT]: MemoryFileSystem.directory(),
		"/rootling": MemoryFileSystem.directory(),
		"/root/sub/old.json": "old",
		"/root/linked.json": MemoryFileSystem.symlink(ESCAPE),
		"/root/inner/real.json": "inner",
		"/root/alias": MemoryFileSystem.symlink("/root/inner"),
		"/root/escape": MemoryFileSystem.symlink("/outside"),
		"/root/moved/config.json": "moved",
	};
	/** `/root/moved`'s realPath answers a directory outside the root, as a link swapped in above it would. */
	const layer = MemoryFileSystem.layerWithPath(seed, {
		faults: () => ({
			realPath: (path) => (path === "/root/moved" ? Effect.succeed("/outside") : undefined),
		}),
	});

	// Every refusal, run through the check and the write: the reason is data on one side and the write's
	// PermissionDenied description on the other, and the two never diverge.
	for (const [label, target, reason, path] of [
		["a .. escape", "/root/../outside/secret.json", "outside", "/root/../outside/secret.json"],
		["an absolute path outside", ESCAPE, "outside", ESCAPE],
		["a sibling sharing the root's prefix", "/rootling/secret.json", "outside", "/rootling/secret.json"],
		["the root itself", ROOT, "outside", ROOT],
		["a link at the target", "/root/linked.json", "linked-target", "/root/linked.json"],
		["a link below the root that stays inside it", "/root/alias/real.json", "linked-directory", "/root/alias"],
		["a link below the root that leaves it", "/root/escape/secret.json", "linked-directory", "/root/escape"],
		["a directory resolving elsewhere", "/root/moved/config.json", "resolved-elsewhere", "/root/moved"],
	] as const) {
		it.effect(`${label}: the check and the write refuse alike`, () =>
			Effect.gen(function* () {
				const verdict = yield* AtomicFile.checkConfined(target, { confineTo: ROOT });
				if (verdict._tag !== "Refused") return assert.fail(`expected a refusal, got ${verdict._tag}`);
				assert.strictEqual(verdict.reason, reason);
				assert.strictEqual(verdict.path, path);
				assert.strictEqual(verdict.root, ROOT);
				const error = yield* Effect.flip(AtomicFile.write(target, "new", { confineTo: ROOT }));
				if (error.cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
				assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(error.cause.reason.module, "AtomicFile");
				assert.strictEqual(error.cause.reason.description, verdict.description);
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(ESCAPE), "secret");
				assert.strictEqual(volume.text("/root/inner/real.json"), "inner");
				assert.strictEqual(volume.text("/root/moved/config.json"), "moved");
			}).pipe(Effect.provide(layer)),
		);
	}

	// Where a refusing entry leads: its realPath, read once after the verdict. Absent for "outside", and absent (not an
	// error) when the entry does not resolve.
	const leads: MemoryFileSystemSeed = {
		...seed,
		"/root/dangling": MemoryFileSystem.symlink("/nowhere"),
		"/root/dangling.json": MemoryFileSystem.symlink("/nowhere.json"),
		"/root/denied": MemoryFileSystem.symlink("/root/inner"),
	};
	const leadsLayer = MemoryFileSystem.layerWithPath(leads, {
		faults: () => ({
			realPath: (path) =>
				path === "/root/moved"
					? Effect.succeed("/outside")
					: path === "/root/denied"
						? Effect.fail(failure("realPath", path, "PermissionDenied"))
						: undefined,
		}),
	});
	for (const [label, target, reason, leadsTo] of [
		["a link at the target leaving the root", "/root/linked.json", "linked-target", ESCAPE],
		["a directory link staying inside the root", "/root/alias/real.json", "linked-directory", "/root/inner"],
		["a directory link leaving the root", "/root/escape/secret.json", "linked-directory", "/outside"],
		["a directory resolving elsewhere", "/root/moved/config.json", "resolved-elsewhere", "/outside"],
		["a dangling link at the target", "/root/dangling.json", "linked-target", undefined],
		["a dangling directory link", "/root/dangling/x.json", "linked-directory", undefined],
		["a directory link realPath refuses", "/root/denied/real.json", "linked-directory", undefined],
		["a target outside the root", ESCAPE, "outside", undefined],
	] as const) {
		it.effect(`${label}: target is ${leadsTo ?? "absent"}`, () =>
			Effect.gen(function* () {
				const verdict = yield* AtomicFile.checkConfined(target, { confineTo: ROOT });
				if (verdict._tag !== "Refused") return assert.fail(`expected a refusal, got ${verdict._tag}`);
				assert.strictEqual(verdict.reason, reason);
				if (leadsTo === undefined) assert.isFalse("target" in verdict);
				else assert.strictEqual(verdict.target, leadsTo);
			}).pipe(Effect.provide(leadsLayer)),
		);
	}

	// Where the whole target leads: one realPath of the target after the verdict, every link on the way followed. Absent
	// (not an error) when the target does not resolve.
	for (const [label, target, reason, resolvesTo] of [
		["a link at the target leaving the root", "/root/linked.json", "linked-target", ESCAPE],
		["a directory link staying inside the root", "/root/alias/real.json", "linked-directory", "/root/inner/real.json"],
		["a directory link leaving the root", "/root/escape/secret.json", "linked-directory", ESCAPE],
		["a .. escape", "/root/../outside/secret.json", "outside", ESCAPE],
		["the root itself", ROOT, "outside", ROOT],
		["an absent file below a directory link", "/root/alias/missing.json", "linked-directory", undefined],
		["a dangling link at the target", "/root/dangling.json", "linked-target", undefined],
		["a dangling directory link", "/root/dangling/x.json", "linked-directory", undefined],
	] as const) {
		it.effect(`${label}: resolved is ${resolvesTo ?? "absent"}`, () =>
			Effect.gen(function* () {
				const verdict = yield* AtomicFile.checkConfined(target, { confineTo: ROOT });
				if (verdict._tag !== "Refused") return assert.fail(`expected a refusal, got ${verdict._tag}`);
				assert.strictEqual(verdict.reason, reason);
				if (resolvesTo === undefined) assert.isFalse("resolved" in verdict);
				else assert.strictEqual(verdict.resolved, resolvesTo);
			}).pipe(Effect.provide(leadsLayer)),
		);
	}

	// #1472: target is the first linked directory's real path only. Here it leads inside the root, but an entry below it
	// is itself a link leaving the root, so target plus the remainder looks inside while the file is outside.
	it.effect("a link under a link: target is the first link's destination, resolved is where the file is", () =>
		Effect.gen(function* () {
			const verdict = yield* AtomicFile.checkConfined("/root/d1/sub/file.json", { confineTo: ROOT });
			if (verdict._tag !== "Refused") return assert.fail(`expected a refusal, got ${verdict._tag}`);
			assert.strictEqual(verdict.reason, "linked-directory");
			assert.strictEqual(verdict.path, "/root/d1");
			assert.strictEqual(verdict.root, ROOT);
			assert.strictEqual(verdict.target, "/root/X");
			assert.strictEqual(verdict.resolved, "/outside/file.json");
			// The lexical join a caller might try lands inside the root; the real file does not.
			const path = yield* Path.Path;
			const lexical = path.join(verdict.target ?? "", "sub/file.json");
			assert.isFalse(path.relative(verdict.root, lexical).startsWith(".."));
			assert.isTrue(path.relative(verdict.root, verdict.resolved ?? "").startsWith(".."));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/outside/file.json": "outside",
					"/root/X/sub": MemoryFileSystem.symlink("/outside"),
					"/root/d1": MemoryFileSystem.symlink("/root/X"),
				}),
			),
		),
	);

	it.effect("a refusal through a symlinked root reports the root's real path and the entry under it", () =>
		Effect.gen(function* () {
			const verdict = yield* AtomicFile.checkConfined("/alias/escape/secret.json", { confineTo: "/alias" });
			if (verdict._tag !== "Refused") return assert.fail(`expected a refusal, got ${verdict._tag}`);
			assert.strictEqual(verdict.root, ROOT);
			assert.strictEqual(verdict.path, "/root/escape");
			assert.strictEqual(verdict.resolved, ESCAPE);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ ...seed, "/alias": MemoryFileSystem.symlink(ROOT) }))),
	);

	it.effect("a refused write resolves only the target, once, for linkLeads: never target or resolved", () => {
		const resolved: Array<string> = [];
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/root/alias/real.json", "new", { confineTo: ROOT }));
			// The check itself resolves no entry; the one realPath of the target is linkLeads', made after the verdict.
			assert.deepStrictEqual(resolved, [ROOT, "/root/alias/real.json"]);
			assert.deepStrictEqual(error.linkLeads, Option.some("inside"));
			resolved.length = 0;
			yield* AtomicFile.checkConfined("/root/alias/real.json", { confineTo: ROOT });
			assert.deepStrictEqual(resolved, [ROOT, "/root/alias", "/root/alias/real.json"]);
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath(seed, { spies: { realPath: (path) => void resolved.push(path) } })),
		);
	});

	for (const [label, target] of [
		["an absent file", NESTED],
		["an existing file", "/root/sub/old.json"],
	] as const) {
		it.effect(`${label}: the check answers the path the write then replaces`, () =>
			Effect.gen(function* () {
				const verdict = yield* AtomicFile.checkConfined(target, { confineTo: ROOT });
				// An absent target also says where it would land: the same path.
				const absent = label === "an absent file" ? { wouldResolve: target } : {};
				assert.deepStrictEqual(verdict, { _tag: "Confined", path: target, root: ROOT, ...absent });
				yield* AtomicFile.write(target, "new", { confineTo: ROOT });
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(target), "new");
			}).pipe(Effect.provide(layer)),
		);
	}

	it.effect("a target through a symlinked root answers the root's real path", () =>
		Effect.gen(function* () {
			const verdict = yield* AtomicFile.checkConfined("/alias/sub/config.json", { confineTo: "/alias" });
			// root is the root's real path, not the alias the caller passed.
			assert.deepStrictEqual(verdict, { _tag: "Confined", path: NESTED, root: ROOT, wouldResolve: NESTED });
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					"/root/sub": MemoryFileSystem.directory(),
					"/alias": MemoryFileSystem.symlink(ROOT),
				}),
			),
		),
	);

	it.effect('with links: "replace", a link at the target is confined, as the write replaces it', () =>
		Effect.gen(function* () {
			const verdict = yield* AtomicFile.checkConfined("/root/linked.json", { confineTo: ROOT, links: "replace" });
			assert.deepStrictEqual(verdict, { _tag: "Confined", path: "/root/linked.json", root: ROOT });
			yield* AtomicFile.write("/root/linked.json", "new", { confineTo: ROOT, links: "replace" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/root/linked.json"), "new");
			assert.strictEqual(volume.text(ESCAPE), "secret");
		}).pipe(Effect.provide(layer)),
	);

	it.effect("writes nothing, and an absent directory fails NotFound as the write does", () =>
		Effect.gen(function* () {
			const volume = yield* MemoryFileSystem.Volume;
			const before = volume.snapshot();
			yield* AtomicFile.checkConfined(NESTED, { confineTo: ROOT });
			const check = yield* Effect.flip(AtomicFile.checkConfined("/root/missing/config.json", { confineTo: ROOT }));
			const write = yield* Effect.flip(AtomicFile.write("/root/missing/config.json", "new", { confineTo: ROOT }));
			assert.strictEqual(check.reason._tag, "NotFound");
			assert.strictEqual(write.cause.reason._tag, "NotFound");
			assert.deepStrictEqual(volume.snapshot(), before);
		}).pipe(Effect.provide(layer)),
	);

	for (const [label, options] of [
		['links: "follow"', { confineTo: ROOT, links: "follow" }],
		["an unknown links value", { confineTo: ROOT, links: "nope" }],
		["a missing confineTo", {}],
		["a non-string confineTo", { confineTo: 1 }],
	] as const) {
		it.effect(`${label} is a defect`, () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					AtomicFile.checkConfined(NESTED, options as unknown as Parameters<typeof AtomicFile.checkConfined>[1]),
				);
				assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit) && !Exit.hasFails(exit));
			}).pipe(Effect.provide(layer)),
		);
	}
});

describe("AtomicFile.makeParents", () => {
	const ROOT = "/root";

	/** Asserts makeParents' refusal: PermissionDenied from AtomicFile, method makeParents; returns its description. */
	const refusal = (error: PlatformError.PlatformError): string => {
		if (error.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
		assert.strictEqual(error.reason._tag, "PermissionDenied");
		assert.strictEqual(error.reason.module, "AtomicFile");
		assert.strictEqual(error.reason.method, "makeParents");
		return error.reason.description ?? "";
	};

	/** The description checkConfined reports for `target`. */
	const checked = (target: string) =>
		AtomicFile.checkConfined(target, { confineTo: ROOT }).pipe(
			Effect.map((verdict) => (verdict._tag === "Refused" ? verdict.description : assert.fail("expected a refusal"))),
		);

	it.effect("creates a deep missing chain, one level at a time", () => {
		const made: Array<string> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.makeParents("/root/a/b/c/file.json", { confineTo: ROOT });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isTrue(volume.isDirectory("/root/a/b/c"));
			assert.isFalse(volume.has("/root/a/b/c/file.json"));
			assert.deepStrictEqual(made, ["/root/a:false", "/root/a/b:false", "/root/a/b/c:false"]);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [ROOT]: MemoryFileSystem.directory() },
					{
						faults: () => ({
							makeDirectory: (path, options) => {
								made.push(`${path}:${options?.recursive === true}`);
								return undefined;
							},
						}),
					},
				),
			),
		);
	});

	it.effect("existing directories are left alone, and a target in the root needs nothing", () =>
		Effect.gen(function* () {
			yield* AtomicFile.makeParents("/root/a/b/file.json", { confineTo: ROOT });
			yield* AtomicFile.makeParents("/root/top.json", { confineTo: ROOT });
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text("/root/a/b/keep"), "keep");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ "/root/a/b/keep": "keep" }))),
	);

	it.effect("a target given through a symlinked root creates under the root's real path", () =>
		Effect.gen(function* () {
			yield* AtomicFile.makeParents("/alias/a/file.json", { confineTo: "/alias" });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isTrue(volume.isDirectory("/root/a"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({
					[ROOT]: MemoryFileSystem.directory(),
					"/alias": MemoryFileSystem.symlink(ROOT),
				}),
			),
		),
	);

	// Each refusal matches checkConfined's description for the same path, and nothing is created past it.
	const seed: MemoryFileSystemSeed = {
		"/outside/keep": "keep",
		"/root/inner": MemoryFileSystem.directory(),
		"/root/a/alias": MemoryFileSystem.symlink("/root/inner"),
		"/root/escape": MemoryFileSystem.symlink("/outside"),
		"/root/moved": MemoryFileSystem.directory(),
		"/rootling": MemoryFileSystem.directory(),
	};
	const layer = MemoryFileSystem.layerWithPath(seed, {
		faults: () => ({ realPath: (path) => (path === "/root/moved" ? Effect.succeed("/outside") : undefined) }),
	});
	for (const [label, target, absent] of [
		["a linked parent leaving the root", "/root/escape/new/file.json", "/outside/new"],
		["a link at an intermediate level staying inside", "/root/a/alias/deep/file.json", "/root/inner/deep"],
		["a directory resolving elsewhere", "/root/moved/file.json", "/outside/file.json"],
		["a .. escape", "/root/../outside/new/file.json", "/outside/new"],
		["a sibling sharing the root's prefix", "/rootling/new/file.json", "/rootling/new"],
		["the root itself", ROOT, "/root/x"],
	] as const) {
		it.effect(`${label} is refused as checkConfined refuses it, and nothing is created`, () =>
			Effect.gen(function* () {
				const description = refusal(yield* Effect.flip(AtomicFile.makeParents(target, { confineTo: ROOT })));
				assert.strictEqual(description, yield* checked(target));
				const volume = yield* MemoryFileSystem.Volume;
				assert.isFalse(volume.has(absent));
			}).pipe(Effect.provide(layer)),
		);
	}

	it.effect("a level swapped for a link right after it is created is refused before anything deeper", () =>
		Effect.gen(function* () {
			const description = refusal(
				yield* Effect.flip(AtomicFile.makeParents("/root/a/b/file.json", { confineTo: ROOT })),
			);
			assert.strictEqual(description, "a directory below confineTo is a symbolic link (/root/a)");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/outside/b"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [ROOT]: MemoryFileSystem.directory(), "/outside": MemoryFileSystem.directory() },
					{
						faults: (base) => ({
							makeDirectory: (path, options) =>
								path === "/root/a"
									? Effect.andThen(
											base.makeDirectory(path, options),
											Effect.andThen(base.rename("/root/a", "/root/gone"), base.symlink("/outside", "/root/a")),
										)
									: undefined,
						}),
					},
				),
			),
		),
	);

	it.effect("a parent swapped for a link above a new level is refused before anything deeper", () =>
		Effect.gen(function* () {
			const description = refusal(
				yield* Effect.flip(AtomicFile.makeParents("/root/a/b/c/file.json", { confineTo: ROOT })),
			);
			assert.strictEqual(
				description,
				"the target's directory resolves to /elsewhere/a/b, not /root/a/b inside confineTo",
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/elsewhere/a/b/c"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [ROOT]: MemoryFileSystem.directory(), "/elsewhere": MemoryFileSystem.directory() },
					{
						faults: (base) => ({
							makeDirectory: (path, options) =>
								path === "/root/a/b"
									? Effect.andThen(
											base.makeDirectory(path, options),
											Effect.andThen(base.rename("/root/a", "/elsewhere/a"), base.symlink("/elsewhere/a", "/root/a")),
										)
									: undefined,
						}),
					},
				),
			),
		),
	);

	it.effect("a level another writer created first is accepted", () =>
		Effect.gen(function* () {
			yield* AtomicFile.makeParents("/root/a/b/file.json", { confineTo: ROOT });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isTrue(volume.isDirectory("/root/a/b"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [ROOT]: MemoryFileSystem.directory() },
					{
						faults: (base) => ({
							makeDirectory: (path, options) =>
								path === "/root/a"
									? Effect.andThen(base.makeDirectory(path), base.makeDirectory(path, options))
									: undefined,
						}),
					},
				),
			),
		),
	);

	it.effect("an absent root fails NotFound and creates nothing", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.makeParents("/root/a/file.json", { confineTo: ROOT }));
			assert.strictEqual(error.reason._tag, "NotFound");
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has(ROOT));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({}))),
	);

	it.effect("a non-string confineTo is a defect", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				AtomicFile.makeParents("/root/a/file.json", { confineTo: 1 } as unknown as { confineTo: string }),
			);
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit) && !Exit.hasFails(exit));
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [ROOT]: MemoryFileSystem.directory() }))),
	);
});
