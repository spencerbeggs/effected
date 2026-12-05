// AtomicFile.create over a real in-memory volume: a file is created only if nothing is there, whole or not at all, so
// of two creators of one path the second loses and no reader sees a partly written file.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, FileSystem, PlatformError, Result } from "effect";
import type { AtomicFileCreateStep } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/settle.lock";
const WORK: MemoryFileSystemSeed = { "/work": MemoryFileSystem.directory() };

const seeded = (seed: MemoryFileSystemSeed, faults?: MemoryFileSystemFaultsFactory) =>
	MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults });

const failure = (method: string, tag: PlatformError.SystemErrorTag = "PermissionDenied") =>
	PlatformError.systemError({ _tag: tag, module: "FileSystem", method, pathOrDescriptor: TARGET });

/** The temp files a create left behind. */
const temps = Effect.gen(function* () {
	const volume = yield* MemoryFileSystem.Volume;
	return volume.paths().filter((path) => path.endsWith(".tmp"));
});

describe("AtomicFile.create", () => {
	it.effect("creates the file with the content and leaves no temp", () =>
		Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "mine");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "mine");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("writes bytes verbatim", () =>
		Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, new Uint8Array([0xff, 0x00, 0x61]));
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual(volume.bytes(TARGET), new Uint8Array([0xff, 0x00, 0x61]));
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("the second creator fails AtomicFileExistsError and the first content stays", () =>
		Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "first");
			const error = yield* Effect.flip(AtomicFile.create(TARGET, "second"));
			assert.strictEqual(error._tag, "AtomicFileExistsError");
			assert.strictEqual(error.path, TARGET);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "first");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("of concurrent creators exactly one wins, and the file holds the winner's content", () =>
		Effect.gen(function* () {
			const contents = ["a", "b", "c", "d"];
			const results = yield* Effect.all(
				contents.map((content) => Effect.result(AtomicFile.create(TARGET, content))),
				{ concurrency: "unbounded" },
			);
			const winners = contents.filter((_, index) => Result.isSuccess(results[index] as Result.Result<void, unknown>));
			assert.strictEqual(winners.length, 1);
			for (const result of results) {
				if (Result.isFailure(result)) assert.strictEqual(result.failure._tag, "AtomicFileExistsError");
			}
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), winners[0]);
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("a creator that loses the race at the link fails AtomicFileExistsError", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.create(TARGET, "late"));
			assert.strictEqual(error._tag, "AtomicFileExistsError");
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(TARGET), "rival");
			assert.deepStrictEqual(yield* temps, []);
		}).pipe(
			Effect.provide(
				// The rival's file appears after this create's temp is written, just before its link.
				seeded(WORK, (base) => ({
					link: (from, to) => Effect.andThen(base.writeFileString(TARGET, "rival"), base.link(from, to)),
				})),
			),
		),
	);

	it.effect("the target does not exist while the content is being written", () => {
		const seen: Array<boolean> = [];
		return Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "whole");
			assert.deepStrictEqual(seen, [false]);
		}).pipe(
			Effect.provide(
				seeded(WORK, (base) => ({
					open: (path, options) =>
						Effect.map(base.open(path, options), (file) =>
							MemoryFileSystem.wrapFile(file, {
								writeAll: (bytes) =>
									base.exists(TARGET).pipe(
										Effect.tap((exists) => Effect.sync(() => seen.push(exists))),
										Effect.andThen(file.writeAll(bytes)),
									),
							}),
						),
				})),
			),
		);
	});

	it.effect("a dangling symbolic link at the target exists, and nothing is created where it points", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.create(TARGET, "x"));
			assert.strictEqual(error._tag, "AtomicFileExistsError");
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists("/elsewhere/file"));
			assert.strictEqual(yield* fs.readLink(TARGET), "/elsewhere/file");
		}).pipe(
			Effect.provide(
				seeded({ [TARGET]: MemoryFileSystem.symlink("/elsewhere/file"), "/elsewhere": MemoryFileSystem.directory() }),
			),
		),
	);

	it.effect("a directory at the target exists", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.create(TARGET, "x"));
			assert.strictEqual(error._tag, "AtomicFileExistsError");
		}).pipe(Effect.provide(seeded({ [TARGET]: MemoryFileSystem.directory() }))),
	);

	it.effect("an absent parent fails at open with NotFound", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.create(TARGET, "x"));
			assert.strictEqual(error._tag, "AtomicFileCreateError");
			if (error._tag !== "AtomicFileCreateError") return;
			assert.strictEqual(error.operation, "open");
			assert.strictEqual(error.path, TARGET);
			assert.strictEqual(error.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(seeded({}))),
	);

	it.effect("mode sets the new file's permission bits", () =>
		Effect.gen(function* () {
			yield* AtomicFile.create(TARGET, "x", { mode: 0o600 });
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(TARGET)).mode & 0o7777, 0o600);
		}).pipe(Effect.provide(seeded(WORK))),
	);

	it.effect("an invalid mode is a defect", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(AtomicFile.create(TARGET, "x", { mode: 1.5 }));
			assert.isTrue(exit._tag === "Failure" && exit.cause.reasons.every((reason) => reason._tag === "Die"));
		}).pipe(Effect.provide(seeded(WORK))),
	);

	describe("each step names itself and keeps its cause", () => {
		const cases: ReadonlyArray<
			readonly [AtomicFileCreateStep, (error: PlatformError.PlatformError) => MemoryFileSystemFaultsFactory]
		> = [
			["open", (error) => () => ({ open: () => Effect.fail(error) })],
			[
				"write",
				(error) => (base) => ({
					open: (path, options) =>
						Effect.map(base.open(path, options), (file) =>
							MemoryFileSystem.wrapFile(file, { writeAll: () => Effect.fail(error) }),
						),
				}),
			],
			[
				"sync",
				(error) => (base) => ({
					open: (path, options) =>
						Effect.map(base.open(path, options), (file) =>
							MemoryFileSystem.wrapFile(file, { sync: () => Effect.fail(error) }),
						),
				}),
			],
			["chmod", (error) => () => ({ chmod: () => Effect.fail(error) })],
			["link", (error) => () => ({ link: () => Effect.fail(error) })],
		];
		for (const [step, faults] of cases) {
			it.effect(step, () => {
				const injected = failure(step);
				return Effect.gen(function* () {
					const error = yield* Effect.flip(AtomicFile.create(TARGET, "x", { mode: 0o644 }));
					assert.strictEqual(error._tag, "AtomicFileCreateError");
					if (error._tag !== "AtomicFileCreateError") return;
					assert.strictEqual(error.operation, step);
					assert.strictEqual(error.path, TARGET);
					assert.strictEqual(error.cause, injected);
					const fs = yield* FileSystem.FileSystem;
					assert.isFalse(yield* fs.exists(TARGET));
					assert.deepStrictEqual(yield* temps, []);
				}).pipe(Effect.provide(seeded(WORK, faults(injected))));
			});
		}
	});

	describe("confineTo", () => {
		const ROOT = "/root";
		const INSIDE = "/root/sub/new.lock";

		it.effect("creates a file inside the root", () =>
			Effect.gen(function* () {
				yield* AtomicFile.create(INSIDE, "in", { confineTo: ROOT });
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(INSIDE), "in");
			}).pipe(Effect.provide(seeded({ "/root/sub": MemoryFileSystem.directory() }))),
		);

		it.effect("a directory that links out of the root is refused, and nothing is created outside", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.create(INSIDE, "out", { confineTo: ROOT }));
				assert.strictEqual(error._tag, "AtomicFileCreateError");
				if (error._tag !== "AtomicFileCreateError") return;
				assert.strictEqual(error.operation, "confine");
				assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(error.cause.reason.module, "AtomicFile");
				assert.strictEqual(error.cause.reason.method, "create");
				const check = yield* AtomicFile.checkConfined(INSIDE, { confineTo: ROOT });
				assert.strictEqual(check._tag, "Refused");
				if (check._tag === "Refused") assert.strictEqual(error.cause.reason.description, check.description);
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(volume.readDirectory("/outside"), []);
			}).pipe(
				Effect.provide(
					seeded({ "/root/sub": MemoryFileSystem.symlink("/outside"), "/outside": MemoryFileSystem.directory() }),
				),
			),
		);

		it.effect("a target outside the root is refused", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.create("/root/../outside/x", "out", { confineTo: ROOT }));
				assert.strictEqual(error._tag, "AtomicFileCreateError");
				if (error._tag !== "AtomicFileCreateError") return;
				assert.strictEqual(error.operation, "confine");
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(volume.readDirectory("/outside"), []);
			}).pipe(
				Effect.provide(seeded({ "/root": MemoryFileSystem.directory(), "/outside": MemoryFileSystem.directory() })),
			),
		);

		it.effect("a symbolic link at the target exists, as it does unconfined", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.create(INSIDE, "x", { confineTo: ROOT }));
				assert.strictEqual(error._tag, "AtomicFileExistsError");
				const fs = yield* FileSystem.FileSystem;
				assert.isFalse(yield* fs.exists("/outside/file"));
			}).pipe(
				Effect.provide(
					seeded({ [INSIDE]: MemoryFileSystem.symlink("/outside/file"), "/outside": MemoryFileSystem.directory() }),
				),
			),
		);

		it.effect("a parent swapped for a link before the link step is refused, and the temp is removed", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.create(INSIDE, "x", { confineTo: ROOT, mode: 0o644 }));
				assert.strictEqual(error._tag, "AtomicFileCreateError");
				if (error._tag !== "AtomicFileCreateError") return;
				assert.strictEqual(error.operation, "confine");
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(volume.readDirectory("/outside"), []);
			}).pipe(
				Effect.provide(
					seeded({ "/root/sub": MemoryFileSystem.directory(), "/outside": MemoryFileSystem.directory() }, (base) => ({
						// After the chmod, the directory is moved aside and a link out of the root takes its place.
						chmod: (path, mode) =>
							base
								.chmod(path, mode)
								.pipe(
									Effect.andThen(base.rename("/root/sub", "/root/moved")),
									Effect.andThen(base.symlink("/outside", "/root/sub")),
								),
					})),
				),
			),
		);
	});
});
