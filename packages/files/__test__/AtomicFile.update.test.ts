// AtomicFile.update over a real in-memory volume: an exclusive-create sibling
// lock serializes cooperating writers, so two concurrent read-modify-writes
// both land, and the lock is released on success, failure and interruption.

import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { Deferred, Effect, Fiber, FileSystem, Option } from "effect";
import { TestClock } from "effect/testing";
import { AtomicFile } from "../src/index.js";

const TARGET = "/work/config.json";
const LOCK = `${TARGET}.lock`;

const seeded = (seed: Record<string, string>) => MemoryFileSystem.layerWithPath(seed);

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
			assert.strictEqual(error._tag, "PlatformError");
			if (error._tag !== "PlatformError") return;
			assert.strictEqual(error.reason._tag, "PermissionDenied");
			assert.isFalse(yield* fs.exists("/elsewhere/config.lock"));
		}).pipe(Effect.provide(seeded({ [TARGET]: "0", "/elsewhere/keep": "" }))),
	);
});
