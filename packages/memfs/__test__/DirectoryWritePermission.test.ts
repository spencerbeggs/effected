// `MemoryFileSystem.directoryWritePermission`: the contract cases the host also
// runs (integration/directory-write.int.test.ts), here over a memory volume
// carrying the fault factory, plus what only memfs can show — that the volume
// without it is unchanged, and how the factory composes.

import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, PlatformError } from "effect";
import type { MemoryFileSystemFaultHandlers } from "../src/index.js";
import { MemoryFileSystem } from "../src/index.js";
import { directoryWriteSuite } from "./DirectoryWriteContract.js";
import { denied } from "./helpers.js";

directoryWriteSuite(
	"memory",
	MemoryFileSystem.layerWith(undefined, { faults: MemoryFileSystem.directoryWritePermission }),
);

const locked = {
	"/locked/go.mod": "module x",
	"/locked/sub/a": "a",
	"/locked": MemoryFileSystem.directory({ mode: 0o555 }),
} as const;

describe("MemoryFileSystem.directoryWritePermission", () => {
	it.effect("leaves the default volume as it was: without it, a read-only directory refuses nothing", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.writeFileString("/locked/new", "x");
			yield* fs.makeDirectory("/locked/made");
			yield* fs.rename("/locked/go.mod", "/moved");
			yield* fs.remove("/locked", { recursive: true });
			assert.isFalse(yield* fs.exists("/locked"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(locked))),
	);

	it.effect("refuses until the owner write bit comes back, then delegates", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(fs.remove("/locked", { recursive: true }));
			const { reason } = error;
			assert.strictEqual(reason._tag, "PermissionDenied");
			if (reason._tag === "PermissionDenied") {
				assert.strictEqual(reason.pathOrDescriptor, "/locked/go.mod", "names the first entry it could not unlink");
				assert.strictEqual((reason.cause as { readonly code?: string }).code, "EACCES");
			}
			yield* fs.chmod("/locked", 0o755);
			yield* fs.remove("/locked", { recursive: true });
			assert.isFalse(yield* fs.exists("/locked"));
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(locked, { faults: MemoryFileSystem.directoryWritePermission }))),
	);

	it.effect("a read-only directory with nothing in it can itself be removed from a writable parent", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.remove("/empty", { recursive: true });
			assert.isFalse(yield* fs.exists("/empty"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(
					{ "/empty": MemoryFileSystem.directory({ mode: 0o555 }) },
					{ faults: MemoryFileSystem.directoryWritePermission },
				),
			),
		),
	);

	it.effect("a recursive removal does not follow a link into a read-only directory", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			yield* fs.remove("/tree", { recursive: true });
			assert.isFalse(yield* fs.exists("/tree"));
			assert.strictEqual(yield* fs.readFileString("/locked/go.mod"), "module x");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(
					{ ...locked, "/tree/link": MemoryFileSystem.symlink("/locked") },
					{ faults: MemoryFileSystem.directoryWritePermission },
				),
			),
		),
	);

	it.effect("writeFileString is checked through writeFile, and the scoped temp forms are checked too", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const write = yield* Effect.flip(fs.writeFileString("/locked/new", "x"));
			assert.strictEqual(write.reason._tag, "PermissionDenied");
			const scoped = yield* Effect.flip(Effect.scoped(fs.makeTempDirectoryScoped({ directory: "/locked" })));
			assert.strictEqual(scoped.reason.method, "makeTempDirectoryScoped");
			const file = yield* Effect.flip(fs.makeTempFile({ directory: "/locked" }));
			assert.strictEqual(file.reason.method, "makeTempFile");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(locked, { faults: MemoryFileSystem.directoryWritePermission }))),
	);

	it.effect("a path the volume must reject keeps the volume's own error", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(fs.remove("/locked/\0x"));
			assert.strictEqual(error.reason._tag, "BadArgument");
		}).pipe(Effect.provide(MemoryFileSystem.layerWith(locked, { faults: MemoryFileSystem.directoryWritePermission }))),
	);

	it.effect("composes in a factory, where a key of your own replaces its key", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			// Its own rule still applies to the members it was not asked to give up.
			const write = yield* Effect.flip(fs.writeFileString("/locked/new", "x"));
			assert.strictEqual(write.reason._tag, "PermissionDenied");
			assert.strictEqual(write.reason.method, "writeFile");
			const read = yield* Effect.flip(fs.readFileString("/locked/go.mod"));
			assert.strictEqual(read.reason.method, "readFile");
			// The caller's `remove` replaced its own: this one refuses a writable directory too.
			yield* fs.chmod("/locked", 0o755);
			const removal = yield* Effect.flip(fs.remove("/locked/go.mod"));
			assert.strictEqual(removal.reason.method, "remove");
			assert.isTrue(yield* fs.exists("/locked/go.mod"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(locked, {
					faults: (base) => ({
						...MemoryFileSystem.directoryWritePermission(base),
						readFile: (path) => Effect.fail(denied("readFile", path)),
						remove: (path) => Effect.fail(denied("remove", path)),
					}),
				}),
			),
		),
	);

	// #1718 item 4: the rule answers handlers only, so a fault of your own can fall back to its member directly.
	it.effect("a fault of your own falls back to the rule by calling its member", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			// Your fault: a path the rule would let through is refused as busy.
			const busy = yield* Effect.flip(fs.remove("/open/busy"));
			assert.strictEqual(busy.reason._tag, "Busy");
			assert.isTrue(yield* fs.exists("/open/busy"));
			// Otherwise the rule: a read-only parent still refuses.
			const refused = yield* Effect.flip(fs.remove("/locked/go.mod"));
			assert.strictEqual(refused.reason._tag, "PermissionDenied");
			assert.isTrue(yield* fs.exists("/locked/go.mod"));
			// And past the rule, the real call: a writable parent removes.
			yield* fs.remove("/open/free");
			assert.isFalse(yield* fs.exists("/open/free"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWith(
					{ ...locked, "/open/busy": "b", "/open/free": "f" },
					{
						faults: (base): MemoryFileSystemFaultHandlers => {
							const rule = MemoryFileSystem.directoryWritePermission(base);
							return {
								...rule,
								remove: (path, options) =>
									path === "/open/busy"
										? Effect.fail(
												PlatformError.systemError({
													_tag: "Busy",
													module: "FileSystem",
													method: "remove",
													pathOrDescriptor: path,
												}),
											)
										: rule.remove?.(path, options),
							};
						},
					},
				),
			),
		),
	);

	it.effect("decorates any FileSystem through layerFaulty", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* Effect.flip(fs.makeDirectory("/locked/a/b", { recursive: true }));
			assert.strictEqual(error.reason._tag, "PermissionDenied");
			assert.isFalse(yield* fs.exists("/locked/a"));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerFaulty(MemoryFileSystem.directoryWritePermission).pipe(
					Layer.provide(MemoryFileSystem.layerWith(locked)),
				),
			),
		),
	);
});
