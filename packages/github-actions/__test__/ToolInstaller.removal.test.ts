// Every path on which the live `ToolInstaller` deletes a tool tree: `remove`'s evicted tree, `cacheDir`'s old entry
// and its staging directory, the source a cross-filesystem `cacheDir` consumed, and the old target `place` moved
// aside. A tree can hold directories its owner cannot write (Go's module cache is `0555`; a tar archive keeps the modes
// it recorded), so each path restores owner write and retries before it gives up, and names what it left when it does.
// The memory volume refuses an unlink under a read-only directory through `MemoryFileSystem.directoryWritePermission`,
// as the kernel does.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaults, MemoryFileSystemHandle } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { FileSystem } from "effect";
import { Effect, Layer, Logger, PlatformError } from "effect";
import { HttpClient } from "effect/http";
import { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment, ToolInstaller } from "../src/index.js";

const ROOT = "/cache";
const ENTRY = `${ROOT}/go/1.23.0/x64`;

/** A Go module cache: its directories `0555`, so nothing in them can be unlinked as they stand. */
const goModuleCache = (under: string) => ({
	[`${under}/bin/go`]: "#!/bin/sh",
	[`${under}/pkg/mod/golang.org/x/go.mod`]: "module x",
	[`${under}/pkg/mod/golang.org/x`]: MemoryFileSystem.directory({ mode: 0o555 }),
	[`${under}/pkg/mod/golang.org`]: MemoryFileSystem.directory({ mode: 0o555 }),
	[`${under}/pkg/mod`]: MemoryFileSystem.directory({ mode: 0o555 }),
});

/** The live installer over a memory volume, with no network and no subprocess. */
const live = (handle: MemoryFileSystemHandle) =>
	ToolInstaller.layer.pipe(
		Layer.provide(
			Layer.mergeAll(
				ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: ROOT, RUNNER_TEMP: "/runner-temp", RUNNER_OS: "Linux" }),
				handle.layer,
				Layer.succeed(
					HttpClient.HttpClient,
					HttpClient.make(() => Effect.die(new Error("no request is expected"))),
				),
				Layer.succeed(
					ChildProcessSpawner.ChildProcessSpawner,
					ChildProcessSpawner.make(() => Effect.die(new Error("no subprocess is expected"))),
				),
			),
		),
	);

/** The messages logged at warning, captured in place of the default logger. */
const warningLog = () => {
	const lines: Array<string> = [];
	const layer = Logger.layer([
		Logger.make(({ logLevel, message }) => {
			if (logLevel === "Warn") {
				lines.push((Array.isArray(message) ? message : [message]).map(String).join(" "));
			}
		}),
	]);
	return { layer, lines };
};

const denied = (method: string, pathOrDescriptor: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor });

/** The directory permission rule, and a `remove` that always refuses the paths `refused` picks, chmod or not. */
const refusing =
	(refused: (target: string) => boolean) =>
	(base: FileSystem.FileSystem): MemoryFileSystemFaults => {
		// The permission rule over `base`, for the calls `refused` lets through.
		const permitted = MemoryFileSystem.makeFaulty(base, MemoryFileSystem.directoryWritePermission);
		return {
			...MemoryFileSystem.directoryWritePermission(base),
			remove: (target, options) =>
				refused(target) ? Effect.fail(denied("remove", target)) : permitted.remove(target, options),
		};
	};

/** Every `.staging-*` directory directly under the cache root. */
const staging = (handle: MemoryFileSystemHandle) =>
	(handle.volume.readDirectory(ROOT) ?? [])
		.filter((name) => name.startsWith(".staging-"))
		.map((name) => `${ROOT}/${name}`);

