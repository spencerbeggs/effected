// The `accept` option of `Walker.ascendToMarker` and `ascendToMarkerSync`: a
// marker the caller refuses does not stop the walk. Both forms read ONE memfs
// volume, the `Effect` one through `handle.layer` and the sync one through the
// handle's port, so each case pins the two against each other.
//
// Every entry is seeded as uid 0. `chown` hands some to `ME`, so "mine" is told
// from "planted" by a real `lstat`, never by a table in the test.

import { posix } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeedEntry } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { assertSame } from "@effected/testing";
import { Cause, Context, Effect, Exit, FileSystem, Layer, Option, Path, Schema } from "effect";
import type { WalkerSyncOps } from "../src/DescendSync.js";
import { Walker } from "../src/Walker.js";

const ME = 501;

const TREE: Readonly<Record<string, MemoryFileSystemSeedEntry>> = {
	"/home/me/repo/.git/HEAD": "ref",
	// A nested directory carrying a marker somebody else planted.
	"/home/me/repo/shared/.git/HEAD": "planted",
	"/home/me/repo/shared/work/x.ts": "",
	// Two markers in one directory: the first planted, the second mine.
	"/home/me/repo/both/.git/HEAD": "planted",
	"/home/me/repo/both/.hg/store": "",
	"/home/me/repo/both/work/x.ts": "",
	// A marker that is a link to a repository of mine.
	"/home/me/repo/linked/.git": MemoryFileSystem.symlink("/home/me/repo/.git"),
	"/home/me/repo/linked/work/x.ts": "",
	// A directory of somebody else's, holding an entry of mine.
	"/home/me/repo/theirs/.git": "gitdir: x",
	"/home/me/repo/theirs/work/x.ts": "",
	// Nothing below `/tmp` is acceptable at all.
	"/tmp/.git/HEAD": "planted",
	"/tmp/job/x.ts": "",
};

const MINE = ["/home/me/repo", "/home/me/repo/.git", "/home/me/repo/both", "/home/me/repo/both/.hg"];

const handle = MemoryFileSystem.makeSync(TREE);
const ops: WalkerSyncOps = { fileSystem: handle.sync, path: posix };

const platform = Layer.mergeAll(handle.layer, Path.layer);
const provided = Layer.mergeAll(
	platform,
	Layer.effectDiscard(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			for (const entry of [...MINE, "/home/me/repo/linked", "/home/me/repo/theirs/.git"])
				yield* fs.chown(entry, ME, 20);
		}),
	).pipe(Layer.provide(platform)),
);

/** The documented ownership rule: the directory and the entry itself are mine, and the entry is no link. */
const ownedBy = (uid: number) => (dir: string, marker: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const directory = yield* fs.stat(dir);
		const entry = yield* fs.lstat(path.join(dir, marker));
		return entry.type !== "SymbolicLink" && [directory, entry].every((info) => Option.contains(info.uid, uid));
	});

/** Every (directory, marker) an accept was asked about, answering from `refused`. */
const recording = (refused: ReadonlyArray<string>) => {
	const asked: Array<string> = [];
	return {
		asked,
		accept: (dir: string, marker: string): boolean => {
			const entry = `${dir}/${marker}`;
			asked.push(entry);
			return !refused.includes(entry);
		},
	};
};

class Denied extends Schema.TaggedError<Denied>()("Denied", { dir: Schema.String }) {}
class Policy extends Context.Service<Policy, { readonly allow: boolean }>()("test/Policy") {}

