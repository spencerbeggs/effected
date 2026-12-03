// AtomicFile.update over a real in-memory volume: an exclusive-create sibling
// lock serializes cooperating writers, so two concurrent read-modify-writes
// both land, and the lock is released on success, failure and interruption.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem, Option, PlatformError } from "effect";
import { TestClock } from "effect/testing";
import type { AtomicFileUpdateCreateOptions, AtomicFileUpdateExistingOptions } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/config.json";
const LOCK = `${TARGET}.lock`;

const seeded = (seed: MemoryFileSystemSeed) => MemoryFileSystem.layerWithPath(seed);

/** A transform that yields to the scheduler and the real clock before answering, so two runs interleave. */
const increment = (text: string) => Effect.sleep("5 millis").pipe(Effect.as(String(Number(text) + 1)));

describe("AtomicFile.update", () => {
	it.live("two concurrent updates both land", () =>
		Effect.gen(function* () {
			yield* Effect.all([AtomicFile.update(TARGET, increment), AtomicFile.update(TARGET, increment)], {
				concurrency: "unbounded",
			});
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "2");
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.live("control: concurrent readText and write without the lock lose an edit", () =>
		Effect.gen(function* () {
			const naive = Effect.gen(function* () {
				const { text } = yield* AtomicFile.readText(TARGET);
				yield* AtomicFile.write(TARGET, yield* increment(text));
			});
			yield* Effect.all([naive, naive], { concurrency: "unbounded" });
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "1");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("replaces the file with the transform's text and removes the lock", () =>
		Effect.gen(function* () {
			let seen: string | undefined;
			yield* AtomicFile.update(TARGET, (text) => {
				seen = text;
				return Effect.succeed(text.replace("old", "new"));
			});
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(seen, '{"v":"old"}');
			assert.strictEqual(yield* fs.readFileString(TARGET), '{"v":"new"}');
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ [TARGET]: '{"v":"old"}' }))),
	);

	it.effect("a held lock beyond the timeout fails AtomicFileLockedError and is left in place", () =>
		Effect.gen(function* () {
			let called = false;
			const fiber = yield* AtomicFile.update(
				TARGET,
				() => {
					called = true;
					return Effect.succeed("mine");
				},
				{ lock: { timeout: "1 second" } },
			).pipe(Effect.flip, Effect.forkChild);
			yield* TestClock.adjust("2 seconds");
			const error = yield* Fiber.join(fiber);
			assert.strictEqual(error._tag, "AtomicFileLockedError");
			if (error._tag !== "AtomicFileLockedError") return;
			assert.strictEqual(error.path, TARGET);
			assert.strictEqual(error.lock, LOCK);
			assert.isFalse(called);
			const fs = yield* FileSystem.FileSystem;
			assert.isTrue(yield* fs.exists(LOCK));
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", [LOCK]: "" }))),
	);

	it.effect("a lock released within the timeout is acquired", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const fiber = yield* AtomicFile.update(TARGET, (text) => Effect.succeed(`${text}!`)).pipe(Effect.forkChild);
			yield* TestClock.adjust("100 millis");
			yield* fs.remove(LOCK);
			yield* TestClock.adjust("100 millis");
			yield* Fiber.join(fiber);
			assert.strictEqual(yield* fs.readFileString(TARGET), "0!");
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", [LOCK]: "" }))),
	);

	it.effect("honours a custom lock path", () =>
		Effect.gen(function* () {
			const custom = "/work/.config.lock";
			const fiber = yield* AtomicFile.update(TARGET, () => Effect.succeed("mine"), {
				lock: { path: custom, timeout: "50 millis" },
			}).pipe(Effect.flip, Effect.forkChild);
			yield* TestClock.adjust("1 second");
			const error = yield* Fiber.join(fiber);
			assert.strictEqual(error._tag, "AtomicFileLockedError");
			if (error._tag === "AtomicFileLockedError") assert.strictEqual(error.lock, custom);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", "/work/.config.lock": "" }))),
	);

	it.effect("interruption during the transform releases the lock and leaves the file", () =>
		Effect.gen(function* () {
			const started = yield* Deferred.make<void>();
			const fiber = yield* AtomicFile.update(TARGET, () =>
				Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never)),
			).pipe(Effect.forkChild);
			yield* Deferred.await(started);
			const fs = yield* FileSystem.FileSystem;
			assert.isTrue(yield* fs.exists(LOCK));
			yield* Fiber.interrupt(fiber);
			assert.isFalse(yield* fs.exists(LOCK));
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("a failing transform keeps its own error, leaves the file and releases the lock", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(AtomicFile.update(TARGET, () => Effect.fail("nope" as const)));
			assert.strictEqual(error, "nope");
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists(LOCK));
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("a change underneath fails AtomicFileChangedError and keeps the other writer's bytes", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* AtomicFile.update(TARGET, () =>
				fs.writeFileString(TARGET, "theirs").pipe(Effect.as("mine")),
			).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileChangedError");
			if (error._tag === "AtomicFileChangedError") assert.strictEqual(error.path, TARGET);
			assert.strictEqual(yield* fs.readFileString(TARGET), "theirs");
			assert.isFalse(yield* fs.exists(LOCK));
			const leftovers = (yield* fs.readDirectory("/work")).filter((name) => name.endsWith(".tmp"));
			assert.deepStrictEqual(leftovers, []);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("an absent file fails AtomicFileGoneError by default, creating nothing", () =>
		Effect.gen(function* () {
			let called = false;
			const error = yield* AtomicFile.update(TARGET, () => {
				called = true;
				return Effect.succeed("new");
			}).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileGoneError");
			if (error._tag === "AtomicFileGoneError") assert.strictEqual(error.path, TARGET);
			assert.isFalse(called);
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists(TARGET));
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ "/work/other": "" }))),
	);

	it.effect("a file removed during the transform fails AtomicFileGoneError and is not recreated", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* AtomicFile.update(TARGET, () => fs.remove(TARGET).pipe(Effect.as("mine"))).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileGoneError");
			assert.isFalse(yield* fs.exists(TARGET));
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("mayCreate: true hands an absent file to the transform as none and creates it", () =>
		Effect.gen(function* () {
			let seen: Option.Option<string> | undefined;
			yield* AtomicFile.update(
				TARGET,
				(text) => {
					seen = text;
					return Effect.succeed(Option.getOrElse(text, () => "fresh"));
				},
				{ mayCreate: true },
			);
			const fs = yield* FileSystem.FileSystem;
			assert.deepStrictEqual(seen, Option.none());
			assert.strictEqual(yield* fs.readFileString(TARGET), "fresh");
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(Effect.provide(seeded({ "/work/other": "" }))),
	);

	it.effect("mayCreate: true hands an existing file to the transform as some", () =>
		Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, (text) => Effect.succeed(`${Option.getOrElse(text, () => "")}+`), {
				mayCreate: true,
			});
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0+");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("mayCreate: true and a file created underneath fails AtomicFileChangedError", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const error = yield* AtomicFile.update(
				TARGET,
				() => fs.writeFileString(TARGET, "theirs").pipe(Effect.as("mine")),
				{ mayCreate: true },
			).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileChangedError");
			assert.strictEqual(yield* fs.readFileString(TARGET), "theirs");
		}).pipe(Effect.provide(seeded({ "/work/other": "" }))),
	);

	it.effect("options built apart from the call select their overload through the named types", () =>
		Effect.gen(function* () {
			// Options bound to an unannotated const widen mayCreate to boolean, as does a value typed as the shared
			// AtomicFileUpdateOptions, and match neither overload: the named types keep the literal.
			const existing: AtomicFileUpdateExistingOptions = { lock: { timeout: "1 second" } };
			const create: AtomicFileUpdateCreateOptions = { mayCreate: true };
			yield* AtomicFile.update(TARGET, (text: string) => Effect.succeed(`${text}+`), existing);
			yield* AtomicFile.update(
				"/work/new.json",
				(text: Option.Option<string>) => Effect.succeed(Option.getOrElse(text, () => "fresh")),
				create,
			);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0+");
			assert.strictEqual(yield* fs.readFileString("/work/new.json"), "fresh");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);

	it.effect("keeps a leading BOM through the transform", () =>
		Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, (text) => Effect.succeed(text.replace("a", "b")));
			const volume = yield* MemoryFileSystem.Volume;
			assert.deepStrictEqual([...(volume.bytes(TARGET) ?? [])], [0xef, 0xbb, 0xbf, 0x62]);
		}).pipe(Effect.provide(seeded({ [TARGET]: "﻿a" }))),
	);

	it.effect("confineTo confines the read, the write and the lock", () =>
		Effect.gen(function* () {
			yield* AtomicFile.update(TARGET, (text) => Effect.succeed(`${text}!`), { confineTo: "/work" });
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0!");
			const error = yield* AtomicFile.update(TARGET, (text) => Effect.succeed(text), {
				confineTo: "/work",
				lock: { path: "/elsewhere/config.lock" },
			}).pipe(Effect.flip);
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.strictEqual(error.operation, "lock");
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.module, "AtomicFile");
			assert.isFalse(yield* fs.exists("/elsewhere/config.lock"));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", "/elsewhere/keep": "" }))),
	);
});

const denied = (method: string, path: string) =>
	PlatformError.systemError({ _tag: "PermissionDenied", module: "FileSystem", method, pathOrDescriptor: path });

/** Run an update that is expected to fail, returning its error. */
const failed = (options?: AtomicFileUpdateExistingOptions) =>
	AtomicFile.update(TARGET, (text) => Effect.succeed(`${text}!`), options).pipe(Effect.flip);

// A filesystem failure says which step it came from, and keeps the PlatformError whole as its cause.
describe("AtomicFile.update failure steps", () => {
	it.effect("a failure creating the lock is the lock step", () =>
		Effect.gen(function* () {
			const error = yield* failed();
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.strictEqual(error.operation, "lock");
			assert.isUndefined(error.innerOperation);
			assert.strictEqual(error.path, TARGET);
			assert.strictEqual(error.cause.reason._tag, "PermissionDenied");
			assert.strictEqual(error.cause.reason.method, "writeFile");
			assert.include(error.message, "lock failed");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "0" },
					{ faults: { writeFile: (path) => (path === LOCK ? Effect.fail(denied("writeFile", path)) : undefined) } },
				),
			),
		),
	);

	it.effect("a failure reading the target is the read step, and the lock is released", () =>
		Effect.gen(function* () {
			const error = yield* failed();
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.strictEqual(error.operation, "read");
			assert.strictEqual(error.innerOperation, "read");
			assert.strictEqual(error.cause.reason.method, "readFile");
			assert.include(error.message, "read failed at read for");
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "0" },
					{ faults: { readFile: (path) => (path === TARGET ? Effect.fail(denied("readFile", path)) : undefined) } },
				),
			),
		),
	);

	it.effect("a failure writing is the write step, leaves the file and removes the temp", () =>
		Effect.gen(function* () {
			const error = yield* failed();
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.strictEqual(error.operation, "write");
			assert.strictEqual(error.innerOperation, "rename");
			assert.strictEqual(error.cause.reason.method, "rename");
			assert.include(error.message, "write failed at rename for");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
			assert.isFalse(yield* fs.exists(LOCK));
			assert.deepStrictEqual(
				(yield* fs.readDirectory("/work")).filter((name) => name.endsWith(".tmp")),
				[],
			);
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "0" },
					{ faults: { rename: (_from, to) => (to === TARGET ? Effect.fail(denied("rename", to)) : undefined) } },
				),
			),
		),
	);

	it.effect("a failure re-reading the target before the rename is the write step with no inner step", () => {
		let reads = 0;
		return Effect.gen(function* () {
			const error = yield* failed();
			assert.strictEqual(error._tag, "AtomicFileStepError");
			if (error._tag !== "AtomicFileStepError") return;
			assert.strictEqual(error.operation, "write");
			assert.isUndefined(error.innerOperation);
			assert.strictEqual(error.cause.reason.method, "readFile");
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "0" },
					{
						// The first readFile is readText's; the second is update's own comparison before the rename.
						faults: {
							readFile: (path) =>
								path === TARGET && ++reads === 2 ? Effect.fail(denied("readFile", path)) : undefined,
						},
					},
				),
			),
		);
	});

	it.effect("the transform's own PlatformError is never wrapped", () =>
		Effect.gen(function* () {
			const own = denied("custom", "/elsewhere");
			const error = yield* AtomicFile.update(TARGET, () => Effect.fail(own)).pipe(Effect.flip);
			assert.strictEqual(error, own);
		}).pipe(Effect.provide(seeded({ [TARGET]: "0" }))),
	);
});

