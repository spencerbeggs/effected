import { assert, describe, it } from "@effect/vitest";
import * as AtomicFile from "@effected/files/AtomicFile";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, Layer } from "effect";
import * as ManagedSection from "../src/ManagedSection.js";
import { lines, section } from "./fixtures.js";

const ROOT = "/repo";
const LINKED = "/repo/.husky/pre-commit";
const OUTSIDE = "/outside/hook";
const OLD = lines("#!/bin/sh", "echo before", "");

const env = (links?: "follow" | "replace") =>
	ManagedSection.layerWith({ confineTo: ROOT, ...(links !== undefined && { links }) }).pipe(
		Layer.provideMerge(
			MemoryFileSystem.layerWithPath({
				[OUTSIDE]: OLD,
				[LINKED]: MemoryFileSystem.symlink(OUTSIDE),
				"/repo/.husky/plain": OLD,
				"/repo/escape": MemoryFileSystem.symlink("/outside"),
			}),
		),
	);

/** Asserts a write SectionFileError whose cause is AtomicFile's own confinement refusal. */
const assertRefused = (error: unknown) => {
	assert.instanceOf(error, ManagedSection.SectionFileError);
	assert.strictEqual((error as ManagedSection.SectionFileError).operation, "write");
	const failure = (error as ManagedSection.SectionFileError).cause;
	assert.instanceOf(failure, AtomicFile.AtomicFileWriteError);
	if (!(failure instanceof AtomicFile.AtomicFileWriteError)) return;
	assert.strictEqual(failure.operation, "confine");
	const cause = failure.cause;
	assert.strictEqual(cause.reason._tag, "PermissionDenied");
	if (cause.reason._tag === "BadArgument") return assert.fail("expected a SystemError");
	assert.strictEqual(cause.reason.module, "AtomicFile");
};

describe("ManagedSection confineTo", () => {
	it.effect("sync refuses a link at the file and leaves its destination alone", () =>
		Effect.gen(function* () {
			assertRefused(
				yield* Effect.flip((yield* ManagedSection.ManagedSection).sync(LINKED, section("tool", "echo hi"))),
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
			assert.strictEqual(volume.readLink(LINKED), OUTSIDE);
		}).pipe(Effect.provide(env())),
	);

	it.effect("sync refuses a file through a linked directory below the root", () =>
		Effect.gen(function* () {
			assertRefused(
				yield* Effect.flip(
					(yield* ManagedSection.ManagedSection).sync("/repo/escape/hook", section("tool", "echo hi")),
				),
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
		}).pipe(Effect.provide(env())),
	);

	it.effect("sync refuses a file outside the root", () =>
		Effect.gen(function* () {
			assertRefused(
				yield* Effect.flip((yield* ManagedSection.ManagedSection).sync(OUTSIDE, section("tool", "echo hi"))),
			);
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
		}).pipe(Effect.provide(env())),
	);

	it.effect("sync inside the root succeeds", () =>
		Effect.gen(function* () {
			yield* (yield* ManagedSection.ManagedSection).sync("/repo/.husky/plain", section("tool", "echo hi"));
			const volume = yield* MemoryFileSystem.Volume;
			assert.include(volume.text("/repo/.husky/plain") ?? "", "echo hi");
		}).pipe(Effect.provide(env())),
	);

	it.effect('with links: "replace", sync replaces the link under confinement', () =>
		Effect.gen(function* () {
			yield* (yield* ManagedSection.ManagedSection).sync(LINKED, section("tool", "echo hi"));
			const volume = yield* MemoryFileSystem.Volume;
			assert.strictEqual(volume.text(OUTSIDE), OLD);
			assert.strictEqual(volume.lstat(LINKED)?.kind, "file");
		}).pipe(Effect.provide(env("replace"))),
	);

	it.effect('links: "follow" with confineTo is a defect', () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(
				(yield* ManagedSection.ManagedSection).sync("/repo/.husky/plain", section("tool", "echo hi")),
			);
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
		}).pipe(Effect.provide(env("follow"))),
	);
});
