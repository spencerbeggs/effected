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
import type { GitRunOptions } from "../../src/GitRunOptions.js";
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

const modes: ReadonlyArray<readonly [string, NonNullable<GitRunOptions["untrusted"]>]> = [
	["the allow-list", { reuse: "scope" }],
	["pins alone", { reuse: "scope", repositoryConfig: "pin" }],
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
});
