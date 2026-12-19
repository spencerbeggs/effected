// The typed failures of AtomicFile.write and AtomicFile.readText: each step a
// fault reaches is named in `operation`, the target as passed in `path`, and
// the injected PlatformError is the `cause`, the same object.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemFaults, MemoryFileSystemFaultsFactory, MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { FileSystem, Path } from "effect";
import { Effect, Option, PlatformError } from "effect";
import type {
	AtomicFileBytesError,
	AtomicFileNotRegularError,
	AtomicFileReadStep,
	AtomicFileWriteStep,
} from "../src/index.js";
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

describe("isConfinementRefusal tells a refusal from every other failure", () => {
	const ROOT = "/work";
	const OUTSIDE = "/elsewhere/config.json";
	const seed: MemoryFileSystemSeed = { [TARGET]: "old", [OUTSIDE]: "theirs" };
	const provided = (faults?: MemoryFileSystemFaults) =>
		Effect.provide(MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults }));
	/** The filesystem's own refusal: the same tag as a confinement refusal, from another module. */
	const denied = PlatformError.systemError({
		_tag: "PermissionDenied",
		module: "FileSystem",
		method: "access",
		pathOrDescriptor: TARGET,
	});

	it.effect("a refused confined write is one, by the getter and by the predicate on its cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(OUTSIDE, "new", { confineTo: ROOT }));
			assert.strictEqual(error.operation, "confine");
			assert.isTrue(error.isConfinementRefusal);
			assert.isTrue(AtomicFile.isConfinementRefusal(error.cause));
		}).pipe(provided()),
	);

	it.effect("a refused confined read is one", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readText(OUTSIDE, { confineTo: ROOT }));
			assert.strictEqual(error.operation, "confine");
			assert.isTrue(error.isConfinementRefusal);
			assert.isTrue(AtomicFile.isConfinementRefusal(error.cause));
		}).pipe(provided()),
	);

	it.effect("a refused read under links: resolve is one", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.readText(OUTSIDE, { confineTo: ROOT, links: "resolve" }));
			assert.isTrue(error.isConfinementRefusal);
		}).pipe(provided()),
	);

	it.effect("a failed call inside the check is `confine` and is not a refusal", () =>
		Effect.gen(function* () {
			const write = yield* Effect.flip(AtomicFile.write("/absent/config.json", "new", { confineTo: "/absent" }));
			assert.strictEqual(write.operation, "confine");
			assert.strictEqual(write.cause.reason._tag, "NotFound");
			assert.isFalse(write.isConfinementRefusal);
			const read = yield* Effect.flip(AtomicFile.readText("/absent/config.json", { confineTo: "/absent" }));
			assert.strictEqual(read.operation, "confine");
			assert.isFalse(read.isConfinementRefusal);
		}).pipe(provided()),
	);

	it.effect("an ordinary write failure is not one, the filesystem's own PermissionDenied included", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.write(TARGET, "new", { confineTo: ROOT }));
			assert.strictEqual(error.operation, "access");
			assert.strictEqual(error.cause, denied);
			assert.isFalse(error.isConfinementRefusal);
			assert.isFalse(AtomicFile.isConfinementRefusal(error.cause));
		}).pipe(provided({ access: () => Effect.fail(denied) })),
	);

	it.effect("an ordinary read failure is not one", () =>
		Effect.gen(function* () {
			const absent = yield* Effect.flip(AtomicFile.readText("/work/absent.json", { confineTo: ROOT }));
			assert.strictEqual(absent.operation, "read");
			assert.isFalse(absent.isConfinementRefusal);
			const invalid = yield* Effect.flip(AtomicFile.readText("/work/binary", { confineTo: ROOT }));
			// The decode failure is this package's own error too, and still not a refusal.
			assert.strictEqual(invalid.operation, "decode");
			assert.isFalse(invalid.isConfinementRefusal);
		}).pipe(
			Effect.provide(MemoryFileSystem.layerWithPath({ ...seed, "/work/binary": new Uint8Array([0xff, 0xfe, 0x00]) })),
		),
	);

	it.effect("unwrapping to the cause keeps a PlatformError channel, and the predicate still answers", () =>
		Effect.gen(function* () {
			// The annotations are the assertion: a caller that publishes PlatformError keeps it by failing with the cause.
			const mapped: Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =
				AtomicFile.write(OUTSIDE, "new", { confineTo: ROOT }).pipe(Effect.mapError((error) => error.cause));
			const caught: Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =
				AtomicFile.write(OUTSIDE, "new", { confineTo: ROOT }).pipe(
					Effect.catchTag("AtomicFileWriteError", (error) => Effect.fail(error.cause)),
				);
			for (const unwrapped of [mapped, caught]) {
				const cause = yield* Effect.flip(unwrapped);
				assert.strictEqual(cause._tag, "PlatformError");
				assert.strictEqual(cause.reason._tag, "PermissionDenied");
				assert.isTrue(AtomicFile.isConfinementRefusal(cause));
			}
		}).pipe(provided()),
	);

	it.effect("makeParents' PlatformError answers through the predicate", () =>
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(AtomicFile.makeParents("/elsewhere/a/b.json", { confineTo: ROOT }));
			assert.isTrue(AtomicFile.isConfinementRefusal(refusal));
			const missing = yield* Effect.flip(AtomicFile.makeParents("/absent/a/b.json", { confineTo: "/absent" }));
			assert.isFalse(AtomicFile.isConfinementRefusal(missing));
		}).pipe(provided()),
	);

	it.effect("create, readBytes, withLock and update refusals are ones", () =>
		Effect.gen(function* () {
			const created = yield* Effect.flip(AtomicFile.create("/elsewhere/new.json", "x", { confineTo: ROOT }));
			assert.strictEqual(created._tag, "AtomicFileCreateError");
			if (created._tag === "AtomicFileCreateError") assert.isTrue(created.isConfinementRefusal);

			const bytes = yield* Effect.flip(AtomicFile.readBytes(OUTSIDE, { maxBytes: 8, confineTo: ROOT }));
			assert.strictEqual(bytes._tag, "AtomicFileBytesError");
			if (bytes._tag === "AtomicFileBytesError") assert.isTrue(bytes.isConfinementRefusal);

			const locked = yield* Effect.flip(AtomicFile.withLock("/elsewhere/x.lock", Effect.void, { confineTo: ROOT }));
			assert.strictEqual(locked._tag, "AtomicFileLockError");
			if (locked._tag === "AtomicFileLockError") assert.isTrue(locked.isConfinementRefusal);

			const updated = yield* Effect.flip(
				AtomicFile.update(OUTSIDE, (text) => Effect.succeed(text), { confineTo: ROOT }),
			);
			assert.strictEqual(updated._tag, "AtomicFileStepError");
			if (updated._tag === "AtomicFileStepError") assert.isTrue(updated.isConfinementRefusal);
		}).pipe(provided()),
	);

	it.effect("create, readBytes and update failures that are not refusals are not ones", () =>
		Effect.gen(function* () {
			const created = yield* Effect.flip(AtomicFile.create("/work/gone/new.json", "x"));
			assert.strictEqual(created._tag, "AtomicFileCreateError");
			if (created._tag === "AtomicFileCreateError") assert.isFalse(created.isConfinementRefusal);

			const bytes = yield* Effect.flip(AtomicFile.readBytes("/work/absent.json", { maxBytes: 8 }));
			assert.strictEqual(bytes._tag, "AtomicFileBytesError");
			if (bytes._tag === "AtomicFileBytesError") assert.isFalse(bytes.isConfinementRefusal);

			const locked = yield* Effect.flip(AtomicFile.withLock("/work/gone/x.lock", Effect.void));
			assert.strictEqual(locked._tag, "AtomicFileLockError");
			if (locked._tag === "AtomicFileLockError") assert.isFalse(locked.isConfinementRefusal);

			const updated = yield* Effect.flip(AtomicFile.update("/work/gone/config.json", (text) => Effect.succeed(text)));
			assert.strictEqual(updated._tag, "AtomicFileStepError");
			if (updated._tag === "AtomicFileStepError") assert.isFalse(updated.isConfinementRefusal);
		}).pipe(provided()),
	);
});

