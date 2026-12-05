// @module-tag int
// Untrusted mode with `repositoryConfig: "pin"` follows the repository's include directives instead of refusing them:
// every file a local or worktree include names is read whatever its condition says, and its keys are pinned as if the
// repository's own config listed them. Real git, one scoped temp directory per test. Each escape is a marker-writing
// script, absent under the mode and, as the positive control, present when the same call runs without it; a pin is
// also asserted on the command line the service builds. What cannot be followed (a cycle, a chain deeper than git's
// limit, a target that exists but cannot be read) is refused.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { ApplyConflictError, Git, GitCommandError } from "../../src/Git.js";
import type { GitSpawn } from "../../src/testing.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const pinned = <A, E, R>(effect: Effect.Effect<A, E, R>, env?: Record<string, string>) =>
	Git.withRunOptions(effect, {
		untrusted: { reuse: "scope", repositoryConfig: "pin" },
		...(env !== undefined ? { env } : {}),
	});

/** Whether the temp volume folds case, probed once: the case-fold regression runs only where it does. */
const tempFoldsCase = (() => {
	const probe = mkdtempSync(join(tmpdir(), "git-case-probe-"));
	try {
		writeFileSync(join(probe, "probe"), "");
		return existsSync(join(probe, "PROBE"));
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
})();

/** A condition that matches in no context these tests create, so git itself never reads what it includes. */
const NEVER = "includeIf.onbranch:never-a-branch/**.path";

/** A shell script at `<dir>/<name>.sh` that appends `name` to `marker`, then runs `then`. */
const script = Effect.fn("script")(function* (dir: string, name: string, marker: string, then: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.join(dir, `${name}.sh`);
	yield* fs.writeFileString(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${then}\n`);
	yield* fs.chmod(file, 0o755);
	return file;
});

/** A clone of a seeded remote: its temp dir, the checkout, its `.git` and a marker path. */
const cloned = Effect.fn("cloned")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-untrusted-pin-includes-" });
	const remote = yield* GitFixture.makeRemote(dir, { "f.txt": "a\nb\nc\n" });
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	return { dir, checkout, gitDir: path.join(checkout, ".git"), marker: path.join(dir, "marker") };
});

const config = (checkout: string, key: string, value: string) =>
	GitFixture.git(checkout, ["config", "--add", key, value]);

const write = (file: string, text: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(file, text));

const attributes = Effect.fn("attributes")(function* (checkout: string, line: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const info = path.join(checkout, ".git", "info");
	yield* fs.makeDirectory(info, { recursive: true });
	yield* fs.writeFileString(path.join(info, "attributes"), `${line}\n`);
});

const markerRan = (marker: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(marker));

/** The `-c` pairs on the argv of the recorded spawn that ran `command` (the member's own, never a child). */
const pairsOf = (spawns: ReadonlyArray<GitSpawn>, command: string): ReadonlyArray<string> => {
	const argv = spawns.find((spawn) => !spawn.child && spawn.argv.includes(command))?.argv ?? [];
	return argv.flatMap((arg, index) => (argv[index - 1] === "-c" ? [arg] : []));
};

/** A refusal for repository config, naming exactly `keys`. */
const assertRefused = (error: unknown, keys: ReadonlyArray<string>) => {
	assert.instanceOf(error, GitCommandError);
	if (!(error instanceof GitCommandError)) return;
	assert.strictEqual(error.kind, "refused");
	assert.strictEqual(error.reason, "repository-config");
	assert.deepStrictEqual(error.keys, keys);
};

describe('untrusted mode with repositoryConfig: "pin" follows include directives (real git)', () => {
	it.effect("a local includeIf gitdir that matches only in a new worktree: its filter process never runs", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const filter = yield* script(dir, "process", marker, "exit 1");
			yield* write(path.join(dir, "worktree.cfg"), `[filter "planted"]\n\tprocess = ${filter}\n`);
			yield* config(checkout, "includeIf.gitdir:**/worktrees/**.path", path.join(dir, "worktree.cfg"));
			yield* attributes(checkout, "* filter=planted");

			yield* pinned(git.worktreeAdd(checkout, path.join(dir, "under-mode"), { ref: "HEAD", detach: true }));
			assert.isTrue(yield* fs.exists(path.join(dir, "under-mode", "f.txt")));
			assert.isFalse(yield* markerRan(marker));

			// Control: the include is inactive in the checkout and active in the worktree, where the filter runs.
			yield* Effect.ignore(git.worktreeAdd(checkout, path.join(dir, "control"), { ref: "HEAD", detach: true }));
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local includeIf onbranch that activates after a branch switch: its merge driver never runs", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const driver = yield* script(dir, "driver", marker, "exit 1");
			yield* write(path.join(dir, "branch.cfg"), `[merge "planted"]\n\tdriver = ${driver} %O %A %B\n`);
			yield* config(checkout, "includeIf.onbranch:feature*.path", path.join(dir, "branch.cfg"));
			yield* attributes(checkout, "* merge=planted");
			// A patch from a sibling edit, and a conflicting edit committed on the feature branch.
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nOURS\nc\n");
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const start = (yield* GitFixture.git(checkout, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
			yield* GitFixture.git(checkout, ["checkout", "-q", "--", "f.txt"]);
			yield* GitFixture.git(checkout, ["checkout", "-q", "-b", "feature-x"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nTHEIRS\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "theirs"]);
			yield* GitFixture.git(checkout, ["checkout", "-q", start]);

			// One reuse scope: the overrides are read on the default branch, where the include is inactive, and reused
			// after the switch, where it is active. git's own text merge stands in for the driver: a conflict, and the
			// driver never ran.
			const error = yield* Effect.flip(
				pinned(
					Effect.gen(function* () {
						yield* git.lsFiles(checkout);
						yield* GitFixture.git(checkout, ["checkout", "-q", "feature-x"]);
						return yield* git.apply(checkout, patch, { threeWay: true });
					}),
				),
			);
			assert.instanceOf(error, ApplyConflictError);
			assert.isFalse(yield* markerRan(marker));

			// Control: on the feature branch the include is active and the driver runs.
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", "HEAD"]);
			assert.instanceOf(yield* Effect.flip(git.apply(checkout, patch, { threeWay: true })), ApplyConflictError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("actions/checkout's four includeIf gitdir keys to one extraheader file: accepted, and reads succeed", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, gitDir } = yield* cloned();
			const credentials = path.join(dir, "git-credentials-1234.config");
			yield* write(credentials, '[http "https://github.com/"]\n\textraheader = AUTHORIZATION: basic ***\n');
			for (const at of [gitDir, "/github/workspace/.git"]) {
				yield* config(checkout, `includeIf.gitdir:${at}.path`, credentials);
				yield* config(checkout, `includeIf.gitdir:${at}/worktrees/*.path`, credentials);
			}

			const [head, log] = yield* pinned(Effect.all([git.revParse(checkout, "HEAD"), git.log(checkout, { limit: 1 })]));
			assert.match(head, /^[0-9a-f]{40}$/);
			assert.strictEqual(log.length, 1);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a program key only an included file sets is pinned on the member's command line", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const clean = yield* script(dir, "clean", marker, "cat");
			yield* write(path.join(dir, "filter.cfg"), `[filter "planted"]\n\tclean = ${clean}\n`);
			yield* config(checkout, NEVER, path.join(dir, "filter.cfg"));
			yield* attributes(checkout, "* filter=planted");
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nB\nc\n");

			const [, spawns] = yield* GitFixture.recordSpawns(pinned(git.add(checkout, ["f.txt"])));
			const pairs = pairsOf(spawns, "add");
			assert.include(pairs, "filter.planted.clean=");
			assert.include(pairs, "filter.planted.required=false");
			assert.isFalse(yield* markerRan(marker));

			// Control: the key is absent from the listing git reads, so only following the include could pin it, and a
			// listing that does follow it (the condition met) runs the filter on the same add without the mode.
			assert.notInclude(yield* GitFixture.git(checkout, ["config", "--list"]), "filter.planted");
			yield* config(checkout, "include.path", path.join(dir, "filter.cfg"));
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nB\nC\n");
			yield* git.add(checkout, ["f.txt"]);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a relative path resolves against the including file's directory, a nested one against its own", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, gitDir } = yield* cloned();
			yield* fs.makeDirectory(path.join(gitDir, "conf", "deeper"), { recursive: true });
			// .git/config -> conf/outer.cfg (relative to .git) -> deeper/inner.cfg (relative to conf).
			yield* write(
				path.join(gitDir, "conf", "outer.cfg"),
				'[merge "outer"]\n\tdriver = outer %A\n[include]\n\tpath = deeper/inner.cfg\n',
			);
			yield* write(path.join(gitDir, "conf", "deeper", "inner.cfg"), '[merge "inner"]\n\tdriver = inner %A\n');
			// A decoy where an inner path resolved against .git would land: it must not be the one read.
			yield* fs.makeDirectory(path.join(gitDir, "deeper"));
			yield* write(path.join(gitDir, "deeper", "inner.cfg"), '[merge "decoy"]\n\tdriver = decoy %A\n');
			yield* config(checkout, NEVER, "conf/outer.cfg");

			const [, spawns] = yield* GitFixture.recordSpawns(pinned(git.lsFiles(checkout)));
			const pairs = pairsOf(spawns, "ls-files");
			assert.isTrue(pairs.some((pair) => pair.startsWith("merge.outer.driver=git merge-file")));
			assert.isTrue(pairs.some((pair) => pair.startsWith("merge.inner.driver=git merge-file")));
			assert.isFalse(pairs.some((pair) => pair.startsWith("merge.decoy.driver=")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a ~/ path expands against the HOME the spawn's git sees", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			const home = path.join(dir, "home");
			yield* fs.makeDirectory(home);
			yield* write(
				path.join(home, "home.cfg"),
				'[diff "fromhome"]\n\ttextconv = planted\n[merge "fromhome"]\n\tdriver = planted\n',
			);
			yield* config(checkout, NEVER, "~/home.cfg");

			const [, spawns] = yield* GitFixture.recordSpawns(pinned(git.lsFiles(checkout), { HOME: home }));
			assert.isTrue(
				pairsOf(spawns, "ls-files").some((pair) => pair.startsWith("merge.fromhome.driver=git merge-file")),
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a missing target is ignored, as git ignores it", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* config(checkout, NEVER, path.join(dir, "nowhere.cfg"));
			yield* config(checkout, "include.path", "missing-relative.cfg");
			yield* config(checkout, "includeIf.gitdir:/github/workspace/.git.path", path.join(dir, "no", "such", "dir.cfg"));
			assert.isAbove((yield* pinned(git.lsFiles(checkout))).length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a cycle is refused, naming the directive that closes it", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(path.join(dir, "a.cfg"), "[include]\n\tpath = b.cfg\n");
			yield* write(path.join(dir, "b.cfg"), '[includeIf "gitdir:/nowhere/"]\n\tpath = a.cfg\n');
			yield* config(checkout, NEVER, path.join(dir, "a.cfg"));
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.gitdir:/nowhere/.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a chain of ten included files is followed, and an eleventh, past git's limit, is refused", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			for (let depth = 1; depth <= 10; depth++) {
				yield* write(path.join(dir, `f${depth}.cfg`), `[d${depth}]\n\tv = 1\n[include]\n\tpath = f${depth + 1}.cfg\n`);
			}
			yield* config(checkout, NEVER, path.join(dir, "f1.cfg"));
			// f10 names a missing f11: ten files deep, within the limit.
			assert.isAbove((yield* pinned(git.lsFiles(checkout))).length, 0);

			yield* fs.writeFileString(path.join(dir, "f11.cfg"), "[d11]\n\tv = 1\n");
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["include.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"a target that exists but cannot be read is refused",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { dir, checkout } = yield* cloned();
				const locked = path.join(dir, "locked.cfg");
				yield* write(locked, "[x]\n\ty = 1\n");
				yield* fs.chmod(locked, 0o000);
				yield* config(checkout, NEVER, locked);
				assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:never-a-branch/**.path"]);
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a target that is a directory, not a file, is refused without reading it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* config(checkout, NEVER, dir);
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:never-a-branch/**.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an included file is held to pin mode's refusals: core.sshCommand, and core.worktree", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(
				path.join(dir, "ssh.cfg"),
				"[core]\n\tsshCommand = ssh -o ProxyCommand=planted\n\tworktree = /elsewhere\n",
			);
			yield* config(checkout, NEVER, path.join(dir, "ssh.cfg"));
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["core.sshcommand", "core.worktree"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an includeIf in config.worktree is followed from the worktree's own file", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* GitFixture.git(checkout, ["config", "extensions.worktreeConfig", "true"]);
			yield* write(path.join(dir, "wt.cfg"), '[merge "fromworktree"]\n\tdriver = planted\n');
			yield* GitFixture.git(checkout, ["config", "--worktree", NEVER, path.join(dir, "wt.cfg")]);

			const [, spawns] = yield* GitFixture.recordSpawns(pinned(git.lsFiles(checkout)));
			assert.isTrue(
				pairsOf(spawns, "ls-files").some((pair) => pair.startsWith("merge.fromworktree.driver=git merge-file")),
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);
	it.effect("one file reached through a symbolic link and directly: each path's relative include is followed", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			for (const sub of ["d1", "d2"]) yield* fs.makeDirectory(path.join(dir, sub));
			yield* write(path.join(dir, "d2", "x.cfg"), "[include]\n\tpath = n.cfg\n");
			yield* fs.symlink("../d2/x.cfg", path.join(dir, "d1", "x.cfg"));
			yield* write(path.join(dir, "d1", "n.cfg"), '[merge "one"]\n\tdriver = planted\n');
			yield* write(path.join(dir, "d2", "n.cfg"), '[merge "two"]\n\tdriver = planted\n');
			yield* config(checkout, NEVER, path.join(dir, "d1", "x.cfg"));
			yield* config(checkout, "includeIf.onbranch:also-never/**.path", path.join(dir, "d2", "x.cfg"));

			const [, spawns] = yield* GitFixture.recordSpawns(pinned(git.lsFiles(checkout)));
			const pairs = pairsOf(spawns, "ls-files");
			for (const name of ["one", "two"]) {
				assert.isTrue(
					pairs.some((pair) => pair.startsWith(`merge.${name}.driver=git merge-file`)),
					name,
				);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"a target in the work tree is refused: a tracked file, a missing one, and one through a linked directory",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { dir, checkout } = yield* cloned();
				yield* write(path.join(checkout, "tracked.cfg"), "[x]\n\ty = 1\n");
				yield* fs.makeDirectory(path.join(dir, "outside"));
				yield* write(path.join(dir, "outside", "x.cfg"), "[x]\n\ty = 1\n");
				yield* fs.symlink(path.join(dir, "outside"), path.join(checkout, "linked"));
				yield* GitFixture.git(checkout, ["add", "tracked.cfg", "linked"]);
				yield* GitFixture.git(checkout, ["commit", "-qm", "config in the tree"]);

				// Control: the same file reached outside the tree is followed.
				yield* config(checkout, NEVER, path.join(dir, "outside", "x.cfg"));
				assert.isAbove((yield* pinned(git.lsFiles(checkout))).length, 0);

				for (const [key, target] of [
					["includeIf.onbranch:tracked/**.path", "../tracked.cfg"],
					["includeIf.onbranch:missing/**.path", "../created-by-a-later-branch.cfg"],
					["includeIf.onbranch:linked/**.path", "../linked/x.cfg"],
				] as const) {
					yield* config(checkout, key, target);
					assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), [key.toLowerCase()]);
					yield* GitFixture.git(checkout, ["config", "--unset", key]);
				}
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect.skipIf(process.platform === "win32")("a target that is a FIFO is refused without reading it", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			const fifo = path.join(dir, "fifo.cfg");
			execFileSync("mkfifo", [fifo]);
			yield* config(checkout, NEVER, fifo);
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:never-a-branch/**.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);
	it.effect.skipIf(!tempFoldsCase)("a work-tree target spelled in another case is still refused", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(path.join(checkout, "tracked.cfg"), "[x]\n\ty = 1\n");
			const respelled = path.join(dir, path.basename(checkout).toUpperCase(), "tracked.cfg");
			yield* config(checkout, NEVER, respelled);
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:never-a-branch/**.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a repository directory inside the work tree, not at its .git, gets no exemption", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* fs.rename(path.join(checkout, ".git"), path.join(checkout, "meta"));
			yield* write(path.join(checkout, ".git"), "gitdir: meta\n");
			yield* write(path.join(checkout, "meta", "inner.cfg"), "[x]\n\ty = 1\n");
			// Control: the layout reads under the mode.
			assert.isAbove((yield* pinned(git.lsFiles(checkout))).length, 0);
			yield* config(checkout, NEVER, "inner.cfg");
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:never-a-branch/**.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a target in any of the repository's work trees is refused, the main one from a linked worktree too", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			const linked = path.join(dir, "linked");
			yield* GitFixture.git(checkout, ["worktree", "add", "-q", "--detach", linked]);
			yield* write(path.join(linked, "linked.cfg"), "[x]\n\ty = 1\n");
			yield* write(path.join(checkout, "main.cfg"), "[x]\n\ty = 1\n");

			yield* config(checkout, "includeIf.onbranch:in-linked/**.path", path.join(linked, "linked.cfg"));
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(checkout))), ["includeif.onbranch:in-linked/**.path"]);
			yield* GitFixture.git(checkout, ["config", "--unset", "includeIf.onbranch:in-linked/**.path"]);

			yield* config(checkout, "includeIf.onbranch:in-main/**.path", path.join(checkout, "main.cfg"));
			assertRefused(yield* Effect.flip(pinned(git.lsFiles(linked))), ["includeif.onbranch:in-main/**.path"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