// A lock is a regular file. Any other entry at the lock path is no lock a writer will release, so it fails at once
// with one answer instead of waiting out the timeout. These run under it.effect's TestClock, which never advances on
// its own: an update that waited would hang here, not pass.
describe("AtomicFile.update: an entry at the lock path that is not a lock file", () => {
	const conflictEntry = (options?: AtomicFileUpdateExistingOptions) =>
		Effect.gen(function* () {
			const error = yield* failed(options);
			assert.strictEqual(error._tag, "AtomicFileLockConflictError");
			if (error._tag !== "AtomicFileLockConflictError") return undefined;
			assert.strictEqual(error.path, TARGET);
			assert.strictEqual(error.lock, LOCK);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0");
			return error.entry;
		});

	it.effect("a directory fails at once and is left in place", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* conflictEntry(), "Directory");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual((yield* fs.stat(LOCK)).type, "Directory");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", [LOCK]: MemoryFileSystem.directory() }))),
	);

	it.effect("a directory gets the same answer under confineTo", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* conflictEntry({ confineTo: "/work" }), "Directory");
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", [LOCK]: MemoryFileSystem.directory() }))),
	);

	it.effect("a symbolic link fails at once, its destination untouched", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* conflictEntry(), "SymbolicLink");
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString("/work/elsewhere"), "keep");
		}).pipe(
			Effect.provide(
				seeded({ [TARGET]: "0", "/work/elsewhere": "keep", [LOCK]: MemoryFileSystem.symlink("/work/elsewhere") }),
			),
		),
	);

	it.effect("a dangling symbolic link fails at once and creates nothing at its destination", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* conflictEntry(), "SymbolicLink");
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists("/work/missing"));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", [LOCK]: MemoryFileSystem.symlink("/work/missing") }))),
	);

	it.effect("a symbolic link gets the same answer under confineTo, not a confinement refusal", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* conflictEntry({ confineTo: "/work" }), "SymbolicLink");
		}).pipe(
			Effect.provide(
				seeded({ [TARGET]: "0", "/work/elsewhere": "keep", [LOCK]: MemoryFileSystem.symlink("/work/elsewhere") }),
			),
		),
	);

	it.effect("any other kind of entry (a FIFO, a socket, a device) fails at once, named by its type", () =>
		Effect.gen(function* () {
			for (const entry of ["FIFO", "Socket", "CharacterDevice", "BlockDevice"] as const) {
				const found = yield* conflictEntry().pipe(
					Effect.provide(seeded({ [TARGET]: "0", [LOCK]: MemoryFileSystem.special(entry) })),
				);
				assert.strictEqual(found, entry);
			}
		}),
	);

	it.effect("a lock released between the create and the lstat is retried and taken", () =>
		Effect.gen(function* () {
			// The retry waits one interval on the TestClock.
			const fiber = yield* AtomicFile.update(TARGET, (text) => Effect.succeed(`${text}!`)).pipe(Effect.forkChild);
			yield* TestClock.adjust("100 millis");
			yield* Fiber.join(fiber);
			const fs = yield* FileSystem.FileSystem;
			assert.strictEqual(yield* fs.readFileString(TARGET), "0!");
			assert.isFalse(yield* fs.exists(LOCK));
		}).pipe(
			Effect.provide(
				MemoryFileSystem.layerWithPath(
					{ [TARGET]: "0", [LOCK]: "" },
					{
						// The holder releases just as the waiter looks: the lstat finds nothing.
						faults: (base) => ({
							lstat: (path) => (path === LOCK ? Effect.andThen(base.remove(path), base.lstat(path)) : undefined),
						}),
					},
				),
			),
		),
	);
});
