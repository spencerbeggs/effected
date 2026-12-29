import { assert, describe, it } from "@effect/vitest";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Layer, PlatformError } from "effect";
import { Package } from "../src/Package.js";
import type { PackageJsonFileShape, PackageJsonWriteOptions } from "../src/PackageJsonFile.js";
import { PackageJsonFile, PackageJsonWriteError } from "../src/PackageJsonFile.js";
import { PackageManifest } from "../src/PackageManifest.js";

const ROOT = "/repo";
const OUTSIDE = "/outside/real.json";
const OLD = '{\n  "name": "old",\n  "version": "0.0.1"\n}\n';
const input = { name: "fresh", version: "1.0.0" };

const env = PackageJsonFile.layer.pipe(
	Layer.provideMerge(
		MemoryFileSystem.layerWithPath({
			[OUTSIDE]: OLD,
			"/repo/linked/package.json": MemoryFileSystem.symlink(OUTSIDE),
			"/repo/plain/package.json": OLD,
			"/repo/escape": MemoryFileSystem.symlink("/outside"),
		}),
	),
);

/** Asserts the write failed with AtomicFile's own confinement refusal as the cause. */
const assertRefused = (error: unknown) => {
	assert.instanceOf(error, PackageJsonWriteError);
	// A refused write carries AtomicFile's step error; a refused makeParents its bare PlatformError.
	const failure = (error as PackageJsonWriteError).cause;
	if (failure instanceof AtomicFile.AtomicFileWriteError) assert.strictEqual(failure.operation, "confine");
	else assert.instanceOf(failure, PlatformError.PlatformError);
	const cause = (
		failure instanceof AtomicFile.AtomicFileWriteError ? failure.cause : failure
	) as PlatformError.PlatformError;
	assert.strictEqual(cause.reason._tag, "PermissionDenied");
	if (cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
	assert.strictEqual(cause.reason.module, "AtomicFile");
	// Only makeParents fails bare: a write's refusal unwrapped from its step error would read method "write".
	if (!(failure instanceof AtomicFile.AtomicFileWriteError)) assert.strictEqual(cause.reason.method, "makeParents");
};

describe("PackageJsonFile confineTo", () => {
	const writers: Record<
		string,
		(file: PackageJsonFileShape, target: string, options: PackageJsonWriteOptions) => Effect.Effect<void, unknown>
	> = {
		write: (file: PackageJsonFileShape, target: string, options: PackageJsonWriteOptions) =>
			Package.decode(input).pipe(Effect.flatMap((pkg) => file.write(target, pkg, options))),
		writeManifest: (file: PackageJsonFileShape, target: string, options: PackageJsonWriteOptions) =>
			PackageManifest.decode(input).pipe(Effect.flatMap((manifest) => file.writeManifest(target, manifest, options))),
		modify: (file: PackageJsonFileShape, target: string, options: PackageJsonWriteOptions) =>
			file.modify(target, [{ path: ["version"], value: "9.9.9" }], options).pipe(Effect.asVoid),
	};
	for (const [name, run] of Object.entries(writers)) {
		it.effect(`${name} writes inside the root`, () =>
			Effect.gen(function* () {
				yield* run(yield* PackageJsonFile, "/repo/plain/package.json", { confineTo: ROOT });
				const volume = yield* MemoryFileSystem.Volume;
				assert.notStrictEqual(volume.text("/repo/plain/package.json"), OLD);
			}).pipe(Effect.provide(env)),
		);
		it.effect(`${name} refuses a link at the target and leaves its destination alone`, () =>
			Effect.gen(function* () {
				const exit = yield* Effect.exit(run(yield* PackageJsonFile, "/repo/linked/package.json", { confineTo: ROOT }));
				if (!Exit.isFailure(exit)) return assert.fail("expected a refusal");
				assertRefused(Cause.squash(exit.cause));
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(OUTSIDE), OLD);
				assert.strictEqual(volume.readLink("/repo/linked/package.json"), OUTSIDE);
			}).pipe(Effect.provide(env)),
		);
		it.effect(`${name} with links: "replace" replaces the link under confinement`, () =>
			Effect.gen(function* () {
				yield* run(yield* PackageJsonFile, "/repo/linked/package.json", { confineTo: ROOT, links: "replace" });
				const volume = yield* MemoryFileSystem.Volume;
				assert.strictEqual(volume.text(OUTSIDE), OLD);
				assert.strictEqual(volume.lstat("/repo/linked/package.json")?.kind, "file");
			}).pipe(Effect.provide(env)),
		);
	}

	it.effect("a write through a linked parent is refused and creates no directory outside the root", () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode(input);
			const file = yield* PackageJsonFile;
			assertRefused(yield* Effect.flip(file.write("/repo/escape/new/package.json", pkg, { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/outside/new"));
		}).pipe(Effect.provide(env)),
	);

	it.effect("an absent parent below the root is created, as an unconfined write does", () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode(input);
			const file = yield* PackageJsonFile;
			yield* file.write("/repo/a/b/package.json", pkg, { confineTo: ROOT });
			const volume = yield* MemoryFileSystem.Volume;
			assert.isTrue(volume.has("/repo/a/b/package.json"));
		}).pipe(Effect.provide(env)),
	);

	it.effect("a target outside the root is refused and creates nothing", () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode(input);
			const file = yield* PackageJsonFile;
			assertRefused(yield* Effect.flip(file.write("/elsewhere/package.json", pkg, { confineTo: ROOT })));
			const volume = yield* MemoryFileSystem.Volume;
			assert.isFalse(volume.has("/elsewhere"));
		}).pipe(Effect.provide(env)),
	);

	it.effect('links: "follow" with confineTo is a defect', () =>
		Effect.gen(function* () {
			const pkg = yield* Package.decode(input);
			const file = yield* PackageJsonFile;
			const exit = yield* Effect.exit(
				file.write("/repo/plain/package.json", pkg, { confineTo: ROOT, links: "follow" }),
			);
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
		}).pipe(Effect.provide(env)),
	);
});
