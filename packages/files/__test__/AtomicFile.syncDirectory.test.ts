// `syncDirectory` on AtomicFile.write, create and update: the target's directory is synced once the file is in place, and
// a failure there says that the target already holds the new content.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, PlatformError } from "effect";
import { AtomicFile } from "../src/index.js";

const seed: MemoryFileSystemSeed = {
	"/work/a.json": "old",
	"/other/real.json": "old",
	"/work/link.json": MemoryFileSystem.symlink("/other/real.json"),
	"/work/dangling.json": MemoryFileSystem.symlink("/other/absent.json"),
};

const failure = (method: string, path: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor: path });

/** Records each rename, link and removal, each directory opened and each directory synced. */
const recording = (failing?: {
	readonly open?: PlatformError.PlatformError;
	readonly sync?: PlatformError.PlatformError;
}) => {
	const calls: Array<string> = [];
	const faults: MemoryFileSystemFaultsFactory = (base) => ({
		rename: (_from, to) => {
			calls.push(`rename ${to}`);
			return undefined;
		},
		link: (_from, to) => {
			calls.push(`link ${to}`);
			return undefined;
		},
		remove: (path) => {
			calls.push(path.endsWith(".tmp") ? "remove TEMP" : `remove ${path}`);
			return undefined;
		},
		open: (path, options) => {
			if (path !== "/work" && path !== "/other") return undefined;
			calls.push(`open ${path} ${options?.flag}`);
			if (failing?.open !== undefined) return Effect.fail(failing.open);
			return Effect.map(base.open(path, options), (file) =>
				MemoryFileSystem.wrapFile(file, {
					sync: () => {
						calls.push(`sync ${path}`);
						return failing?.sync === undefined ? undefined : Effect.fail(failing.sync);
					},
				}),
			);
		},
	});
	return { calls, layer: MemoryFileSystem.layerWithPath(seed, { faults }) };
};

describe("AtomicFile.write syncDirectory", () => {
	for (const [what, target, options, final] of [
		["an existing file", "/work/a.json", {}, "/work/a.json"],
		["a new file", "/work/new.json", {}, "/work/new.json"],
		["a confined file", "/work/a.json", { confineTo: "/work" }, "/work/a.json"],
		["a followed link syncs its destination's directory", "/work/link.json", {}, "/other/real.json"],
		["a replaced link syncs the link's own directory", "/work/link.json", { links: "replace" }, "/work/link.json"],
	] as const) {
		it.effect(`${what}: the directory is synced after the rename`, () => {
			const { calls, layer } = recording();
			const directory = final.slice(0, final.lastIndexOf("/"));
			return Effect.gen(function* () {
				yield* AtomicFile.write(target, "new", { ...options, syncDirectory: true });
				assert.deepStrictEqual(calls, [`rename ${final}`, `open ${directory} r`, `sync ${directory}`]);
				assert.strictEqual((yield* MemoryFileSystem.Volume).text(final), "new");
			}).pipe(Effect.provide(layer));
		});
	}

	for (const options of [{}, { syncDirectory: false }]) {
		it.effect(`${JSON.stringify(options)} opens no directory`, () => {
			const { calls, layer } = recording();
			return Effect.gen(function* () {
				yield* AtomicFile.write("/work/a.json", "new", options);
				assert.deepStrictEqual(calls, ["rename /work/a.json"]);
			}).pipe(Effect.provide(layer));
		});
	}

	for (const step of ["open", "sync"] as const) {
		it.effect(`a directory whose ${step} fails: "sync", replaced, and the new content stands`, () => {
			const cause = failure(step, "/work");
			const { layer } = recording({ [step]: cause });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.write("/work/a.json", "new", { syncDirectory: true }));
				assert.strictEqual(error.operation, "sync");
				assert.strictEqual(error.replaced, true);
				assert.strictEqual(error.path, "/work/a.json");
				assert.strictEqual(error.cause, cause);
				assert.include(error.message, "was replaced");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/work/a.json"), "new");
				assert.deepStrictEqual(volume.readDirectory("/work"), ["a.json", "dangling.json", "link.json"]);
			}).pipe(Effect.provide(layer));
		});
	}

	it.effect("a temp whose own sync fails is not `replaced`, and the directory is not synced", () => {
		const cause = failure("sync", "temp");
		const opened: Array<string> = [];
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write("/work/a.json", "new", { syncDirectory: true }));
			assert.strictEqual(error.operation, "sync");
			assert.strictEqual(error.cause, cause);
			assert.isFalse("replaced" in error);
			assert.lengthOf(opened, 1);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text("/work/a.json"), "old");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(seed, {
					faults: (base) => ({
						open: (path, options) => {
							opened.push(path);
							return Effect.map(base.open(path, options), (file) =>
								MemoryFileSystem.wrapFile(file, { sync: () => Effect.fail(cause) }),
							);
						},
					}),
				}),
			),
		);
	});

	it.effect("a write through a dangling link syncs nothing", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicFile.write("/work/dangling.json", "new", { syncDirectory: true });
			assert.deepStrictEqual(calls, []);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text("/other/absent.json"), "new");
		}).pipe(Effect.provide(layer));
	});
});

