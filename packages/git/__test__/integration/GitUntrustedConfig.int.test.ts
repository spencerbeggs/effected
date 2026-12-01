// Untrusted mode against repository config that names programs git runs later: include directives in the
// repository's own config (refused outright) and merge drivers (pinned). Real git, hostile fixtures under one scoped
// temp directory per test. Every vector is a marker-writing script: absent under `untrusted: true` and, as the
// positive control, present when the same call runs without the mode.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { ApplyConflictError, Git, GitCommandError, MergeConflictError, SigningFailedError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const untrusted = <A, E, R>(effect: Effect.Effect<A, E, R>) => Git.withRunOptions(effect, { untrusted: true });

/** A shell script at `<dir>/<name>.sh` that appends `name` to `marker`, then runs `then`. */
const script = Effect.fn("script")(function* (dir: string, name: string, marker: string, then: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.join(dir, `${name}.sh`);
	yield* fs.writeFileString(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${then}\n`);
	yield* fs.chmod(file, 0o755);
	return file;
});

/** A temp dir holding a clone of a seeded remote at `checkout`, the remote, and a marker path. */
const cloned = Effect.fn("cloned")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-untrusted-config-" });
	const remote = yield* GitFixture.makeRemote(dir, { "f.txt": "a\nb\nc\n" });
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	return { dir, checkout, remote, marker: path.join(dir, "marker") };
});

/** `<checkout>/.git/info/attributes`, routing every path to the given attribute. */
const attributes = Effect.fn("attributes")(function* (checkout: string, line: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const info = path.join(checkout, ".git", "info");
	yield* fs.makeDirectory(info, { recursive: true });
	yield* fs.writeFileString(path.join(info, "attributes"), `${line}\n`);
});

const markerRan = (marker: string) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.exists(marker));

const clearMarker = (marker: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(marker, { force: true }));

/** A refusal for the repository's own include directives, naming `keys`. */
const assertIncludesRefusal = (error: unknown, keys: ReadonlyArray<string>) => {
	assert.instanceOf(error, GitCommandError);
	if (!(error instanceof GitCommandError)) return;
	assert.strictEqual(error.kind, "refused");
	assert.strictEqual(error.reason, "repository-includes");
	assert.deepStrictEqual(error.includes, keys);
};

describe("untrusted mode refuses the repository's own include directives (real git)", () => {
	it.effect("an unconditional [include], in any casing, refuses every member before it spawns", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(dir, "extra.cfg"), "[core]\n\tfoo = bar\n");
			yield* fs.writeFileString(
				path.join(checkout, ".git", "config"),
				`${yield* fs.readFileString(path.join(checkout, ".git", "config"))}[Include]\n\tPath = ${path.join(dir, "extra.cfg")}\n`,
			);
			assertIncludesRefusal(yield* Effect.flip(untrusted(git.lsFiles(checkout))), ["include.path"]);
			assertIncludesRefusal(yield* Effect.flip(untrusted(git.status(checkout))), ["include.path"]);
			// Control: without the mode the same checkout reads.
			assert.isAbove((yield* git.lsFiles(checkout)).length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local includeIf gitdir that matches only in a new worktree: refused, and its filter never runs", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const smudge = yield* script(dir, "smudge", marker, "cat");
			yield* fs.writeFileString(path.join(dir, "worktree.cfg"), `[filter "planted"]\n\tsmudge = ${smudge}\n`);
			yield* GitFixture.git(checkout, [
				"config",
				"includeIf.gitdir:**/worktrees/**.path",
				path.join(dir, "worktree.cfg"),
			]);
			yield* attributes(checkout, "* filter=planted");

			const error = yield* Effect.flip(
				untrusted(git.worktreeAdd(checkout, path.join(dir, "under-mode"), { ref: "HEAD", detach: true })),
			);
			assertIncludesRefusal(error, ["includeif.gitdir:**/worktrees/**.path"]);
			assert.isFalse(yield* markerRan(marker));
			assert.isFalse(yield* fs.exists(path.join(dir, "under-mode")));

			// Control: the include is inactive in the checkout and active in the worktree, where the filter runs.
			yield* git.worktreeAdd(checkout, path.join(dir, "control"), { ref: "HEAD", detach: true });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local includeIf onbranch that activates after a branch switch: refused under apply --3way", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const driver = yield* script(dir, "driver", marker, "exit 1");
			yield* fs.writeFileString(path.join(dir, "branch.cfg"), `[merge "planted"]\n\tdriver = ${driver} %O %A %B\n`);
			yield* GitFixture.git(checkout, ["config", "includeIf.onbranch:feature*.path", path.join(dir, "branch.cfg")]);
			yield* attributes(checkout, "* merge=planted");
			// A patch from a sibling edit, and a conflicting edit committed on the feature branch.
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nOURS\nc\n");
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["checkout", "-q", "--", "f.txt"]);
			yield* GitFixture.git(checkout, ["checkout", "-q", "-b", "feature-x"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nTHEIRS\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "theirs"]);

			const error = yield* Effect.flip(untrusted(git.apply(checkout, patch, { threeWay: true })));
			assertIncludesRefusal(error, ["includeif.onbranch:feature*.path"]);
			assert.isFalse(yield* markerRan(marker));

			// Control: on the feature branch the include is active and the driver runs.
			assert.instanceOf(yield* Effect.flip(git.apply(checkout, patch, { threeWay: true })), ApplyConflictError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an include in the user's own config is not refused", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(dir, "user.cfg"), "[user]\n\tsigningkey = ABC\n");
			const globalConfig = path.join(dir, "gitconfig");
			yield* fs.writeFileString(globalConfig, `[include]\n\tpath = ${path.join(dir, "user.cfg")}\n`);
			const files = yield* Git.withRunOptions(git.lsFiles(checkout), {
				...GitFixture.runOptionsWith({ globalConfig }),
				untrusted: true,
			});
			assert.isAbove(files.length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

/** A checkout whose own config defines a merge driver its attributes route every path to. */
const plantedDriver = Effect.fn("plantedDriver")(function* () {
	const base = yield* cloned();
	const driver = yield* script(base.dir, "driver", base.marker, "exit 1");
	yield* GitFixture.git(base.checkout, ["config", "merge.planted.driver", `${driver} %O %A %B`]);
	yield* attributes(base.checkout, "* merge=planted");
	return base;
});

describe("untrusted mode pins a repository-defined merge driver to git's text merge (real git)", () => {
	it.effect("apply --3way: the driver never runs, and the conflict is git's own", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker } = yield* plantedDriver();
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nOURS\nc\n");
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["checkout", "-q", "--", "f.txt"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nTHEIRS\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "theirs"]);
			const head = yield* git.revParse(checkout, "HEAD");

			const error = yield* Effect.flip(untrusted(git.apply(checkout, patch, { threeWay: true })));
			assert.instanceOf(error, ApplyConflictError);
			assert.isFalse(yield* markerRan(marker));
			const merged = yield* fs.readFileString(path.join(checkout, "f.txt"));
			assert.include(merged, "<<<<<<< ");
			assert.include(merged, "THEIRS");
			assert.include(merged, "OURS");
			assert.include(merged, ">>>>>>> ");

			// Control: reset, and the same apply without the mode runs the planted driver.
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", head]);
			assert.instanceOf(yield* Effect.flip(git.apply(checkout, patch, { threeWay: true })), ApplyConflictError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("apply --3way: a merge that is clean for git's text merge stays clean under the pin", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker } = yield* plantedDriver();
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nb\nc\nOURS\n");
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["checkout", "-q", "--", "f.txt"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "THEIRS\na\nb\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "theirs"]);
			yield* untrusted(git.apply(checkout, patch, { threeWay: true }));
			assert.strictEqual(yield* fs.readFileString(path.join(checkout, "f.txt")), "THEIRS\na\nb\nc\nOURS\n");
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pull: the driver never runs under the mode, and runs without it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker, remote } = yield* plantedDriver();
			// Divergent histories need a reconcile choice, or git refuses before it merges anything.
			yield* GitFixture.git(checkout, ["config", "pull.rebase", "false"]);
			yield* remote.push({ "f.txt": "a\nREMOTE\nc\n" }, "remote edit");
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nLOCAL\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "local edit"]);
			const head = yield* git.revParse(checkout, "HEAD");

			const error = yield* Effect.flip(untrusted(git.pull(checkout, { ref: "main" })));
			assert.instanceOf(error, MergeConflictError);
			assert.isFalse(yield* markerRan(marker));
			assert.include(yield* fs.readFileString(path.join(checkout, "f.txt")), "<<<<<<< ");

			yield* GitFixture.git(checkout, ["merge", "--abort"]);
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", head]);
			assert.instanceOf(yield* Effect.flip(git.pull(checkout, { ref: "main" })), MergeConflictError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("stashPop: the driver never runs under the mode, and runs without it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker } = yield* plantedDriver();
			const conflicted = Effect.gen(function* () {
				yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nSTASHED\nc\n");
				yield* GitFixture.git(checkout, ["stash", "push", "-q"]);
				yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nCOMMITTED\nc\n");
				yield* GitFixture.git(checkout, ["commit", "-qam", "committed"]);
			});
			yield* conflicted;
			assert.instanceOf(yield* Effect.flip(untrusted(git.stashPop(checkout))), MergeConflictError);
			assert.isFalse(yield* markerRan(marker));
			assert.include(yield* fs.readFileString(path.join(checkout, "f.txt")), "<<<<<<< ");

			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", "HEAD"]);
			yield* clearMarker(marker);
			assert.instanceOf(yield* Effect.flip(git.stashPop(checkout)), MergeConflictError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a merge driver the user's own config defines still runs under the mode", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* plantedDriver();
			const userMarker = path.join(dir, "user.marker");
			const userDriver = yield* script(dir, "user-driver", userMarker, "exit 1");
			const globalConfig = path.join(dir, "gitconfig");
			yield* fs.writeFileString(globalConfig, `[merge "planted"]\n\tdriver = ${userDriver} %O %A %B\n`);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nOURS\nc\n");
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["checkout", "-q", "--", "f.txt"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nTHEIRS\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-qam", "theirs"]);
			yield* Effect.flip(
				Git.withRunOptions(git.apply(checkout, patch, { threeWay: true }), {
					...GitFixture.runOptionsWith({ globalConfig }),
					untrusted: true,
				}),
			);
			assert.isTrue(yield* markerRan(userMarker));
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("untrusted mode pins gpg.ssh.defaultKeyCommand (real git)", () => {
	it.effect("a repository's defaultKeyCommand never runs under the mode, and runs without it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const keyCommand = yield* script(dir, "key-command", marker, "exit 1");
			yield* GitFixture.git(checkout, ["config", "gpg.format", "ssh"]);
			yield* GitFixture.git(checkout, ["config", "gpg.ssh.defaultKeyCommand", keyCommand]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "signed?\n");
			yield* git.add(checkout, ["f.txt"]);

			const underMode = yield* Effect.exit(untrusted(git.commit(checkout, "signed", { sign: true })));
			assert.strictEqual(underMode._tag, "Failure");
			assert.isFalse(yield* markerRan(marker));

			const control = yield* Effect.flip(git.commit(checkout, "signed", { sign: true }));
			assert.isTrue(control instanceof SigningFailedError || control instanceof GitCommandError);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
