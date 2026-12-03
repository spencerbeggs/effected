// The typed failures of AtomicFile.write and AtomicFile.readText: each step a
// fault reaches is named in `operation`, the target as passed in `path`, and
// the injected PlatformError is the `cause`, the same object.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaults, MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, PlatformError } from "effect";
import type { AtomicFileReadStep, AtomicFileWriteStep } from "../src/index.js";
import { AtomicFile, AtomicFileReadError, AtomicFileWriteError } from "../src/index.js";

const DIR = "/work";
const TARGET = "/work/config.json";

/** One injected failure per case, so the test can assert the cause is that very object. */
const injected = (method: string, path: string) =>
	PlatformError.systemError({ _tag: "Unknown", module: "FileSystem", method, pathOrDescriptor: path });

/** What the volume holds after the failure: the target's text and the temps left beside it. */
const aftermath = Effect.gen(function* () {
	const volume = yield* MemoryFileSystem.Volume;
	return {
		text: volume.has(TARGET) ? volume.text(TARGET) : undefined,
		temps: (volume.readDirectory(DIR) ?? []).filter((name) => name.startsWith(".effected-")),
	};
});

/** A fault factory whose handler fails `method` with `error` for any path except a temp's, or only a temp's. */
const onFile =
	(member: "writeAll" | "sync", error: PlatformError.PlatformError): MemoryFileSystemFaultsFactory =>
	(base) => ({
		open: (path, options) =>
			Effect.map(base.open(path, options), (file) =>
				MemoryFileSystem.wrapFile(
					file,
					member === "sync" ? { sync: () => Effect.fail(error) } : { writeAll: () => Effect.fail(error) },
				),
			),
	});

describe("AtomicFile.write failures name their step", () => {
	const seed: MemoryFileSystemSeed = { [TARGET]: "old" };
	const cases: ReadonlyArray<
		readonly [
			AtomicFileWriteStep,
			(error: PlatformError.PlatformError) => MemoryFileSystemFaults | MemoryFileSystemFaultsFactory,
		]
	> = [
		["resolve", (error) => ({ realPath: () => Effect.fail(error) })],
		["stat", (error) => ({ stat: () => Effect.fail(error) })],
		["access", (error) => ({ access: () => Effect.fail(error) })],
		["open", (error) => ({ open: () => Effect.fail(error) })],
		["write", (error) => onFile("writeAll", error)],
		["sync", (error) => onFile("sync", error)],
		["chmod", (error) => ({ chmod: () => Effect.fail(error) })],
		["rename", (error) => ({ rename: () => Effect.fail(error) })],
	];
	for (const [operation, faults] of cases) {
		const error = injected(operation, TARGET);
		it.effect(
			`a failed ${operation} fails AtomicFileWriteError { operation: "${operation}" }, its cause unchanged`,
			() =>
				Effect.gen(function* () {
					const failure = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
					assert.instanceOf(failure, AtomicFileWriteError);
					assert.strictEqual(failure.operation, operation);
					assert.strictEqual(failure.path, TARGET);
					assert.strictEqual(failure.cause, error);
					assert.include(failure.message, `atomic file write failed at ${operation} for "${TARGET}"`);
					// Every step before the rename leaves the old content and no temp.
					assert.deepStrictEqual(yield* aftermath, { text: "old", temps: [] });
				}).pipe(Effect.provide(MemoryFileSystem.layerWithPath(seed, { faults: faults(error) }))),
		);
	}

	it.effect("an absent parent directory is the open step with a NotFound cause", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(AtomicFile.write("/work/absent/config.json", "new"));
			assert.strictEqual(failure.operation, "open");
			assert.strictEqual(failure.path, "/work/absent/config.json");
			assert.strictEqual(failure.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
	);

	it.effect("a write through a dangling link is the write-through step", () => {
		const error = injected("writeFile", TARGET);
		return Effect.gen(function* () {
			const failure = yield* Effect.flip(AtomicFile.write(TARGET, "new"));
			assert.strictEqual(failure.operation, "write-through");
			assert.strictEqual(failure.cause, error);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: MemoryFileSystem.symlink("/work/missing.json") },
					{ faults: { writeFile: () => Effect.fail(error) } },
				),
			),
		);
	});

	describe("under confineTo", () => {
		const ROOT = "/root";
		const NESTED = "/root/sub/config.json";

		it.effect("a refusal is the confine step with AtomicFile's PermissionDenied as the cause", () =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT }));
				assert.strictEqual(failure.operation, "confine");
				assert.strictEqual(failure.path, NESTED);
				if (failure.cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
				assert.strictEqual(failure.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(failure.cause.reason.module, "AtomicFile");
				assert.strictEqual(failure.cause.reason.method, "write");
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({
						"/outside/config.json": "secret",
						[NESTED]: MemoryFileSystem.symlink("/outside/config.json"),
					}),
				),
			),
		);

		it.effect("a failed check call is the confine step, its cause unchanged", () => {
			const error = injected("lstat", "/root/sub");
			return Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT }));
				assert.strictEqual(failure.operation, "confine");
				assert.strictEqual(failure.cause, error);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(
						{ [NESTED]: "old" },
						{ faults: { lstat: (path) => (path === "/root/sub" ? Effect.fail(error) : undefined) } },
					),
				),
			);
		});

		it.effect("an absent parent directory is the confine step with a NotFound cause", () =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.write("/root/absent/config.json", "new", { confineTo: ROOT }));
				assert.strictEqual(failure.operation, "confine");
				assert.strictEqual(failure.cause.reason._tag, "NotFound");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [ROOT]: MemoryFileSystem.directory() }))),
		);

		it.effect("the re-check before the rename refusing is the confine step, and the temp is removed", () =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.write(NESTED, "new", { confineTo: ROOT }));
				assert.strictEqual(failure.operation, "confine");
				assert.strictEqual(failure.cause.reason._tag, "PermissionDenied");
				const volume = yield* MemoryFileSystem.Volume;
				assert.deepStrictEqual(
					(volume.readDirectory("/root/sub") ?? []).filter((name) => name.startsWith(".effected-")),
					[],
				);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(
						{ [NESTED]: "old", "/outside": MemoryFileSystem.directory() },
						{
							// After the chmod, put a link at the target: the check before the rename refuses it.
							faults: (base) => ({
								chmod: (path, mode) =>
									Effect.andThen(
										base.chmod(path, mode),
										Effect.andThen(base.remove(NESTED), base.symlink("/outside/config.json", NESTED)),
									),
							}),
						},
					),
				),
			),
		);
	});
});

