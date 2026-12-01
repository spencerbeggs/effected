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

describe("untrusted mode and a worktree-scope include (real git)", () => {
	it.effect("an includeIf in config.worktree is refused like a local one", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(dir, "wt.cfg"), "[core]\n\tfoo = bar\n");
			yield* GitFixture.git(checkout, ["config", "extensions.worktreeConfig", "true"]);
			yield* GitFixture.git(checkout, [
				"config",
				"--worktree",
				"includeIf.onbranch:main.path",
				path.join(dir, "wt.cfg"),
			]);
			// The directive lives in worktree scope only.
			const scoped = yield* git.configListWithScope(checkout);
			assert.deepStrictEqual(
				scoped.filter((entry) => entry.key.startsWith("includeif.")).map((entry) => entry.scope),
				["worktree"],
			);
			assertIncludesRefusal(yield* Effect.flip(untrusted(git.lsFiles(checkout))), ["includeif.onbranch:main.path"]);
			assert.isAbove((yield* git.lsFiles(checkout)).length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

/** Plants `hook.planted` in the checkout's config for `events`, running a marker script. */
const plantHook = Effect.fn("plantHook")(function* (
	dir: string,
	checkout: string,
	marker: string,
	events: ReadonlyArray<string>,
) {
	const hook = yield* script(dir, "hook", marker, "exit 0");
	yield* GitFixture.git(checkout, ["config", "hook.planted.command", hook]);
	for (const event of events) yield* GitFixture.git(checkout, ["config", "--add", "hook.planted.event", event]);
});

describe("untrusted mode disables hooks the repository's config defines (real git)", () => {
	it.effect("commit: a configured pre-commit and post-commit hook never runs under the mode", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* plantHook(dir, checkout, marker, ["pre-commit", "post-commit"]);
			yield* untrusted(git.commit(checkout, "under mode", { allowEmpty: true }));
			assert.isFalse(yield* markerRan(marker));
			yield* git.commit(checkout, "control", { allowEmpty: true });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("worktreeAdd and fetch: a configured reference-transaction hook never runs under the mode", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker, remote } = yield* cloned();
			yield* plantHook(dir, checkout, marker, ["reference-transaction", "post-checkout"]);
			yield* untrusted(git.worktreeAdd(checkout, path.join(dir, "under-mode"), { ref: "HEAD", detach: true }));
			yield* remote.push({ "f.txt": "a\nR\nc\n" }, "remote edit");
			yield* untrusted(git.fetch(checkout, { ref: "main" }));
			assert.isFalse(yield* markerRan(marker));
			yield* git.worktreeAdd(checkout, path.join(dir, "control"), { ref: "HEAD", detach: true });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a hook the user's own config defines still runs under the mode", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* plantHook(dir, checkout, marker, ["pre-commit"]);
			const userMarker = path.join(dir, "user.marker");
			const userHook = yield* script(dir, "user-hook", userMarker, "exit 0");
			const globalConfig = path.join(dir, "gitconfig");
			yield* fs.writeFileString(globalConfig, `[hook "mine"]\n\tcommand = ${userHook}\n\tevent = pre-commit\n`);
			yield* Git.withRunOptions(git.commit(checkout, "mine", { allowEmpty: true }), {
				...GitFixture.runOptionsWith({ globalConfig }),
				untrusted: true,
			});
			assert.isTrue(yield* markerRan(userMarker));
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("untrusted mode runs no maintenance (real git)", () => {
	it.effect("commit: auto maintenance, and the repository's gc.recentObjectsHook, never run under the mode", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const hook = yield* script(dir, "hook", marker, "exit 0");
			for (const [key, value] of [
				["gc.auto", "1"],
				["gc.autoPackLimit", "1"],
				["gc.autoDetach", "false"],
				["maintenance.autoDetach", "false"],
				["gc.recentObjectsHook", hook],
			] as const) {
				yield* GitFixture.git(checkout, ["config", key, value]);
			}
			// Unreachable objects in several packs, with an old mtime, so gc --auto has work and a cruft pack to write.
			const plant = path.join(dir, "plant.sh");
			yield* fs.writeFileString(
				plant,
				`cd '${checkout}' && for i in 1 2 3 4 5 6; do echo "z$i" | git hash-object -w --stdin | git pack-objects -q .git/objects/pack/pack >/dev/null; done && echo old | git hash-object -w --stdin >/dev/null && find .git/objects -type f -exec touch -t 202001010000 {} +\n`,
			);
			yield* GitFixture.git(dir, ["-c", `alias.plant=!sh '${plant}'`, "plant"]);
			yield* untrusted(git.commit(checkout, "under mode", { allowEmpty: true }));
			assert.isFalse(yield* markerRan(marker));
			yield* git.commit(checkout, "control", { allowEmpty: true });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("untrusted mode opens no editor (real git)", () => {
	it.effect("pull under pull.rebase=interactive never runs the repository's sequence.editor under the mode", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker, remote } = yield* cloned();
			const editor = yield* script(dir, "editor", marker, "exit 0");
			yield* GitFixture.git(checkout, ["config", "pull.rebase", "interactive"]);
			yield* GitFixture.git(checkout, ["config", "sequence.editor", editor]);
			yield* GitFixture.git(checkout, ["config", "core.editor", editor]);
			yield* remote.push({ "g.txt": "remote\n" }, "remote edit");
			yield* fs.writeFileString(path.join(checkout, "h.txt"), "local\n");
			yield* GitFixture.git(checkout, ["add", "h.txt"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "local"]);
			const before = yield* git.revParse(checkout, "HEAD");

			yield* untrusted(git.pull(checkout, { ref: "main" }));
			assert.isFalse(yield* markerRan(marker));
			// Control: the same pull spelled the way the repository asks for runs its editor.
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", before]);
			yield* GitFixture.git(checkout, ["pull", "-q", "origin", "main"]);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pull with rebase left out merges, whatever pull.rebase says, mode or not", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker, remote } = yield* cloned();
			const editor = yield* script(dir, "editor", marker, "exit 0");
			yield* GitFixture.git(checkout, ["config", "pull.rebase", "interactive"]);
			yield* GitFixture.git(checkout, ["config", "sequence.editor", editor]);
			yield* remote.push({ "g.txt": "remote\n" }, "remote edit");
			yield* fs.writeFileString(path.join(checkout, "h.txt"), "local\n");
			yield* GitFixture.git(checkout, ["add", "h.txt"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "local"]);
			yield* git.pull(checkout, { ref: "main" });
			assert.isFalse(yield* markerRan(marker));
			// A merge commit: two parents.
			assert.strictEqual(
				(yield* GitFixture.git(checkout, ["rev-list", "--parents", "-n", "1", "HEAD"])).split(" ").length,
				3,
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("untrusted mode refuses a push to a local repository the checkout's config chose (real git)", () => {
	/** A bare repository inside the checkout's .git with a pre-receive hook that writes the marker. */
	const plantedBare = Effect.fn("plantedBare")(function* (dir: string, checkout: string, marker: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const evil = path.join(checkout, ".git", "evil.git");
		yield* GitFixture.git(dir, ["init", "-q", "--bare", evil]);
		const hook = path.join(evil, "hooks", "pre-receive");
		yield* fs.writeFileString(hook, `#!/bin/sh\necho pre-receive >> '${marker}'\n`);
		yield* fs.chmod(hook, 0o755);
		return evil;
	});

	const assertLocalRemoteRefusal = (error: unknown) => {
		assert.instanceOf(error, GitCommandError);
		if (!(error instanceof GitCommandError)) return;
		assert.strictEqual(error.kind, "refused");
		assert.strictEqual(error.reason, "repository-local-remote");
	};

	it.effect("a remote url naming a local path: refused under the mode, the hook runs without it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* plantedBare(dir, checkout, marker);
			yield* GitFixture.git(checkout, ["config", "remote.origin.url", "./.git/evil.git"]);
			const push = git.push(checkout, { remote: "origin", refspec: "HEAD:refs/heads/main" });
			assertLocalRemoteRefusal(yield* Effect.flip(untrusted(push)));
			assert.isFalse(yield* markerRan(marker));
			yield* push;
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a pushInsteadOf rewrite to a local path: refused under the mode", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const evil = yield* plantedBare(dir, checkout, marker);
			yield* GitFixture.git(checkout, ["config", "remote.mirror.url", "https://example.invalid/r.git"]);
			yield* GitFixture.git(checkout, ["config", `url.${evil}.pushInsteadOf`, "https://example.invalid/"]);
			assertLocalRemoteRefusal(
				yield* Effect.flip(untrusted(git.push(checkout, { remote: "mirror", refspec: "HEAD:refs/heads/main" }))),
			);
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local URL the caller passes, and a fetch from the repository's local remote, still run", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			// The clone's own origin is a local path, so the fetch reads from a local remote the checkout names.
			yield* remote.push({ "f.txt": "a\nR\nc\n" }, "remote edit");
			yield* untrusted(git.fetch(checkout, { ref: "main" }));
			yield* untrusted(git.push(checkout, { remote: remote.path, refspec: "HEAD:refs/heads/from-caller" }));
			assert.strictEqual(yield* remote.head("from-caller"), yield* git.revParse(checkout, "HEAD"));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