describe("Walker.ascendToMarker accept", () => {
	const cases: ReadonlyArray<
		readonly [
			name: string,
			start: string,
			markers: ReadonlyArray<string>,
			refused: ReadonlyArray<string>,
			chain: ReadonlyArray<string>,
			asked: ReadonlyArray<string>,
		]
	> = [
		[
			"stops at an accepted marker and asks about nothing above it",
			"/home/me/repo/shared/work",
			[".git"],
			[],
			["/home/me/repo/shared/work", "/home/me/repo/shared"],
			["/home/me/repo/shared/.git"],
		],
		[
			"climbs past a refused marker, keeping its directory in the chain",
			"/home/me/repo/shared/work",
			[".git"],
			["/home/me/repo/shared/.git"],
			["/home/me/repo/shared/work", "/home/me/repo/shared", "/home/me/repo"],
			["/home/me/repo/shared/.git", "/home/me/repo/.git"],
		],
		[
			"runs to the filesystem root when every marker is refused",
			"/tmp/job",
			[".git"],
			["/tmp/.git"],
			["/tmp/job", "/tmp", "/"],
			["/tmp/.git"],
		],
		[
			"asks about the next marker of the same directory after a refusal",
			"/home/me/repo/both/work",
			[".git", ".hg"],
			["/home/me/repo/both/.git"],
			["/home/me/repo/both/work", "/home/me/repo/both"],
			["/home/me/repo/both/.git", "/home/me/repo/both/.hg"],
		],
		[
			"does not ask about a second marker once the first is accepted",
			"/home/me/repo/both/work",
			[".hg", ".git"],
			[],
			["/home/me/repo/both/work", "/home/me/repo/both"],
			["/home/me/repo/both/.hg"],
		],
		[
			"never asks about a marker that does not exist",
			"/home/me/repo/shared/work",
			[".svn"],
			[],
			["/home/me/repo/shared/work", "/home/me/repo/shared", "/home/me/repo", "/home/me", "/home", "/"],
			[],
		],
	];
	for (const [name, start, markers, refused, chain, asked] of cases) {
		it.effect(name, () =>
			Effect.gen(function* () {
				const effect = recording(refused);
				const answer = yield* Walker.ascendToMarker(start, markers, {
					accept: (dir, marker) => Effect.sync(() => effect.accept(dir, marker)),
				});
				assert.deepStrictEqual(answer, chain);
				assert.deepStrictEqual(effect.asked, asked);

				const sync = recording(refused);
				assert.deepStrictEqual(Walker.ascendToMarkerSync(start, markers, { ...ops, accept: sync.accept }), chain);
				assert.deepStrictEqual(sync.asked, asked);
			}).pipe(Effect.provide(provided)),
		);
	}

	it.effect("keeps maxDepth beside accept", () =>
		Effect.gen(function* () {
			const chain = yield* Walker.ascendToMarker("/home/me/repo/shared/work", [".git"], {
				maxDepth: 2,
				accept: () => Effect.succeed(false),
			});
			assert.deepStrictEqual(chain, ["/home/me/repo/shared/work", "/home/me/repo/shared"]);
		}).pipe(Effect.provide(provided)),
	);

	it.effect("fails with the predicate's own error, asking about nothing further", () =>
		Effect.gen(function* () {
			const asked: Array<string> = [];
			const error = yield* Effect.flip(
				Walker.ascendToMarker("/home/me/repo/shared/work", [".git"], {
					accept: (dir) =>
						Effect.suspend(() => {
							asked.push(dir);
							return Effect.fail(Denied.make({ dir }));
						}),
				}),
			);
			assert.strictEqual(error._tag, "Denied");
			assert.strictEqual(error.dir, "/home/me/repo/shared");
			assert.deepStrictEqual(asked, ["/home/me/repo/shared"]);
		}).pipe(Effect.provide(provided)),
	);

	it.effect("leaves a predicate that throws a defect, and rethrows it from the sync form", () =>
		Effect.gen(function* () {
			const boom = (): never => {
				throw new Error("boom");
			};
			const exit = yield* Effect.exit(Walker.ascendToMarker("/tmp/job", [".git"], { accept: boom }));
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause) && !Cause.hasFails(exit.cause));
			assert.throws(() => Walker.ascendToMarkerSync("/tmp/job", [".git"], { ...ops, accept: boom }), /boom/);
		}).pipe(Effect.provide(provided)),
	);

	it.effect("carries the predicate's error and requirements in its type, and adds nothing without it", () =>
		Effect.gen(function* () {
			const plain = Walker.ascendToMarker("/tmp/job", [".git"], { maxDepth: 3 });
			assertSame<Effect.Error<typeof plain>, never>();
			assertSame<Effect.Services<typeof plain>, FileSystem.FileSystem | Path.Path>();
			const judged = Walker.ascendToMarker("/tmp/job", [".git"], {
				accept: (dir) =>
					Effect.flatMap(Policy, ({ allow }) => (allow ? Effect.succeed(true) : Effect.fail(Denied.make({ dir })))),
			});
			assertSame<Effect.Error<typeof judged>, Denied>();
			assertSame<Effect.Services<typeof judged>, FileSystem.FileSystem | Path.Path | Policy>();
			assert.deepStrictEqual(yield* judged.pipe(Effect.provideService(Policy, { allow: true })), ["/tmp/job", "/tmp"]);
		}).pipe(Effect.provide(provided)),
	);
});

describe("an ownership-aware repository root without git", () => {
	const mine = ownedBy(ME);
	const repositoryRoot = (start: string) =>
		Effect.gen(function* () {
			const dirs = yield* Walker.ascend(start);
			return yield* Walker.findRoot(dirs, (dir) => mine(dir, ".git"));
		});

	for (const planted of ["shared", "both", "linked", "theirs"]) {
		it.effect(`climbs past the ${planted} marker to my own repository`, () =>
			Effect.gen(function* () {
				const start = `/home/me/repo/${planted}/work`;
				assert.deepStrictEqual(yield* repositoryRoot(start), Option.some("/home/me/repo"));
				// The same predicate bounds a chain at the same directory.
				const chain = yield* Walker.ascendToMarker(start, [".git"], { accept: mine });
				assert.strictEqual(chain.at(-1), "/home/me/repo");
				// Control: unjudged, the planted marker stops the walk.
				const unjudged = yield* Walker.ascendToMarker(start, [".git"]);
				assert.strictEqual(unjudged.at(-1), `/home/me/repo/${planted}`);
			}).pipe(Effect.provide(provided)),
		);
	}

	it.effect("answers none where only a planted marker exists, though the chain runs to the root", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* repositoryRoot("/tmp/job"), Option.none());
			const chain = yield* Walker.ascendToMarker("/tmp/job", [".git"], { accept: mine });
			assert.strictEqual(chain.at(-1), "/");
		}).pipe(Effect.provide(provided)),
	);
});