describe("AtomicFile.readText failures name their step", () => {
	const expectRead = (operation: AtomicFileReadStep, failure: AtomicFileReadError, path: string) => {
		assert.instanceOf(failure, AtomicFileReadError);
		assert.strictEqual(failure.operation, operation);
		assert.strictEqual(failure.path, path);
		assert.include(failure.message, `atomic file read failed at ${operation} for "${path}"`);
	};

	it.effect("a failed readFile is the read step, its cause unchanged", () => {
		const error = injected("readFile", TARGET);
		return Effect.gen(function* () {
			const failure = yield* Effect.flip(AtomicFile.readText(TARGET));
			expectRead("read", failure, TARGET);
			assert.strictEqual(failure.cause, error);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath({ [TARGET]: "x" }, { faults: { readFile: () => Effect.fail(error) } }),
			),
		);
	});

	it.effect("an absent target is the read step with a NotFound cause", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(AtomicFile.readText(TARGET));
			expectRead("read", failure, TARGET);
			assert.strictEqual(failure.cause.reason._tag, "NotFound");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
	);

	it.effect("invalid UTF-8 is the decode step with InvalidData from AtomicFile", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(AtomicFile.readText(TARGET));
			expectRead("decode", failure, TARGET);
			if (failure.cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
			assert.strictEqual(failure.cause.reason._tag, "InvalidData");
			assert.strictEqual(failure.cause.reason.module, "AtomicFile");
		}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [TARGET]: new Uint8Array([0x61, 0xff]) }))),
	);

	describe("under confineTo", () => {
		const ROOT = "/root";
		const NESTED = "/root/sub/config.json";

		it.effect("a refusal is the confine step", () =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.readText(NESTED, { confineTo: ROOT }));
				expectRead("confine", failure, NESTED);
				if (failure.cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
				assert.strictEqual(failure.cause.reason._tag, "PermissionDenied");
				assert.strictEqual(failure.cause.reason.module, "AtomicFile");
				assert.strictEqual(failure.cause.reason.method, "readText");
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath({
						"/outside/config.json": "secret",
						[NESTED]: MemoryFileSystem.symlink("/outside/config.json"),
					}),
				),
			),
		);

		it.effect("an absent root is the confine step with a NotFound cause", () =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.readText("/nowhere/a.json", { confineTo: "/nowhere" }));
				expectRead("confine", failure, "/nowhere/a.json");
				assert.strictEqual(failure.cause.reason._tag, "NotFound");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [DIR]: MemoryFileSystem.directory() }))),
		);

		it.effect("an absent target inside the root is the read step, confined or resolved", () =>
			Effect.gen(function* () {
				const confined = yield* Effect.flip(AtomicFile.readText("/root/missing.json", { confineTo: ROOT }));
				expectRead("read", confined, "/root/missing.json");
				assert.strictEqual(confined.cause.reason._tag, "NotFound");
				const resolved = yield* Effect.flip(
					AtomicFile.readText("/root/missing.json", { confineTo: ROOT, links: "resolve" }),
				);
				expectRead("read", resolved, "/root/missing.json");
				assert.strictEqual(resolved.cause.reason._tag, "NotFound");
			}).pipe(Effect.provide(MemoryFileSystem.layerWithPath({ [ROOT]: MemoryFileSystem.directory() }))),
		);

		it.effect("a failed re-resolve after the read is the confine step, its cause unchanged", () => {
			const error = injected("realPath", NESTED);
			let calls = 0;
			return Effect.gen(function* () {
				const failure = yield* Effect.flip(AtomicFile.readText(NESTED, { confineTo: ROOT, links: "resolve" }));
				expectRead("confine", failure, NESTED);
				assert.strictEqual(failure.cause, error);
			}).pipe(
				Effect.provide(
					MemoryFileSystem.layerWithPath(
						{ [NESTED]: "inside" },
						{
							// The root's realPath, the target's, then the re-resolve after the read fails.
							faults: { realPath: () => (++calls === 3 ? Effect.fail(error) : undefined) },
						},
					),
				),
			);
		});
	});
});
