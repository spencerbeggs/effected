// The dying filesystem (#1617): `MemoryFileSystem.layerDying` dies on every
// `FileSystem` member with a defect naming the member and its paths, for a
// "this program touches no file" proof.

import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Sink, Stream } from "effect";
import * as MemoryFileSystem from "../src/MemoryFileSystem.js";

const functionMembers = (service: object): ReadonlyArray<string> =>
	Object.keys(service)
		.filter((key) => typeof (service as Record<string, unknown>)[key] === "function")
		.sort();

// Runs whatever a member returns: an Effect, a Stream (drained) or a Sink (fed one chunk).
const run = (value: unknown): Effect.Effect<unknown, unknown> =>
	Stream.isStream(value)
		? Stream.runDrain(value as Stream.Stream<unknown, unknown>)
		: Sink.isSink(value)
			? Stream.run(Stream.make(new Uint8Array([1])), value as Sink.Sink<unknown, Uint8Array, unknown, unknown, never>)
			: (value as Effect.Effect<unknown, unknown>);

const defectMessage = (exit: Exit.Exit<unknown, unknown>): string | undefined => {
	if (Exit.isSuccess(exit) || !Cause.hasDies(exit.cause) || Cause.hasFails(exit.cause)) return undefined;
	const defect = Cause.squash(exit.cause);
	return defect instanceof Error ? defect.message : undefined;
};

describe("MemoryFileSystem.layerDying", () => {
	it.effect("covers every FileSystem member core declares, and every member a memory volume has", () =>
		Effect.gen(function* () {
			const dying = yield* FileSystem.FileSystem;
			// `makeNoop` spells out every member core's `FileSystem` has, so a member core adds shows here.
			const core = functionMembers(FileSystem.makeNoop({}));
			assert.deepStrictEqual(functionMembers(dying), core);
			assert.deepStrictEqual(functionMembers(MemoryFileSystem.makeSync().fileSystem), core);
		}).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	);

	it.effect("every member dies with a defect naming the member and its path", () =>
		Effect.gen(function* () {
			const dying = yield* FileSystem.FileSystem;
			const members = functionMembers(dying);
			assert.isAbove(members.length, 30);
			for (const member of members) {
				const call = (dying as unknown as Record<string, (...args: ReadonlyArray<unknown>) => unknown>)[member];
				const exit = yield* Effect.exit(Effect.suspend(() => run(call?.("/forbidden", "/elsewhere"))));
				const message = defectMessage(exit);
				assert.isDefined(message, `${member} did not die`);
				assert.include(message, `FileSystem.${member} was called`, member);
				if (!member.startsWith("makeTemp")) assert.include(message, `"/forbidden"`, member);
			}
		}).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	);

	it.effect("names a derived member, never the core member it would run through", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const message = defectMessage(yield* Effect.exit(fs.readFileString("/a.txt")));
			assert.strictEqual(
				message,
				'MemoryFileSystem.layerDying: FileSystem.readFileString was called with "/a.txt", and this program must not touch the filesystem',
			);
		}).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	);

	it.effect("a defensive catch in the code under test cannot absorb it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const probe = fs.exists("/a.txt").pipe(Effect.catch(() => Effect.succeed(false)));
			assert.isDefined(defectMessage(yield* Effect.exit(probe)));
		}).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	);

	it.effect("positive control: a program that touches no file passes", () =>
		Effect.gen(function* () {
			yield* FileSystem.FileSystem;
			assert.strictEqual(yield* Effect.succeed(2), 2);
		}).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	);

	it.effect("why not layerNoop: its exists answers false and its remove succeeds, so a probe passes", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			assert.isFalse(yield* fs.exists("/a.txt"));
			yield* fs.remove("/a.txt");
		}).pipe(Effect.provide(FileSystem.layerNoop({}))),
	);
});
