// `danglingLink` on the read errors: a link to nothing told from a file that is not there.

import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import type { FileSystem, Path } from "effect";
import { Effect, Option } from "effect";
import type { AtomicFileBytesError, AtomicFileReadError } from "../src/index.js";
import { AtomicFile } from "../src/index.js";

const seed: MemoryFileSystemSeed = {
	"/root/a.md": "a",
	"/root/dir": MemoryFileSystem.directory(),
	"/root/gone.md": MemoryFileSystem.symlink("later.md"),
	"/root/gone": MemoryFileSystem.symlink("later"),
	"/root/chain.md": MemoryFileSystem.symlink("gone.md"),
	"/root/linked": MemoryFileSystem.symlink("dir"),
	"/root/out.md": MemoryFileSystem.symlink("/outside/later.md"),
	"/outside/there.md": "there",
	"/root/leak.md": MemoryFileSystem.symlink("/outside/there.md"),
};
const layer = MemoryFileSystem.layerWithPath(seed);
const confined = { confineTo: "/root" } as const;
const resolve = { confineTo: "/root", links: "resolve" } as const;

type Options = typeof confined | typeof resolve;
type Failure = Effect.Effect<AtomicFileReadError | AtomicFileBytesError, unknown, FileSystem.FileSystem | Path.Path>;
const reads: ReadonlyArray<readonly [string, string, (target: string, options: Options) => Failure]> = [
	["readText", "read", (target, options) => Effect.flip(AtomicFile.readText(target, options))],
	[
		"readBytes",
		"stat",
		(target, options) =>
			AtomicFile.readBytes(target, { ...options, maxBytes: 10 }).pipe(
				Effect.catchTag("AtomicFileNotRegularError", Effect.die),
				Effect.flip,
			),
	],
	[
		"readPrefix",
		"stat",
		(target, options) =>
			AtomicFile.readPrefix(target, { ...options, maxBytes: 10 }).pipe(
				Effect.catchTag("AtomicFileNotRegularError", Effect.die),
				Effect.flip,
			),
	],
];

for (const [name, step, failure] of reads) {
	describe(`${name}: danglingLink`, () => {
		for (const [what, target, dangling] of [
			["a dangling link at the target", "/root/gone.md", "/root/gone.md"],
			["a dangling directory above it", "/root/gone/x/y.md", "/root/gone"],
			["a chain, which names its first link", "/root/chain.md", "/root/chain.md"],
			["a file that is only missing", "/root/missing.md", undefined],
			["a missing directory", "/root/none/x.md", undefined],
			["a missing file under a link that resolves", "/root/linked/x.md", undefined],
		] as const) {
			it.effect(`resolve: ${what} is still NotFound at ${step}`, () =>
				Effect.gen(function* () {
					const error = yield* failure(target, resolve);
					assert.strictEqual(error.operation, step);
					assert.strictEqual(error.cause.reason._tag, "NotFound");
					assert.isFalse(error.isConfinementRefusal);
					assert.strictEqual(error.danglingLink, dangling);
					assert.strictEqual("danglingLink" in error, dangling !== undefined);
				}).pipe(Effect.provide(layer)),
			);
		}

		for (const [what, target, options, reason, dangling] of [
			["a dangling link out of the root", "/root/out.md", resolve, "resolves-outside", "/root/out.md"],
			["a live link out of the root", "/root/leak.md", resolve, "resolves-outside", undefined],
			["a dangling link, links unset", "/root/gone.md", confined, "linked-target", "/root/gone.md"],
			["a dangling directory, links unset", "/root/gone/x.md", confined, "linked-directory", "/root/gone"],
			["a live link, links unset", "/root/leak.md", confined, "linked-target", undefined],
		] as const) {
			it.effect(`a refusal carries it too: ${what}`, () =>
				Effect.gen(function* () {
					const error = yield* failure(target, options);
					assert.deepStrictEqual(error.refusalReason, Option.some(reason));
					assert.strictEqual(error.danglingLink, dangling);
				}).pipe(Effect.provide(layer)),
			);
		}
	});
}
