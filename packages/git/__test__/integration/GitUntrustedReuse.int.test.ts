// @module-tag int
// Untrusted mode's opt-in discovery reuse (`untrusted: { reuse: "scope" }`) against a REAL git, counted with
// GitFixture.recordSpawns. A discovery read is one of the three spawns the mode runs before a member: the config
// listing (`--show-scope`), the work-tree root (`--show-toplevel`) and the root's `.gitmodules` (`--get-regexp`, or
// with no such file the `cat-file --batch-check` that finds git's fallback in the index or HEAD).
// Every count is set beside its control: the same calls under `untrusted: true` pay the reads once per call.
//
// The marker tests prove a cached spawn still carries the overrides: a repository filter whose clean command
// writes a marker stays blocked on every call, and a filter a mutating member adds mid-scope is blocked too, which
// it is only when the mutation cleared the cache. Each has a positive control in which the marker IS written.

import { chmodSync, existsSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { vi } from "vitest";
import type { GitShape } from "../../src/Git.js";
import { Git } from "../../src/Git.js";
import type { GitSpawn } from "../../src/testing.js";
import { GitFixture } from "../../src/testing.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

// The second layer on its own: these suites plant one hostile key per vector, which the first layer (the allow-list)
// refuses outright; the internal reference switches that layer off so each override is shown against real git. The
// first layer's own coverage is GitUntrustedInventory.test.ts and integration/GitUntrustedConfig.int.test.ts.
// protocol.file.allow=always is the user's own allowance of the local transport, which untrusted mode's
// GIT_PROTOCOL_FROM_USER=0 otherwise refuses.
const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const REUSE = { untrusted: { reuse: "scope" } } as const;
const EVERY_SPAWN = { untrusted: true } as const;

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-reuse-" }));

/** A checkout of a seeded remote, `f.txt` assigned the `evil` filter, at `<dir>/<name>`. */
const checkout = (name: string) =>
	Effect.gen(function* () {
		const path = yield* Path.Path;
		const dir = yield* tempDir;
		const remote = yield* GitFixture.makeRemote(dir, { ".gitattributes": "f.txt filter=evil\n", "f.txt": "f\n" });
		yield* GitFixture.git(dir, ["clone", "-q", remote.url, name]);
		return { dir, repo: path.join(dir, name) };
	});

/** The discovery reads among `spawns`, git's own children left out. */
const discoveryReads = (spawns: ReadonlyArray<GitSpawn>) =>
	spawns.filter(
		(spawn) =>
			!spawn.child &&
			(spawn.argv.includes("--show-scope") ||
				spawn.argv.includes("--show-toplevel") ||
				spawn.argv.some((arg) => arg.endsWith("/.gitmodules")) ||
				// With no .gitmodules file in the work tree, git's fallback: the index entry, else HEAD's.
				(spawn.argv.includes("cat-file") && spawn.argv.includes("--batch-check"))),
	);

/** A clean-filter script that appends to `marker` and passes stdin through. */
const markerFilter = (dir: string, marker: string) => {
	const file = `${dir}/clean.sh`;
	writeFileSync(file, `#!/bin/sh\necho clean >> '${marker}'\ncat\n`);
	chmodSync(file, 0o755);
	return file;
};

let stale = 0;
/** A new, old mtime on `f.txt`, so the next status must re-hash it through its clean filter. */
const staleStat = (repo: string) =>
	Effect.sync(() => {
		const when = new Date(Date.UTC(2001, 0, 1) + ++stale * 60_000);
		utimesSync(`${repo}/f.txt`, when, when);
	});

describe("untrusted reuse: discovery reads per scope (real git)", () => {
	it.effect("N member calls in one reuse scope cost the three discovery reads once", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const calls = Effect.gen(function* () {
				yield* git.lsFiles(repo);
				yield* git.revParse(repo, "HEAD");
				yield* git.status(repo);
				yield* git.lsFiles(repo);
			});
			const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(calls, REUSE));
			assert.lengthOf(discoveryReads(spawns), 3);
			assert.lengthOf(
				spawns.filter((spawn) => !spawn.child),
				4 + 3,
			);
			// Every member spawn still carries the fixed overrides.
			for (const spawn of spawns.filter((candidate) => !candidate.child)) {
				assert.include(spawn.argv, "core.fsmonitor=false");
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("without reuse the same N calls cost the reads N times", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const calls = Effect.gen(function* () {
				yield* git.lsFiles(repo);
				yield* git.revParse(repo, "HEAD");
				yield* git.status(repo);
				yield* git.lsFiles(repo);
			});
			const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(calls, EVERY_SPAWN));
			assert.lengthOf(discoveryReads(spawns), 4 * 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a mutating member in the scope forces one re-read for the next call", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const calls = Effect.gen(function* () {
				yield* git.lsFiles(repo);
				yield* git.lsFiles(repo);
				yield* git.configSet(repo, "reuse.probe", "1");
				yield* git.lsFiles(repo);
				yield* git.lsFiles(repo);
			});
			const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(calls, REUSE));
			// Filled once, cleared by configSet (whose own spawn used the cache), refilled once.
			assert.lengthOf(discoveryReads(spawns), 2 * 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("two repositories in one scope never share an entry; two directories in one repository do", () =>
		Effect.gen(function* () {
			const first = yield* checkout("first");
			const second = yield* checkout("second");
			const git = yield* Git;
			const calls = Effect.gen(function* () {
				yield* git.lsFiles(first.repo);
				yield* git.lsFiles(second.repo);
				yield* git.lsFiles(first.repo);
				yield* git.lsFiles(second.repo);
			});
			const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(calls, REUSE));
			assert.lengthOf(discoveryReads(spawns), 2 * 3);

			const fs = yield* FileSystem.FileSystem;
			yield* fs.makeDirectory(`${first.repo}/sub`);
			const [, shared] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(
					Effect.gen(function* () {
						yield* git.lsFiles(first.repo);
						yield* git.lsFiles(`${first.repo}/sub`);
					}),
					REUSE,
				),
			);
			// The second directory costs its own root lookup only.
			const reads = discoveryReads(shared);
			assert.lengthOf(reads, 3 + 1);
			assert.isTrue(reads.at(-1)?.argv.includes("--show-toplevel"));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("concurrent calls in one scope fill the entry once", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const [, spawns] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(
					Effect.all([git.lsFiles(repo), git.lsFiles(repo), git.revParse(repo, "HEAD"), git.lsFiles(repo)], {
						concurrency: "unbounded",
					}),
					REUSE,
				),
			);
			assert.lengthOf(discoveryReads(spawns), 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("each run of a reuse-wrapped effect starts with an empty cache", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const wrapped = Git.withRunOptions(git.lsFiles(repo), REUSE);
			const [, spawns] = yield* GitFixture.recordSpawns(Effect.zip(wrapped, wrapped));
			assert.lengthOf(discoveryReads(spawns), 2 * 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("nested scopes: true re-reads, a nested reuse starts its own cache, an unrelated option shares", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const count = <A, E, R>(inner: Effect.Effect<A, E, R>) =>
				Effect.map(
					GitFixture.recordSpawns(
						Git.withRunOptions(
							Effect.gen(function* () {
								yield* git.lsFiles(repo);
								yield* inner;
								yield* inner;
								yield* git.lsFiles(repo);
							}),
							REUSE,
						),
					),
					([, spawns]) => discoveryReads(spawns).length,
				);
			// Outer fill only: the inner scope without `untrusted` shares it.
			assert.strictEqual(yield* count(Git.withRunOptions(git.lsFiles(repo), { timeout: "20 seconds" })), 3);
			// `false` cannot switch the mode off, and shares too.
			assert.strictEqual(yield* count(Git.withRunOptions(git.lsFiles(repo), { untrusted: false })), 3);
			// `true` re-reads on each of its two calls; the outer cache survives it.
			assert.strictEqual(yield* count(Git.withRunOptions(git.lsFiles(repo), EVERY_SPAWN)), 3 + 2 * 3);
			// A nested reuse fills its own cache once per run of the inner effect.
			assert.strictEqual(yield* count(Git.withRunOptions(git.lsFiles(repo), REUSE)), 3 + 2 * 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a mutating member in a nested scope clears the enclosing scope's cache", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const [, spawns] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(
					Effect.gen(function* () {
						yield* git.lsFiles(repo);
						yield* Git.withRunOptions(git.configSet(repo, "reuse.probe", "1"), REUSE);
						yield* git.lsFiles(repo);
					}),
					REUSE,
				),
			);
			// Outer fill, the inner scope's own fill for configSet, the outer refill.
			assert.lengthOf(discoveryReads(spawns), 3 * 3);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a failed discovery read fails the call and caches nothing", () =>
		Effect.gen(function* () {
			const { repo } = yield* checkout("one");
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const config = `${repo}/.git/config`;
			const good = yield* fs.readFileString(config);
			const [, spawns] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(
					Effect.gen(function* () {
						yield* fs.writeFileString(config, `${good}[broken\n`);
						const exit = yield* Effect.exit(git.lsFiles(repo));
						assert.strictEqual(exit._tag, "Failure");
						yield* fs.writeFileString(config, good);
						yield* git.lsFiles(repo);
						yield* git.lsFiles(repo);
					}),
					REUSE,
				),
			);
			// The failed attempt dies at its first read (the root lookup) and keeps nothing: the next call reads
			// all three again, the one after none.
			assert.lengthOf(discoveryReads(spawns), 1 + 3);
			assert.lengthOf(
				spawns.filter((spawn) => !spawn.child && spawn.argv.includes("ls-files")),
				2,
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("untrusted reuse: the overrides still apply on a cached spawn (real git)", () => {
	const statusThrice = (git: GitShape, repo: string) =>
		Effect.gen(function* () {
			for (let call = 0; call < 3; call++) {
				yield* staleStat(repo);
				yield* git.status(repo);
			}
		});

	it.effect("a repository filter writing a marker stays blocked on every call; it fires without the mode", () =>
		Effect.gen(function* () {
			const { dir, repo } = yield* checkout("filtered");
			const marker = `${dir}/clean.marker`;
			yield* GitFixture.git(repo, ["config", "filter.evil.clean", markerFilter(dir, marker)]);
			const git = yield* Git;

			const [, spawns] = yield* GitFixture.recordSpawns(Git.withRunOptions(statusThrice(git, repo), REUSE));
			assert.lengthOf(discoveryReads(spawns), 3);
			assert.isFalse(existsSync(marker));

			yield* statusThrice(git, repo);
			assert.isTrue(existsSync(marker));
			rmSync(marker, { force: true });
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a filter a mutating member adds mid-scope is blocked: the mutation cleared the cache", () =>
		Effect.gen(function* () {
			const { dir, repo } = yield* checkout("added");
			const marker = `${dir}/clean.marker`;
			const script = markerFilter(dir, marker);
			const git = yield* Git;

			yield* Git.withRunOptions(
				Effect.gen(function* () {
					yield* staleStat(repo);
					yield* git.status(repo);
					yield* git.configSet(repo, "filter.evil.clean", script);
					yield* staleStat(repo);
					yield* git.status(repo);
				}),
				REUSE,
			);
			assert.isFalse(existsSync(marker));

			// Control: the filter is live, and runs without the mode.
			yield* staleStat(repo);
			yield* git.status(repo);
			assert.isTrue(existsSync(marker));
			rmSync(marker, { force: true });
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
