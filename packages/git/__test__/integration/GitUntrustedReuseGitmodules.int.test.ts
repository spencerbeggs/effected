// @module-tag int
// Untrusted mode's reuse scope against a branch-dependent `.gitmodules`: the work tree's `.gitmodules` feeds the
// overrides (a `submodule.<name>.ignore` pin for every submodule it names), and a checkout outside the kit changes it
// inside an open `reuse: "scope"` block. A cached spawn must carry the overrides the current `.gitmodules` calls for,
// under the allow-list and under pins alone. Real git; the vector is a nested repository's clean filter writing a
// marker, which runs only when a read descends into the submodule. Each test has its positive controls: the filter
// fires without the mode, and a fresh read under the mode blocks it.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { Git } from "../../src/Git.js";
import type { GitRunOptions, GitUntrustedOptions } from "../../src/GitRunOptions.js";
import type { GitSpawn } from "../../src/testing.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

/**
 * A clone whose default branch has no submodule and whose `with-sub` branch adds the nested repository `sub` as a
 * submodule `.gitmodules` asks git to descend into (`ignore = none`). The nested repository's own config runs a
 * marker-writing clean filter on a stat-dirty file; the checkout is left on the default branch.
 */
const fixture = Effect.fn("fixture")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-reuse-gitmodules-" });
	const remote = yield* GitFixture.makeRemote(dir, { "f.txt": "a\n" });
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	// A network origin: the allow-list refuses a local one in the repository's own config.
	yield* GitFixture.git(checkout, ["remote", "set-url", "origin", "https://example.invalid/r.git"]);
	const start = (yield* GitFixture.git(checkout, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
	const marker = path.join(dir, "marker");
	const clean = path.join(dir, "clean.sh");
	yield* fs.writeFileString(clean, `#!/bin/sh\necho clean >> '${marker}'\ncat\n`);
	yield* fs.chmod(clean, 0o755);

	const sub = path.join(checkout, "sub");
	yield* GitFixture.git(checkout, ["init", "-q", "sub"]);
	yield* fs.writeFileString(path.join(sub, "s.txt"), "s\n");
	yield* GitFixture.git(sub, ["add", "s.txt"]);
	yield* GitFixture.git(sub, ["commit", "-qm", "s"]);
	yield* GitFixture.git(sub, ["config", "filter.planted.clean", clean]);
	yield* fs.makeDirectory(path.join(sub, ".git", "info"), { recursive: true });
	yield* fs.writeFileString(path.join(sub, ".git", "info", "attributes"), "* filter=planted\n");

	yield* GitFixture.git(checkout, ["checkout", "-q", "-b", "with-sub"]);
	yield* fs.writeFileString(
		path.join(checkout, ".gitmodules"),
		'[submodule "sub"]\n\tpath = sub\n\turl = https://example.invalid/sub.git\n\tignore = none\n',
	);
	yield* GitFixture.git(checkout, ["add", ".gitmodules", "sub"]);
	yield* GitFixture.git(checkout, ["commit", "-qm", "add sub"]);
	yield* GitFixture.git(checkout, ["checkout", "-q", start]);
	return { checkout, marker, start, dirty: touch(path.join(sub, "s.txt")) };
});

let stamp = 1_000_000_000;

/**
 * Makes the nested repository's file stat-dirty with unchanged content, so a descent must hash it through the clean
 * filter: a fresh mtime each time, because a read without the mode refreshes the nested index.
 */
const touch = (file: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => {
		stamp += 1000;
		return fs.utimes(file, new Date(stamp * 1000), new Date(stamp * 1000));
	});

const ran = (marker: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(marker));

const clear = (marker: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(marker, { force: true }));

/** Each first layer: its name, its reuse-scope options and its options without reuse. */
const modes: ReadonlyArray<readonly [string, GitUntrustedOptions, NonNullable<GitRunOptions["untrusted"]>]> = [
	["the allow-list", { reuse: "scope" }, true],
	["pins alone", { reuse: "scope", repositoryConfig: "pin" }, { repositoryConfig: "pin" }],
];