describe("AtomicFile.create syncDirectory", () => {
	for (const [what, options] of [
		["unconfined", {}],
		["confined", { confineTo: "/work", mode: 0o600 }],
	] as const) {
		it.effect(`${what}: the directory is synced after the link and the temp's removal`, () => {
			const { calls, layer } = recording();
			return Effect.gen(function* () {
				yield* AtomicFile.create("/work/new.json", "new", { ...options, syncDirectory: true });
				assert.deepStrictEqual(calls, ["link /work/new.json", "remove TEMP", "open /work r", "sync /work"]);
				assert.strictEqual((yield* MemoryFileSystem.Volume).text("/work/new.json"), "new");
			}).pipe(Effect.provide(layer));
		});
	}

	it.effect("unset opens no directory", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicFile.create("/work/new.json", "new");
			assert.deepStrictEqual(calls, ["link /work/new.json", "remove TEMP"]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("an existing entry fails before the directory is synced", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.create("/work/a.json", "new", { syncDirectory: true }));
			assert.strictEqual(error._tag, "AtomicFileExistsError");
			assert.deepStrictEqual(calls, ["link /work/a.json", "remove TEMP"]);
		}).pipe(Effect.provide(layer));
	});

	for (const step of ["open", "sync"] as const) {
		it.effect(`a directory whose ${step} fails: "sync", replaced, and the file is there`, () => {
			const cause = failure(step, "/work");
			const { layer } = recording({ [step]: cause });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.create("/work/new.json", "new", { syncDirectory: true }));
				if (error._tag !== "AtomicFileCreateError") return assert.fail(error._tag);
				assert.strictEqual(error.operation, "sync");
				assert.strictEqual(error.replaced, true);
				assert.strictEqual(error.cause, cause);
				assert.include(error.message, "was created");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/work/new.json"), "new");
				assert.deepStrictEqual(volume.readDirectory("/work"), ["a.json", "dangling.json", "link.json", "new.json"]);
			}).pipe(Effect.provide(layer));
		});
	}
});

describe("AtomicFile.update syncDirectory", () => {
	const append = (text: string) => Effect.succeed(`${text}+`);

	for (const [what, options] of [
		["unconfined", {}],
		["confined", { confineTo: "/work" }],
	] as const) {
		it.effect(`${what}: the directory is synced after the rename, while the lock is held`, () => {
			const { calls, layer } = recording();
			return Effect.gen(function* () {
				yield* AtomicFile.update("/work/a.json", append, { ...options, syncDirectory: true });
				assert.deepStrictEqual(calls, [
					"rename /work/a.json",
					"open /work r",
					"sync /work",
					"remove /work/a.json.lock",
				]);
				assert.strictEqual((yield* MemoryFileSystem.Volume).text("/work/a.json"), "old+");
			}).pipe(Effect.provide(layer));
		});
	}

	it.effect("mayCreate: the directory of a new file is synced", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicFile.update("/work/new.json", () => Effect.succeed("new"), { mayCreate: true, syncDirectory: true });
			assert.deepStrictEqual(calls, [
				"rename /work/new.json",
				"open /work r",
				"sync /work",
				"remove /work/new.json.lock",
			]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("unset opens no directory", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicFile.update("/work/a.json", append);
			assert.deepStrictEqual(calls, ["rename /work/a.json", "remove /work/a.json.lock"]);
		}).pipe(Effect.provide(layer));
	});

	it.effect("a write through a dangling link syncs nothing", () => {
		const { calls, layer } = recording();
		return Effect.gen(function* () {
			yield* AtomicFile.update("/work/dangling.json", () => Effect.succeed("new"), {
				mayCreate: true,
				syncDirectory: true,
			});
			assert.deepStrictEqual(calls, ["remove /work/dangling.json.lock"]);
			assert.strictEqual((yield* MemoryFileSystem.Volume).text("/other/absent.json"), "new");
		}).pipe(Effect.provide(layer));
	});

	for (const step of ["open", "sync"] as const) {
		it.effect(`a directory whose ${step} fails: write at sync, replaced, the text stands, the lock is released`, () => {
			const cause = failure(step, "/work");
			const { layer } = recording({ [step]: cause });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(AtomicFile.update("/work/a.json", append, { syncDirectory: true }));
				if (error._tag !== "AtomicFileStepError") return assert.fail(error._tag);
				assert.strictEqual(error.operation, "write");
				assert.strictEqual(error.innerOperation, "sync");
				assert.strictEqual(error.replaced, true);
				assert.strictEqual(error.cause, cause);
				assert.include(error.message, "was updated");
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text("/work/a.json"), "old+");
				assert.deepStrictEqual(volume.readDirectory("/work"), ["a.json", "dangling.json", "link.json"]);
			}).pipe(Effect.provide(layer));
		});
	}

	it.effect("a failed rename under the option is not `replaced`", () => {
		const cause = failure("rename", "/work/a.json");
		return Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.update("/work/a.json", append, { syncDirectory: true }));
			if (error._tag !== "AtomicFileStepError") return assert.fail(error._tag);
			assert.strictEqual(error.innerOperation, "rename");
			assert.isFalse("replaced" in error);
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: { rename: () => Effect.fail(cause) } })));
	});
});