describe("ToolInstaller removal paths (live)", () => {
	describe("remove", () => {
		it.effect(
			"evicts an entry with read-only directories completely, leaving no .staging-* tree and no warning",
			() => {
				const warnings = warningLog();
				const handle = MemoryFileSystem.makeSync(goModuleCache(ENTRY), {
					faults: MemoryFileSystem.directoryWritePermission,
				});
				return Effect.gen(function* () {
					const installer = yield* ToolInstaller;
					assert.isTrue(yield* installer.remove("go", "1.23.0"));
					assert.isFalse(handle.volume.has(ENTRY));
					assert.deepStrictEqual(staging(handle), [], "the evicted tree was deleted, not stranded");
					assert.deepStrictEqual(warnings.lines, []);
				}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
			},
		);

		it.effect("an evicted tree that cannot be deleted still answers true, and the warning names where it is", () => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(goModuleCache(ENTRY), {
				faults: refusing((target) => target.startsWith(`${ROOT}/.staging-`) && handle.volume.has(`${target}/bin/go`)),
			});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				assert.isTrue(yield* installer.remove("go", "1.23.0"), "once renamed away the entry is gone");
				assert.isFalse(handle.volume.has(ENTRY));
				const stranded = staging(handle);
				assert.strictEqual(stranded.length, 1);
				assert.strictEqual(warnings.lines.length, 1);
				assert.include(warnings.lines[0], stranded[0]);
				assert.include(warnings.lines[0], "go@1.23.0");
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});
	});

	describe("cacheDir", () => {
		it.effect("installs over an old entry with read-only directories", () => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(
				{ ...goModuleCache(ENTRY), "/runner-temp/go/bin/go": "new" },
				{ faults: MemoryFileSystem.directoryWritePermission },
			);
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				assert.strictEqual(yield* installer.cacheDir("/runner-temp/go", "go", "1.23.0"), ENTRY);
				assert.strictEqual(handle.volume.text(`${ENTRY}/bin/go`), "new");
				assert.isFalse(handle.volume.has(`${ENTRY}/pkg`), "the old entry was removed, not merged");
				assert.deepStrictEqual(staging(handle), []);
				assert.deepStrictEqual(warnings.lines, []);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});

		it.effect("a failed install removes a staged tree with read-only directories", () => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(goModuleCache("/runner-temp/go"), {
				faults: (base) => ({
					...MemoryFileSystem.directoryWritePermission(base),
					// The swap into the cache is refused, after the source tree has moved into the staging directory.
					rename: (from, to) => (to === ENTRY ? Effect.fail(denied("rename", from)) : base.rename(from, to)),
				}),
			});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.cacheDir("/runner-temp/go", "go", "1.23.0"));
				assert.strictEqual(error.reason, "cacheFailed");
				assert.deepStrictEqual(staging(handle), [], "the staging directory was removed");
				assert.deepStrictEqual(warnings.lines, []);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});

		it.effect("a staging directory that cannot be removed is named at warning, and the call fails as it did", () => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(goModuleCache("/runner-temp/go"), {
				faults: (base) => ({
					...refusing((target) => target.startsWith(`${ROOT}/.staging-`) && handle.volume.has(`${target}/bin/go`))(
						base,
					),
					rename: (from, to) => (to === ENTRY ? Effect.fail(denied("rename", from)) : base.rename(from, to)),
				}),
			});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				const error = yield* Effect.flip(installer.cacheDir("/runner-temp/go", "go", "1.23.0"));
				assert.strictEqual(error.reason, "cacheFailed");
				const stranded = staging(handle);
				assert.strictEqual(stranded.length, 1);
				assert.strictEqual(warnings.lines.length, 1);
				assert.include(warnings.lines[0], stranded[0]);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});

		it.effect("a cross-filesystem install consumes a source with read-only directories", () => {
			const warnings = warningLog();
			const handle = MemoryFileSystem.makeSync(goModuleCache("/runner-temp/go"), {
				faults: (base) => ({
					...MemoryFileSystem.directoryWritePermission(base),
					// The source is on another filesystem: a rename out of it is EXDEV, and the tree is copied instead.
					rename: (from, to) =>
						from === "/runner-temp/go"
							? Effect.fail(
									PlatformError.systemError({
										_tag: "Unknown",
										module: "FileSystem",
										method: "rename",
										pathOrDescriptor: from,
										cause: MemoryFileSystem.errno("EXDEV", "rename", from),
									}),
								)
							: base.rename(from, to),
				}),
			});
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				assert.strictEqual(yield* installer.cacheDir("/runner-temp/go", "go", "1.23.0"), ENTRY);
				assert.strictEqual(handle.volume.text(`${ENTRY}/pkg/mod/golang.org/x/go.mod`), "module x");
				assert.isFalse(handle.volume.has("/runner-temp/go"), "the source was consumed");
				assert.deepStrictEqual(warnings.lines, []);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});
	});

	describe("place", () => {
		it.effect("replaces an old target with read-only directories, deleting it rather than leaving it beside", () => {
			const warnings = warningLog();
			const target = "/home/runner/go";
			const handle = MemoryFileSystem.makeSync(
				{ [`${ENTRY}/bin/go`]: "cached", ...goModuleCache(target) },
				{ faults: MemoryFileSystem.directoryWritePermission },
			);
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				yield* installer.place(ENTRY, target);
				assert.strictEqual(handle.volume.text(`${target}/bin/go`), "cached");
				assert.isFalse(handle.volume.has(`${target}/pkg`));
				assert.deepStrictEqual(handle.volume.readDirectory("/home/runner"), ["go"], "no .place-* leftover");
				assert.deepStrictEqual(warnings.lines, []);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});

		it.effect("an old target that cannot be deleted stays beside the new one, named at warning", () => {
			const warnings = warningLog();
			const target = "/home/runner/go";
			const handle = MemoryFileSystem.makeSync(
				{ [`${ENTRY}/bin/go`]: "cached", ...goModuleCache(target) },
				{
					faults: refusing((path) => path.startsWith("/home/runner/.place-go-") && handle.volume.has(`${path}/pkg`)),
				},
			);
			return Effect.gen(function* () {
				const installer = yield* ToolInstaller;
				yield* installer.place(ENTRY, target);
				assert.strictEqual(handle.volume.text(`${target}/bin/go`), "cached");
				const left = (handle.volume.readDirectory("/home/runner") ?? []).filter((name) => name !== "go");
				assert.strictEqual(left.length, 1);
				assert.strictEqual(warnings.lines.length, 1);
				assert.include(warnings.lines[0], `/home/runner/${left[0]}`);
			}).pipe(Effect.provide(Layer.merge(live(handle), warnings.layer)));
		});
	});
});