describe("refusalReason says which confinement rule refused", () => {
	const confine = { confineTo: "/work" };
	const resolve = { confineTo: "/work", links: "resolve" } as const;
	const seed: MemoryFileSystemSeed = {
		"/work/a.md": "a",
		"/work/b.md": "b",
		"/elsewhere/a.md": "theirs",
		"/work/away.md": MemoryFileSystem.symlink("/elsewhere/a.md"),
		"/work/linked": MemoryFileSystem.symlink("/elsewhere"),
	};
	const provided = (faults?: MemoryFileSystemFaults) =>
		Effect.provide(MemoryFileSystem.layerWithPath(seed, faults === undefined ? {} : { faults }));

	it.effect("readBytes, by every rule of the check", () =>
		Effect.gen(function* () {
			const reasonOf = (target: string, options: { readonly confineTo: string; readonly links?: "resolve" }) =>
				AtomicFile.readBytes(target, { maxBytes: 8, ...options }).pipe(
					Effect.catchTag("AtomicFileNotRegularError", Effect.die),
					Effect.flip,
					Effect.map((error) => Option.getOrUndefined(error.refusalReason)),
				);
			assert.strictEqual(yield* reasonOf("/elsewhere/a.md", confine), "outside");
			assert.strictEqual(yield* reasonOf("/work/linked/a.md", confine), "linked-directory");
			assert.strictEqual(yield* reasonOf("/work/away.md", confine), "linked-target");
			assert.strictEqual(yield* reasonOf("/work/away.md", resolve), "resolves-outside");
		}).pipe(provided()),
	);

	it.effect("every other entry point, and makeParents through the static", () =>
		Effect.gen(function* () {
			const target = "/work/linked/new.md";
			const expected = Option.some("linked-directory" as const);
			assert.deepStrictEqual((yield* Effect.flip(AtomicFile.write(target, "x", confine))).refusalReason, expected);
			assert.deepStrictEqual((yield* Effect.flip(AtomicFile.readText(target, confine))).refusalReason, expected);
			const created = yield* Effect.flip(AtomicFile.create(target, "x", confine));
			assert.isTrue(created._tag === "AtomicFileCreateError" && Option.isSome(created.refusalReason));
			const locked = yield* Effect.flip(AtomicFile.withLock(target, Effect.void, confine));
			assert.isTrue(locked._tag === "AtomicFileLockError" && Option.isSome(locked.refusalReason));
			const updated = yield* Effect.flip(AtomicFile.update(target, (text) => Effect.succeed(text), confine));
			assert.strictEqual(updated._tag, "AtomicFileStepError");
			if (updated._tag === "AtomicFileStepError") assert.deepStrictEqual(updated.refusalReason, expected);
			const parents = yield* Effect.flip(AtomicFile.makeParents("/work/linked/x/new.md", confine));
			assert.deepStrictEqual(AtomicFile.refusalReason(parents), expected);
		}).pipe(provided()),
	);

	for (const method of ["readText", "readBytes"] as const) {
		it.effect(`${method}: a target that resolves elsewhere after the read is changed`, () => {
			let resolves = 0;
			const read: Effect.Effect<
				unknown,
				AtomicFileReadError | AtomicFileBytesError | AtomicFileNotRegularError,
				FileSystem.FileSystem | Path.Path
			> =
				method === "readText"
					? AtomicFile.readText("/work/a.md", resolve)
					: AtomicFile.readBytes("/work/a.md", { maxBytes: 8, ...resolve });
			return Effect.gen(function* () {
				const error = yield* Effect.flip(read);
				assert.notStrictEqual(error._tag, "AtomicFileNotRegularError");
				if (error._tag === "AtomicFileNotRegularError") return;
				assert.deepStrictEqual(error.refusalReason, Option.some("changed"));
			}).pipe(
				provided({
					realPath: (path) => {
						if (path !== "/work/a.md") return undefined;
						resolves += 1;
						return resolves === 1 ? undefined : Effect.succeed("/work/b.md");
					},
				}),
			);
		});
	}

	it.effect("is none for a failure that is not a refusal, and for another module's PermissionDenied", () =>
		Effect.gen(function* () {
			const absent = yield* Effect.flip(AtomicFile.readText("/work/absent.md", confine));
			assert.isTrue(Option.isNone(absent.refusalReason));
			const denied = PlatformError.systemError({
				_tag: "PermissionDenied",
				module: "FileSystem",
				method: "open",
				cause: { refusal: "outside" },
			});
			assert.isTrue(Option.isNone(AtomicFile.refusalReason(denied)));
		}).pipe(provided()),
	);
});