describe("untrusted mode's reuse scope follows a .gitmodules a checkout changes (real git)", () => {
	for (const [name, untrusted] of modes) {
		it.effect(`${name}: a submodule a checkout adds mid-scope is pinned, and its program never runs`, () =>
			Effect.gen(function* () {
				const git = yield* Git;
				const { checkout, marker, start, dirty } = yield* fixture();

				// Controls: on the submodule branch, a read without the mode descends and runs the filter; a fresh
				// read under the mode does not.
				yield* GitFixture.git(checkout, ["checkout", "-q", "with-sub"]);
				yield* dirty;
				yield* git.status(checkout);
				assert.isTrue(yield* ran(marker));
				yield* clear(marker);
				yield* dirty;
				yield* Git.withRunOptions(git.status(checkout), { untrusted });
				assert.isFalse(yield* ran(marker), "a fresh read under the mode");
				yield* GitFixture.git(checkout, ["checkout", "-q", start]);
				yield* dirty;

				// One scope: the overrides are read with no .gitmodules, then a checkout outside the kit adds one.
				yield* Git.withRunOptions(
					Effect.gen(function* () {
						yield* git.status(checkout);
						yield* GitFixture.git(checkout, ["checkout", "-q", "with-sub"]);
						yield* git.status(checkout);
					}),
					{ untrusted },
				);
				assert.isFalse(yield* ran(marker), "a read reusing the scope's overrides");
			}).pipe(Effect.provide(FixtureLayer)),
		);
	}
	for (const [name, scoped, fresh] of modes) {
		it.effect(`${name}: with no .gitmodules file, the index entry's submodules are pinned, then HEAD's`, () =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { checkout, marker, dirty } = yield* fixture();
				yield* GitFixture.git(checkout, ["checkout", "-q", "with-sub"]);
				yield* fs.remove(path.join(checkout, ".gitmodules"));

				// The index still holds .gitmodules. Control: without the mode git reads it there and descends.
				for (const step of ["index", "HEAD"] as const) {
					if (step === "HEAD") yield* GitFixture.git(checkout, ["rm", "-q", "--cached", ".gitmodules"]);
					yield* clear(marker);
					yield* dirty;
					yield* git.status(checkout);
					assert.isTrue(yield* ran(marker), `${step}: the control descends`);
					yield* clear(marker);
					yield* dirty;
					yield* Git.withRunOptions(git.status(checkout), { untrusted: fresh });
					assert.isFalse(yield* ran(marker), `${step}: a read under the mode`);
				}
			}).pipe(Effect.provide(FixtureLayer)),
		);

		it.effect(`${name}: a reuse scope never reuses settings read from the index`, () =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { checkout } = yield* fixture();
				yield* GitFixture.git(checkout, ["checkout", "-q", "with-sub"]);
				yield* fs.remove(path.join(checkout, ".gitmodules"));
				const lookups = (spawns: ReadonlyArray<GitSpawn>) =>
					spawns.filter((spawn) => !spawn.child && spawn.argv.includes("cat-file")).length;

				const [, fromIndex] = yield* GitFixture.recordSpawns(
					Git.withRunOptions(Effect.all([git.lsFiles(checkout), git.lsFiles(checkout)]), { untrusted: scoped }),
				);
				assert.strictEqual(lookups(fromIndex), 2);
				// Control: with no .gitmodules anywhere, the same scope looks once.
				yield* GitFixture.git(checkout, ["rm", "-q", "--cached", ".gitmodules"]);
				yield* GitFixture.git(checkout, ["commit", "-qm", "drop .gitmodules"]);
				const [, nowhere] = yield* GitFixture.recordSpawns(
					Git.withRunOptions(Effect.all([git.lsFiles(checkout), git.lsFiles(checkout)]), { untrusted: scoped }),
				);
				assert.strictEqual(lookups(nowhere), 1);
			}).pipe(Effect.provide(FixtureLayer)),
		);
	}
});
