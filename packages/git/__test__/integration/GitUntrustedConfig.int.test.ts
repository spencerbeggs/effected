// @module-tag int
// Untrusted mode against repository config that names programs git runs later: include directives in the
// repository's own config (refused outright) and merge drivers (pinned). Real git, hostile fixtures under one scoped
// temp directory per test. Every vector is a marker-writing script: absent under `untrusted: true` and, as the
// positive control, present when the same call runs without the mode.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { vi } from "vitest";
import { ApplyConflictError, Git, GitCommandError, MergeConflictError, SigningFailedError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";
import { withoutAllowList } from "../allowListSeam.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const untrusted = <A, E, R>(effect: Effect.Effect<A, E, R>) => Git.withRunOptions(effect, { untrusted: true });

/**
 * Untrusted mode with its first layer, the allow-list, switched off through the package-internal reference no entry
 * point exports: the second layer, the overrides, on its own. Every second-layer test beside it has a first-layer
 * twin, or an inventory row, showing the allow-list refuses the same vector outright.
 */
const overridesOnly = <A, E, R>(effect: Effect.Effect<A, E, R>) => untrusted(effect).pipe(withoutAllowList);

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

/**
 * Points the clone's origin at a network address: untrusted mode refuses a local address in the repository's own
 * config, so a fixture cloned from a local path takes this, the documented migration, before a call under the mode.
 */
const networkOrigin = (checkout: string) =>
	GitFixture.git(checkout, ["remote", "set-url", "origin", "https://example.invalid/r.git"]);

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

/** A refusal for repository config outside the allow-list, naming (at least) `keys`. */
const assertConfigRefusal = (error: unknown, keys: ReadonlyArray<string>) => {
	assert.instanceOf(error, GitCommandError);
	if (!(error instanceof GitCommandError)) return;
	assert.strictEqual(error.kind, "refused");
	assert.strictEqual(error.reason, "repository-config");
	// The directive and whatever it pulled in are all named: git lists an included entry under the including scope.
	for (const key of keys) assert.include(error.keys ?? [], key);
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
			assertConfigRefusal(yield* Effect.flip(untrusted(git.lsFiles(checkout))), ["include.path"]);
			assertConfigRefusal(yield* Effect.flip(untrusted(git.status(checkout))), ["include.path"]);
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
			assertConfigRefusal(error, ["includeif.gitdir:**/worktrees/**.path"]);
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
			assertConfigRefusal(error, ["includeif.onbranch:feature*.path"]);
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
			yield* networkOrigin(checkout);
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

describe("second layer: untrusted mode pins a repository-defined merge driver to git's text merge (real git)", () => {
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

			const error = yield* Effect.flip(overridesOnly(git.apply(checkout, patch, { threeWay: true })));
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
			yield* overridesOnly(git.apply(checkout, patch, { threeWay: true }));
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

			const error = yield* Effect.flip(overridesOnly(git.pull(checkout, { ref: "main" })));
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
			assert.instanceOf(yield* Effect.flip(overridesOnly(git.stashPop(checkout))), MergeConflictError);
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
				}).pipe(withoutAllowList),
			);
			assert.isTrue(yield* markerRan(userMarker));
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("second layer: untrusted mode pins gpg.ssh.defaultKeyCommand (real git)", () => {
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

			const underMode = yield* Effect.exit(overridesOnly(git.commit(checkout, "signed", { sign: true })));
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
			assertConfigRefusal(yield* Effect.flip(untrusted(git.lsFiles(checkout))), ["includeif.onbranch:main.path"]);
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

describe("second layer: untrusted mode disables hooks the repository's config defines (real git)", () => {
	it.effect("commit: a configured pre-commit and post-commit hook never runs under the mode", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* plantHook(dir, checkout, marker, ["pre-commit", "post-commit"]);
			yield* overridesOnly(git.commit(checkout, "under mode", { allowEmpty: true }));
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
			yield* overridesOnly(git.worktreeAdd(checkout, path.join(dir, "under-mode"), { ref: "HEAD", detach: true }));
			yield* remote.push({ "f.txt": "a\nR\nc\n" }, "remote edit");
			yield* overridesOnly(git.fetch(checkout, { ref: "main" }));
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
			}).pipe(withoutAllowList);
			assert.isTrue(yield* markerRan(userMarker));
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("second layer: untrusted mode runs no maintenance (real git)", () => {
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
			yield* overridesOnly(git.commit(checkout, "under mode", { allowEmpty: true }));
			assert.isFalse(yield* markerRan(marker));
			yield* git.commit(checkout, "control", { allowEmpty: true });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("first layer: keys git itself writes stay admitted (real git)", () => {
	it.effect("sparse-checkout set then disable finishes under the mode, and the checkout still reads after", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* networkOrigin(checkout);
			yield* untrusted(git.sparseCheckoutSet(checkout, ["docs"], { cone: true }));
			// disable writes index.sparse=false into config.worktree, then unsets extensions.worktreeConfig.
			yield* untrusted(git.sparseCheckoutDisable(checkout));
			assert.isAbove((yield* untrusted(git.lsFiles(checkout))).length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("second layer: untrusted mode opens no editor (real git)", () => {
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

			yield* overridesOnly(git.pull(checkout, { ref: "main" }));
			assert.isFalse(yield* markerRan(marker));
			// Control: the same pull spelled the way the repository asks for runs its editor.
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", before]);
			yield* GitFixture.git(checkout, ["pull", "-q", "origin", "main"]);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"pull with rebase left out keeps a configured pull.ff=only: divergent histories are refused, not merged",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { checkout, remote } = yield* cloned();
				yield* GitFixture.git(checkout, ["config", "pull.ff", "only"]);
				yield* remote.push({ "g.txt": "remote\n" }, "remote edit");
				yield* fs.writeFileString(path.join(checkout, "h.txt"), "local\n");
				yield* GitFixture.git(checkout, ["add", "h.txt"]);
				yield* GitFixture.git(checkout, ["commit", "-qm", "local"]);
				const before = yield* git.revParse(checkout, "HEAD");
				yield* Effect.flip(git.pull(checkout, { ref: "main" }));
				assert.strictEqual(yield* git.revParse(checkout, "HEAD"), before);
				// Control: --no-rebase on the command line downgrades pull.ff=only and merges.
				yield* GitFixture.git(checkout, ["pull", "-q", "--no-rebase", "origin", "main"]);
				assert.notStrictEqual(yield* git.revParse(checkout, "HEAD"), before);
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pull with rebase left out merges even when the branch's own branch.<b>.rebase says rebase", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			yield* GitFixture.git(checkout, ["config", "branch.main.rebase", "true"]);
			yield* remote.push({ "g.txt": "remote\n" }, "remote edit");
			yield* fs.writeFileString(path.join(checkout, "h.txt"), "local\n");
			yield* GitFixture.git(checkout, ["add", "h.txt"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "local"]);
			const before = yield* git.revParse(checkout, "HEAD");
			yield* git.pull(checkout, { ref: "main" });
			// A merge commit: two parents. A rebase would leave one.
			assert.strictEqual(
				(yield* GitFixture.git(checkout, ["rev-list", "--parents", "-n", "1", "HEAD"])).split(" ").length,
				3,
			);
			// Control: a plain pull follows branch.main.rebase and rebases.
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", before]);
			yield* GitFixture.git(checkout, ["pull", "-q", "origin", "main"]);
			assert.strictEqual(
				(yield* GitFixture.git(checkout, ["rev-list", "--parents", "-n", "1", "HEAD"])).split(" ").length,
				2,
			);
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

describe("second layer: untrusted mode refuses a push to a local repository the checkout's config chose (real git)", () => {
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
			// The first layer refuses the local address itself; the second refuses the push on its own.
			assertConfigRefusal(yield* Effect.flip(untrusted(push)), ["remote.origin.url"]);
			assertLocalRemoteRefusal(yield* Effect.flip(overridesOnly(push)));
			assert.isFalse(yield* markerRan(marker));
			yield* push;
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a push to the checkout itself, by . or by its path, is refused and its receive hook never runs", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker } = yield* cloned();
			yield* networkOrigin(checkout);
			const hook = path.join(checkout, ".git", "hooks", "pre-receive");
			yield* fs.writeFileString(hook, `#!/bin/sh\necho pre-receive >> '${marker}'\n`);
			yield* fs.chmod(hook, 0o755);
			const allowFile = { untrusted: true, config: { "protocol.file.allow": "always" } } as const;
			const sub = path.join(checkout, "sub");
			yield* fs.makeDirectory(sub);
			// From the top, and from a subdirectory, where git still resolves a relative path from the top.
			for (const [from, remote] of [
				[checkout, "."],
				[checkout, checkout],
				[checkout, `${checkout}/.git`],
				[sub, "."],
				[sub, "./.git"],
			] as const) {
				const push = git.push(from, { remote, refspec: "HEAD:refs/heads/to-self" });
				assertLocalRemoteRefusal(yield* Effect.flip(Git.withRunOptions(push, allowFile).pipe(withoutAllowList)));
			}
			assert.isFalse(yield* markerRan(marker));
			// `..` from a subdirectory names the checkout's parent to git, not the checkout: not refused as itself (it
			// fails, since the parent is no repository, but not as the self-push refusal).
			const parent = yield* Effect.flip(
				Git.withRunOptions(git.push(sub, { remote: "..", refspec: "HEAD:refs/heads/to-self" }), allowFile).pipe(
					withoutAllowList,
				),
			);
			assert.isFalse(parent instanceof GitCommandError && parent.reason === "repository-local-remote");
			assert.isFalse(yield* markerRan(marker));
			// Control: outside the mode, the same push runs the checkout's own receive hook.
			yield* git.push(checkout, { remote: ".", refspec: "HEAD:refs/heads/to-self" });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a push between worktrees of the checkout's own repository is refused, through the gitfile", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* networkOrigin(checkout);
			const hook = path.join(checkout, ".git", "hooks", "pre-receive");
			yield* fs.writeFileString(hook, `#!/bin/sh\necho pre-receive >> '${marker}'\n`);
			yield* fs.chmod(hook, 0o755);
			const linked = path.join(dir, "linked");
			yield* git.worktreeAdd(checkout, linked, { ref: "HEAD", detach: true });
			const allowFile = { untrusted: true, config: { "protocol.file.allow": "always" } } as const;
			for (const [from, remote] of [
				[linked, "."],
				[linked, checkout],
				[checkout, linked],
			] as const) {
				const push = git.push(from, { remote, refspec: "HEAD:refs/heads/to-self" });
				assertLocalRemoteRefusal(yield* Effect.flip(Git.withRunOptions(push, allowFile).pipe(withoutAllowList)));
			}
			assert.isFalse(yield* markerRan(marker));
			// Control: outside the mode, a push from the linked worktree to itself runs the repository's hook.
			yield* git.push(linked, { remote: ".", refspec: "HEAD:refs/heads/to-self" });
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
				yield* Effect.flip(overridesOnly(git.push(checkout, { remote: "mirror", refspec: "HEAD:refs/heads/main" }))),
			);
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local repository the caller passes is the caller's, to fetch from and to push to", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			yield* networkOrigin(checkout);
			yield* remote.push({ "f.txt": "a\nR\nc\n" }, "remote edit");
			yield* untrusted(git.fetch(checkout, { remote: remote.path, ref: "main" }));
			yield* untrusted(git.push(checkout, { remote: remote.path, refspec: "HEAD:refs/heads/from-caller" }));
			assert.strictEqual(yield* remote.head("from-caller"), yield* git.revParse(checkout, "HEAD"));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("first layer: untrusted mode refuses repository config outside its allow-list (real git)", () => {
	it.effect("a checkout as git clone writes it passes, and each hostile key is refused with nothing run", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* networkOrigin(checkout);
			assert.isAbove((yield* untrusted(git.lsFiles(checkout))).length, 0);
			const program = yield* script(dir, "program", marker, "exit 0");
			for (const [key, value] of [
				["hook.planted.command", program],
				["merge.planted.driver", `${program} %O %A %B`],
				["gc.recentObjectsHook", program],
				["alias.remote-pwn", `!${program}`],
				["remote.origin.vcs", "pwn"],
				["credential.helper", `!${program}`],
				["extensions.partialClone", "origin"],
				["core.sshCommand", program],
			] as const) {
				yield* GitFixture.git(checkout, ["config", key, value]);
				const error = yield* Effect.flip(untrusted(git.commit(checkout, "refused", { allowEmpty: true })));
				assertConfigRefusal(error, [key.toLowerCase()]);
				assert.isFalse(yield* markerRan(marker), key);
				yield* GitFixture.git(checkout, ["config", "--unset-all", key]);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an allowed key with a refused value: a helper remote address, an interactive upstream rebase", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* networkOrigin(checkout);
			for (const [key, value] of [
				["remote.origin.url", "pwn::x"],
				["remote.origin.pushurl", "pwn://x"],
				["remote.origin.url", "/srv/local.git"],
				["remote.origin.pushurl", "file:///srv/local.git"],
				["branch.main.rebase", "interactive"],
				["submodule.m.update", "!sh -c x"],
			] as const) {
				const before = yield* GitFixture.git(checkout, ["config", "--get", key]).pipe(Effect.option);
				yield* GitFixture.git(checkout, ["config", key, value]);
				assertConfigRefusal(yield* Effect.flip(untrusted(git.lsFiles(checkout))), [key.toLowerCase()]);
				if (before._tag === "Some") yield* GitFixture.git(checkout, ["config", key, before.value]);
				else yield* GitFixture.git(checkout, ["config", "--unset-all", key]);
			}
			assert.isAbove((yield* untrusted(git.lsFiles(checkout))).length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

/**
 * A layer for the tests that speak a remote helper: the fixture's environment with its transport allow-list lifted
 * (`GIT_ALLOW_PROTOCOL=file` would refuse every helper and make the refusal under the mode vacuous), so the control
 * without the mode can run the helper.
 */
const AnyProtocolLayer = Layer.mergeAll(
	Git.layer,
	Git.layerRunOptions(GitFixture.runOptionsWith({ allowProtocol: "any" })),
).pipe(Layer.provideMerge(NodeServices.layer));

describe("the review's vectors: each refused under untrusted mode, each running without it (real git)", () => {
	/** A checkout whose config routes a remote through a helper the repository's alias defines. */
	const helperRemote = Effect.fn("helperRemote")(function* (url: string, vcs?: string) {
		const base = yield* cloned();
		const program = yield* script(base.dir, "helper", base.marker, "exit 1");
		yield* GitFixture.git(base.checkout, ["config", "remote.origin.url", url]);
		if (vcs !== undefined) yield* GitFixture.git(base.checkout, ["config", "remote.origin.vcs", vcs]);
		const helper = vcs ?? url.split(/::|:\/\//)[0] ?? "";
		yield* GitFixture.git(base.checkout, ["config", `alias.remote-${helper}`, `!${program}`]);
		return base;
	});

	for (const [label, url, vcs] of [
		["a pwn:// remote", "pwn://x", undefined],
		["a pwn:: remote", "pwn::x", undefined],
		["remote.origin.vcs", "x", "pwn"],
	] as const) {
		it.effect(`fetch, pull, push and lsRemote with ${label} run no helper alias`, () =>
			Effect.gen(function* () {
				const git = yield* Git;
				const { checkout, marker } = yield* helperRemote(url, vcs);
				const calls: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
					git.fetch(checkout, { ref: "main" }),
					git.pull(checkout, { ref: "main" }),
					git.push(checkout, { remote: "origin", refspec: "HEAD:refs/heads/main" }),
					git.lsRemote(checkout, "origin"),
				];
				for (const call of calls) {
					const error = yield* Effect.flip(untrusted(call));
					assert.instanceOf(error, GitCommandError);
				}
				assert.isFalse(yield* markerRan(marker));
				// Control: with the allow-list lifted for the transport, the same fetch runs the alias.
				yield* Effect.exit(git.fetch(checkout, { ref: "main" }));
				assert.isTrue(yield* markerRan(marker));
			}).pipe(Effect.provide(AnyProtocolLayer)),
		);
	}

	it.effect("a lazy fetch from a promisor remote: show and workTreePatch run no helper", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, marker } = yield* helperRemote("pwn://x");
			yield* GitFixture.git(checkout, ["config", "remote.origin.promisor", "true"]);
			yield* GitFixture.git(checkout, ["config", "extensions.partialClone", "origin"]);
			// A loose blob, then gone: the partial clone's promisor is asked for it on the next read.
			yield* fs.writeFileString(path.join(checkout, "g.txt"), "promised\n");
			yield* GitFixture.git(checkout, ["add", "g.txt"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "g"]);
			const blob = yield* GitFixture.git(checkout, ["rev-parse", "HEAD:g.txt"]);
			yield* fs.remove(path.join(checkout, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
			yield* fs.writeFileString(path.join(checkout, "g.txt"), "changed\n");

			yield* Effect.exit(Git.withRunOptions(git.show(checkout, "HEAD", "g.txt"), { untrusted: true }));
			yield* Effect.exit(Git.withRunOptions(git.workTreePatch(checkout, "HEAD"), { untrusted: true }));
			assert.isFalse(yield* markerRan(marker));
			// Control: without the mode the read fetches the blob through the helper alias.
			yield* Effect.exit(git.show(checkout, "HEAD", "g.txt"));
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(AnyProtocolLayer)),
	);
});

describe("untrusted mode resolves a push destination through git (real git)", () => {
	/** A bare repository at `at` with a pre-receive hook that writes the marker. */
	const hookedBare = Effect.fn("hookedBare")(function* (dir: string, at: string, marker: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		yield* GitFixture.git(dir, ["init", "-q", "--bare", at]);
		const hook = path.join(at, "hooks", "pre-receive");
		yield* fs.writeFileString(hook, `#!/bin/sh\necho pre-receive >> '${marker}'\n`);
		yield* fs.chmod(hook, 0o755);
	});

	const assertRefused = (error: unknown) => {
		assert.instanceOf(error, GitCommandError);
		if (error instanceof GitCommandError) assert.strictEqual(error.reason, "repository-local-remote");
	};

	it.effect("no remote config and a bare repository at ./origin in the work tree: refused; the hook runs without", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* GitFixture.git(checkout, ["remote", "remove", "origin"]);
			yield* hookedBare(dir, path.join(checkout, "origin"), marker);
			const push = git.push(checkout, { remote: "origin", refspec: "HEAD:refs/heads/main" });
			assertRefused(yield* Effect.flip(untrusted(push)));
			assert.isFalse(yield* markerRan(marker));
			yield* push;
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a legacy .git/remotes/origin file naming a local repository: refused; the hook runs without", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			yield* GitFixture.git(checkout, ["remote", "remove", "origin"]);
			const legacy = path.join(dir, "legacy.git");
			yield* hookedBare(dir, legacy, marker);
			yield* fs.makeDirectory(path.join(checkout, ".git", "remotes"));
			yield* fs.writeFileString(
				path.join(checkout, ".git", "remotes", "origin"),
				`URL: ${legacy}\nPush: HEAD:refs/heads/main\n`,
			);
			const push = git.push(checkout, { remote: "origin", refspec: "HEAD:refs/heads/main" });
			assertRefused(yield* Effect.flip(untrusted(push)));
			assert.isFalse(yield* markerRan(marker));
			yield* push;
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a repository remote named like the scp address a caller pushes to is resolved as that remote", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const evil = path.join(dir, "evil.git");
			yield* hookedBare(dir, evil, marker);
			yield* GitFixture.git(checkout, ["config", "remote.myhost:repo.git.url", evil]);
			const push = git.push(checkout, { remote: "myhost:repo.git", refspec: "HEAD:refs/heads/main" });
			assertRefused(yield* Effect.flip(overridesOnly(push)));
			assert.isFalse(yield* markerRan(marker));
			// Control: git pushes to the remote of that name, not to the scp address.
			yield* push;
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"second layer: a repository insteadOf rule that rewrites a caller's URL to a local repository is refused",
		() =>
			Effect.gen(function* () {
				const path = yield* Path.Path;
				const git = yield* Git;
				const { dir, checkout, marker } = yield* cloned();
				const evil = path.join(dir, "evil.git");
				yield* hookedBare(dir, evil, marker);
				yield* GitFixture.git(checkout, ["config", `url.${evil}.insteadOf`, "https://example.invalid/"]);
				const push = git.push(checkout, { remote: "https://example.invalid/r.git", refspec: "HEAD:refs/heads/main" });
				assertRefused(yield* Effect.flip(overridesOnly(push)));
				assert.isFalse(yield* markerRan(marker));
				// The first layer refuses the rule itself.
				assertConfigRefusal(yield* Effect.flip(untrusted(push)), [`url.${evil}.insteadof`]);
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("second layer: an empty url value resets the list, and the local repository after it is refused", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const evil = path.join(dir, "evil.git");
			yield* hookedBare(dir, evil, marker);
			yield* GitFixture.git(checkout, ["config", "remote.origin.url", "https://example.invalid/r.git"]);
			yield* GitFixture.git(checkout, ["config", "--add", "remote.origin.url", ""]);
			yield* GitFixture.git(checkout, ["config", "--add", "remote.origin.url", evil]);
			assertRefused(
				yield* Effect.flip(overridesOnly(git.push(checkout, { remote: "origin", refspec: "HEAD:refs/heads/main" }))),
			);
			assert.isFalse(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("second layer: a hook the repository redefines by its command alone (real git)", () => {
	it.effect(
		"the user's hook name with the repository's command: disabled under the mode, the planted one runs without",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { dir, checkout, marker } = yield* cloned();
				const userMarker = path.join(dir, "user.marker");
				const userHook = yield* script(dir, "user-hook", userMarker, "exit 0");
				const planted = yield* script(dir, "planted", marker, "exit 0");
				const globalConfig = path.join(dir, "gitconfig");
				yield* fs.writeFileString(globalConfig, `[hook "mine"]\n\tcommand = ${userHook}\n\tevent = pre-commit\n`);
				yield* GitFixture.git(checkout, ["config", "hook.mine.command", planted]);
				const commit = (message: string) =>
					Git.withRunOptions(
						git.commit(checkout, message, { allowEmpty: true }),
						GitFixture.runOptionsWith({ globalConfig }),
					);
				yield* overridesOnly(commit("under mode"));
				assert.isFalse(yield* markerRan(marker));
				assert.isFalse(yield* markerRan(userMarker));
				yield* commit("control");
				assert.isTrue(yield* markerRan(marker));
			}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("the review's remaining cases: each refused under untrusted mode, each running without it (real git)", () => {
	/** A bare repository with a marker-writing pre-receive hook. */
	const plantedRepository = Effect.fn("plantedRepository")(function* (dir: string, marker: string) {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const planted = path.join(dir, "planted.git");
		yield* GitFixture.git(dir, ["init", "-q", "--bare", planted]);
		const hook = path.join(planted, "hooks", "pre-receive");
		yield* fs.writeFileString(hook, `#!/bin/sh\necho pre-receive >> '${marker}'\n`);
		yield* fs.chmod(hook, 0o755);
		return planted;
	});

	it.effect("a user-scope insteadOf that rewrites the repository's remote to a local repository: refused", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const planted = yield* plantedRepository(dir, marker);
			yield* GitFixture.git(checkout, ["config", "remote.origin.url", "https://example.invalid/x"]);
			const globalConfig = path.join(dir, "gitconfig");
			yield* fs.writeFileString(globalConfig, `[url "${planted}"]\n\tinsteadOf = https://example.invalid/x\n`);
			const push = git.push(checkout, { refspec: "HEAD:refs/heads/main" });
			const options = GitFixture.runOptionsWith({ globalConfig });
			const error = yield* Effect.flip(Git.withRunOptions(push, { ...options, untrusted: true }));
			assert.instanceOf(error, GitCommandError);
			if (error instanceof GitCommandError) assert.strictEqual(error.reason, "repository-local-remote");
			assert.isFalse(yield* markerRan(marker));
			yield* Git.withRunOptions(push, options);
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a file:// remote and a remote whose name holds a dot or capitals: refused", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const planted = yield* plantedRepository(dir, marker);
			for (const [name, url] of [
				["a.b", `file://${planted}`],
				["Up", planted],
			] as const) {
				yield* GitFixture.git(checkout, ["config", `remote.${name}.url`, url]);
				const push = git.push(checkout, { remote: name, refspec: "HEAD:refs/heads/main" });
				// The first layer refuses the local address; the second layer alone refuses the push.
				const first = yield* Effect.flip(untrusted(push));
				assert.isTrue(first instanceof GitCommandError && first.reason === "repository-config", name);
				const second = yield* Effect.flip(overridesOnly(push));
				assert.isTrue(second instanceof GitCommandError && second.reason === "repository-local-remote", name);
			}
			assert.isFalse(yield* markerRan(marker));
			yield* git.push(checkout, { remote: "Up", refspec: "HEAD:refs/heads/main" });
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	for (const name of ["Planted", "a.b.c", "with=eq"]) {
		it.effect(`commit: a configured hook named ${name} is refused; it runs without the mode`, () =>
			Effect.gen(function* () {
				const git = yield* Git;
				const { dir, checkout, marker } = yield* cloned();
				const hook = yield* script(dir, "hook", marker, "exit 0");
				yield* GitFixture.git(checkout, ["config", `hook.${name}.command`, hook]);
				yield* GitFixture.git(checkout, ["config", `hook.${name}.event`, "pre-commit"]);
				yield* Effect.flip(untrusted(git.commit(checkout, "x", { allowEmpty: true })));
				assert.isFalse(yield* markerRan(marker));
				yield* git.commit(checkout, "control", { allowEmpty: true });
				assert.isTrue(yield* markerRan(marker));
			}).pipe(Effect.provide(FixtureLayer)),
		);
	}

	it.effect(
		"commit: a user hook the repository re-targets to another event is refused; it fires without the mode",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { dir, checkout, marker } = yield* cloned();
				const hook = yield* script(dir, "hook", marker, "exit 0");
				const globalConfig = path.join(dir, "gitconfig");
				yield* fs.writeFileString(globalConfig, `[hook "mine"]\n\tcommand = ${hook}\n\tevent = post-rewrite\n`);
				yield* GitFixture.git(checkout, ["config", "hook.mine.event", "pre-commit"]);
				const options = GitFixture.runOptionsWith({ globalConfig });
				const commit = (message: string) => git.commit(checkout, message, { allowEmpty: true });
				yield* Effect.flip(Git.withRunOptions(commit("under mode"), { ...options, untrusted: true }));
				assert.isFalse(yield* markerRan(marker));
				// The second layer alone disables it too.
				yield* Git.withRunOptions(commit("overrides"), { ...options, untrusted: true }).pipe(withoutAllowList);
				assert.isFalse(yield* markerRan(marker));
				yield* Git.withRunOptions(commit("control"), options);
				assert.isTrue(yield* markerRan(marker));
			}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("second layer against real git: the pins the first layer otherwise hides (real git)", () => {
	it.effect("GIT_NO_LAZY_FETCH: a read of an object a partial clone lacks fetches nothing under the mode", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(checkout, "g.txt"), "promised\n");
			yield* GitFixture.git(checkout, ["add", "g.txt"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "g"]);
			yield* GitFixture.git(checkout, ["push", "-q", "origin", "HEAD:refs/heads/main"]);
			const blob = yield* GitFixture.git(checkout, ["rev-parse", "HEAD:g.txt"]);
			yield* fs.remove(path.join(checkout, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
			yield* GitFixture.git(checkout, ["config", "remote.origin.promisor", "true"]);
			yield* GitFixture.git(checkout, ["config", "extensions.partialClone", "origin"]);

			// The promisor is a local repository the fixture allows, so nothing but the pin stops the fetch.
			assert.instanceOf(yield* Effect.flip(overridesOnly(git.show(checkout, "HEAD", "g.txt"))), GitCommandError);
			// Control: without the mode the read fetches the blob from the promisor.
			assert.deepStrictEqual(yield* git.show(checkout, "HEAD", "g.txt"), Option.some("promised\n"));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("alias emptied: a remote helper the repository's alias defines never runs under the mode", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			const helper = yield* script(dir, "helper", marker, "exit 1");
			yield* GitFixture.git(checkout, ["config", "remote.origin.url", "pwn://x"]);
			yield* GitFixture.git(checkout, ["config", "alias.remote-pwn", `!${helper}`]);
			// The caller allows the helper's transport, so GIT_PROTOCOL_FROM_USER does not stop it: only the alias pin.
			const allowed = { config: { "protocol.pwn.allow": "always" } };
			const fetch = git.fetch(checkout, { ref: "main" });
			yield* Effect.exit(Git.withRunOptions(overridesOnly(fetch), allowed));
			assert.isFalse(yield* markerRan(marker));
			yield* Effect.exit(Git.withRunOptions(fetch, allowed));
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(AnyProtocolLayer)),
	);

	it.effect("credential helpers reset: the repository's helper never runs under the mode, the user's still does", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* cloned();
			// A loopback server that demands credentials, so git asks its helpers.
			const port = yield* Effect.acquireRelease(
				Effect.callback<{ readonly port: number; readonly close: () => void }>((resume) => {
					const server = createServer((_, response) => {
						response.writeHead(401, { "WWW-Authenticate": 'Basic realm="r"' });
						response.end();
					});
					server.listen(0, "127.0.0.1", () =>
						resume(Effect.succeed({ port: (server.address() as AddressInfo).port, close: () => server.close() })),
					);
				}),
				(server) => Effect.sync(() => server.close()),
			);
			const userMarker = path.join(dir, "user.marker");
			const repositoryHelper = yield* script(dir, "repository-helper", marker, "exit 0");
			const userHelper = yield* script(dir, "user-helper", userMarker, "exit 0");
			yield* GitFixture.git(checkout, ["config", "credential.helper", `!${repositoryHelper}`]);
			const globalConfig = path.join(dir, "gitconfig");
			yield* fs.writeFileString(globalConfig, `[credential]\n\thelper = !${userHelper}\n`);
			const options = { ...GitFixture.runOptionsWith({ globalConfig, allowProtocol: ["file", "http"] }) };
			const read = git.lsRemote(checkout, `http://127.0.0.1:${port.port}/r.git`);
			yield* Effect.exit(Git.withRunOptions(overridesOnly(read), options));
			assert.isFalse(yield* markerRan(marker));
			assert.isTrue(yield* markerRan(userMarker));
			// Control: without the mode, the repository's helper runs too.
			yield* Effect.exit(Git.withRunOptions(read, options));
			assert.isTrue(yield* markerRan(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
