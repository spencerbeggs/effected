// @module-tag int
// GitFixture against a REAL git, a real filesystem and NodeServices.layer: makeRemote seeds a bare repository,
// push and head move it, scope close removes it, and GitFixture.layer hands the isolated environment to Git's
// live layer, a file:// submodule add included (the protocol.file.allow gotcha). Every test builds what it writes
// in its own scoped temp directory; nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, FileSystem, Layer, Path } from "effect";
import { vi } from "vitest";
import { Git } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";
import { withoutAllowList } from "../allowListSeam.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

// Git's live layer WITHOUT the fixture's config: global and system config still ignored, so the host's own
// protocol.file.allow cannot make the control pass.
const BareLayer = Layer.mergeAll(
	Git.layer,
	Git.layerRunOptions({ env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } }),
).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-fixture-" }));

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("GitFixture.makeRemote (real git)", () => {
	it.effect("seeds a bare repository on main that Git clones over file:// with the seeded files", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n", "src/a.ts": "export {};\n" });
			assert.strictEqual(remote.url, `file://${remote.path}`);
			assert.strictEqual(remote.path, path.join(dir, "remote.git"));
			assert.strictEqual(yield* remote.head(), remote.seedHead);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", "--is-bare-repository"]), "true");

			const git = yield* Git;
			yield* git.clone(dir, { url: remote.url, directory: "checkout" });
			const checkout = path.join(dir, "checkout");
			assert.strictEqual(yield* fs.readFileString(path.join(checkout, "src/a.ts")), "export {};\n");
			assert.strictEqual(yield* git.revParse(checkout, "HEAD"), remote.seedHead);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("commits under the fixed identity and date, so equal seeds give equal SHAs", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const one = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { name: "one" });
			const two = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { name: "two" });
			assert.strictEqual(one.seedHead, two.seedHead);
			assert.notStrictEqual(one.url, two.url);
			const stamp = yield* GitFixture.git(one.path, ["log", "-1", "--format=%an <%ae> %at | %cn <%ce> %ct"]);
			assert.strictEqual(
				stamp,
				"Effected Fixture <fixture@example.com> 978307200 | Effected Fixture <fixture@example.com> 978307200",
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("push commits files and removals on main and on a new branch cut from main", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "keep.txt": "1\n", "drop.txt": "x\n" });

			const second = yield* remote.push({ "keep.txt": "2\n" }, "second", { remove: ["drop.txt"] });
			assert.strictEqual(yield* remote.head(), second);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["ls-tree", "--name-only", "main"]), "keep.txt");
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", "main^"]), remote.seedHead);

			const feature = yield* remote.push({ "feature.txt": "f\n" }, "feature", { branch: "topic" });
			assert.strictEqual(yield* remote.head("topic"), feature);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", "topic^"]), second);
			// main did not move.
			assert.strictEqual(yield* remote.head(), second);
			// A push back to main checks main out again: topic's file is not carried over.
			const third = yield* remote.push({ "keep.txt": "3\n" }, "third");
			assert.strictEqual(yield* GitFixture.git(remote.path, ["ls-tree", "--name-only", third]), "keep.txt");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a push that changes nothing fails empty-commit and leaves the tip where it was", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			const error = yield* Effect.flip(remote.push({ "a.txt": "a\n" }, "noop"));
			assert.strictEqual(error._tag, "GitFixtureError");
			assert.strictEqual(error.code, "empty-commit");
			assert.include(error.message, "would commit nothing on branch main");
			assert.strictEqual(error.branch, "main");
			assert.strictEqual(yield* remote.head(), remote.seedHead);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an empty-commit failure names the branch the push targeted", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			yield* remote.push({ "b.txt": "b\n" }, "first", { branch: "feature/x" });
			const error = yield* Effect.flip(remote.push({ "b.txt": "b\n" }, "noop", { branch: "feature/x" }));
			assert.strictEqual(error.code, "empty-commit");
			assert.strictEqual(error.branch, "feature/x");
			assert.include(error.message, "would commit nothing on branch feature/x");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("head of a branch that does not exist fails git-failed", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			const error = yield* Effect.flip(remote.head("missing"));
			assert.strictEqual(error.code, "git-failed");
			assert.isAbove(error.exitCode ?? 0, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("concurrent pushes to one remote run one at a time and all land", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			const shas = yield* Effect.all(
				[1, 2, 3, 4].map((n) => remote.push({ [`f${n}.txt`]: `${n}\n` }, `push ${n}`)),
				{ concurrency: "unbounded" },
			);
			assert.lengthOf(new Set(shas), 4);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-list", "--count", "main"]), "5");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("removes the bare repository and its seed tree when the scope closes, keeping dir", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* Effect.scoped(GitFixture.makeRemote(dir, { "a.txt": "a\n" }));
			assert.isFalse(yield* fs.exists(remote.path));
			assert.isFalse(yield* fs.exists(path.join(dir, "remote-seed")));
			assert.isTrue(yield* fs.exists(dir));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a files key that climbs out of the repository dies before anything is written", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const exit = yield* Effect.exit(Effect.scoped(GitFixture.makeRemote(dir, { "../escape.txt": "x\n" })));
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
			assert.isFalse(yield* fs.exists(path.join(dir, "escape.txt")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("builds its fixtures where asked even under a hook's inherited GIT_DIR", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			vi.stubEnv("GIT_DIR", "/nonexistent/hook-repository.git");
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			assert.strictEqual(yield* remote.push({ "b.txt": "b\n" }, "under a hook"), yield* remote.head());
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("control: Git without an unset inherits a hook's GIT_DIR and fails", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			yield* GitFixture.git(dir, ["clone", "-q", remote.url, "checkout"]);
			const git = yield* Git;
			vi.stubEnv("GIT_DIR", "/nonexistent/hook-repository.git");
			const exit = yield* Effect.exit(git.revParse(path.join(dir, "checkout"), "HEAD"));
			assert.isTrue(Exit.isFailure(exit));
		}).pipe(Effect.provide(BareLayer)),
	);
});

describe("GitFixture.layer (real git)", () => {
	const superproject = Effect.gen(function* () {
		const path = yield* Path.Path;
		const dir = yield* tempDir;
		const lib = yield* GitFixture.makeRemote(dir, { "lib.txt": "lib\n" }, { name: "lib" });
		yield* GitFixture.git(dir, ["init", "-q", "super"]);
		return { lib, root: path.join(dir, "super") };
	});

	it.effect("lets Git add a file:// submodule, which git refuses by default", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { lib, root } = yield* superproject;
			const git = yield* Git;
			yield* git.submoduleAdd(root, { url: lib.url, path: "vendor/lib" });
			assert.strictEqual(yield* fs.readFileString(path.join(root, "vendor/lib/lib.txt")), "lib\n");
			assert.strictEqual(yield* git.revParse(path.join(root, "vendor/lib"), "HEAD"), lib.seedHead);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("control: without the fixture layer the same submodule add is refused", () =>
		Effect.gen(function* () {
			const { lib, root } = yield* Effect.provide(superproject, FixtureLayer);
			const git = yield* Git;
			const error = yield* Effect.flip(git.submoduleAdd(root, { url: lib.url, path: "vendor/lib" }));
			assert.strictEqual(error._tag, "GitCommandError");
			assert.include(JSON.stringify(error), "transport 'file' not allowed");
		}).pipe(Effect.provide(BareLayer)),
	);

	it.effect("hands Git the fixed identity and date: a commit made through Git carries them", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			yield* GitFixture.git(dir, ["init", "-q", "work"]);
			const work = path.join(dir, "work");
			const git = yield* Git;
			yield* git.commit(work, "through Git", { allowEmpty: true });
			assert.strictEqual(
				yield* GitFixture.git(work, ["log", "-1", "--format=%an %ct %s"]),
				"Effected Fixture 978307200 through Git",
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("removes a hook's inherited GIT_DIR from Git's own spawns under GitFixture.layer", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			yield* GitFixture.git(dir, ["clone", "-q", remote.url, "checkout"]);
			const git = yield* Git;
			vi.stubEnv("GIT_DIR", "/nonexistent/hook-repository.git");
			// The fixture's own spawn drops GIT_DIR and answers for the checkout...
			assert.strictEqual(yield* GitFixture.git(path.join(dir, "checkout"), ["rev-parse", "HEAD"]), remote.seedHead);
			// ...and so does Git under GitFixture.layer, whose run options unset the repository variables.
			assert.strictEqual(yield* git.revParse(path.join(dir, "checkout"), "HEAD"), remote.seedHead);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("control: Git without an unset inherits a hook's GIT_DIR and fails", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			yield* GitFixture.git(dir, ["clone", "-q", remote.url, "checkout"]);
			const git = yield* Git;
			vi.stubEnv("GIT_DIR", "/nonexistent/hook-repository.git");
			const exit = yield* Effect.exit(git.revParse(path.join(dir, "checkout"), "HEAD"));
			assert.isTrue(Exit.isFailure(exit));
		}).pipe(Effect.provide(BareLayer)),
	);
});

describe("GitFixture's transport allow-list (real git)", () => {
	// A closed loopback port: nothing answers, nothing leaves the machine either way.
	const closed = "http://127.0.0.1:9/x.git";

	const work = Effect.gen(function* () {
		const path = yield* Path.Path;
		const dir = yield* tempDir;
		yield* GitFixture.git(dir, ["init", "-q", "work"]);
		return path.join(dir, "work");
	});

	it.effect("under GitFixture.layer an http remote is refused before any connection", () =>
		Effect.gen(function* () {
			const repo = yield* work;
			const error = yield* Effect.flip(Effect.flatMap(Git, (git) => git.lsRemote(repo, closed)));
			assert.strictEqual(error._tag, "GitCommandError");
			assert.include(error._tag === "GitCommandError" ? error.stderr : "", "transport 'http' not allowed");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect('control: runOptionsWith({ allowProtocol: "any" }) lets git try, and the closed port refuses', () =>
		Effect.gen(function* () {
			const repo = yield* Effect.provide(work, FixtureLayer);
			const error = yield* Effect.flip(Effect.flatMap(Git, (git) => git.lsRemote(repo, closed)));
			assert.strictEqual(error._tag, "GitCommandError");
			if (error._tag !== "GitCommandError") return;
			assert.notInclude(error.stderr, "not allowed");
			assert.strictEqual(error.access, "unreachable");
		}).pipe(
			Effect.provide(
				Layer.mergeAll(Git.layer, Git.layerRunOptions(GitFixture.runOptionsWith({ allowProtocol: "any" }))).pipe(
					Layer.provideMerge(NodeServices.layer),
				),
			),
		),
	);
});

describe("GitFixture.recordSpawns (real git)", () => {
	/** A checkout of a seeded remote, its path. */
	const checkout = Effect.gen(function* () {
		const path = yield* Path.Path;
		const dir = yield* tempDir;
		const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
		yield* Effect.flatMap(Git, (git) => git.clone(dir, { url: remote.url, directory: "checkout" }));
		return path.join(dir, "checkout");
	});

	it.effect("records untrusted mode's -c pair on every spawn of a wrapped lsFiles, and none on an unwrapped one", () =>
		Effect.gen(function* () {
			const repo = yield* checkout;
			// A clone of a local remote: untrusted mode refuses a local address in the repository's own config, so the
			// checkout gets a network one, the documented migration for a trusted fixture.
			yield* GitFixture.git(repo, ["remote", "set-url", "origin", "https://example.invalid/r.git"]);
			const git = yield* Git;
			const [files, wrapped] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(git.lsFiles(repo), { untrusted: true }),
			);
			const [, unwrapped] = yield* GitFixture.recordSpawns(git.lsFiles(repo));
			assert.deepStrictEqual(
				files.map((entry) => entry.path),
				["a.txt"],
			);

			// The discovery reads plus the member, each carrying the pair.
			const own = wrapped.filter((spawn) => !spawn.child);
			assert.isAbove(own.length, 1);
			assert.isTrue(own.some((spawn) => spawn.argv.includes("ls-files")));
			for (const spawn of own) {
				const at = spawn.argv.indexOf("core.fsmonitor=false");
				assert.isAbove(at, 0);
				assert.strictEqual(spawn.argv[at - 1], "-c");
			}

			assert.lengthOf(unwrapped, 1);
			assert.include(unwrapped[0]?.argv ?? [], "ls-files");
			assert.notInclude(unwrapped[0]?.argv ?? [], "core.fsmonitor=false");
			assert.isFalse(unwrapped[0]?.child);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("records the config keys asked for, the mode's GIT_CONFIG_COUNT entry for an = key included", () =>
		Effect.gen(function* () {
			const repo = yield* checkout;
			yield* GitFixture.git(repo, ["config", "filter.a=b.clean", "cat"]);
			const git = yield* Git;
			// The second layer alone: the first, the allow-list, would refuse the planted filter outright.
			const [, spawns] = yield* GitFixture.recordSpawns(
				Git.withRunOptions(git.lsFiles(repo), { untrusted: true }).pipe(withoutAllowList),
				{ config: ["filter.*.clean", "core.fsmonitor"] },
			);
			const member = spawns.find((spawn) => spawn.argv.includes("ls-files"));
			assert.isDefined(member);
			const clean = (member?.config ?? []).filter((entry) => entry.key === "filter.a=b.clean");
			// The repository's value, then the mode's, which is the one in force.
			assert.deepStrictEqual(clean, [
				{ scope: "local", key: "filter.a=b.clean", value: "cat" },
				{ scope: "command", key: "filter.a=b.clean", value: "" },
			]);
			assert.deepStrictEqual(
				(member?.config ?? []).filter((entry) => entry.key === "core.fsmonitor"),
				[{ scope: "command", key: "core.fsmonitor", value: "false" }],
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("records no config when none is asked for, even under an inherited pattern list", () =>
		Effect.gen(function* () {
			vi.stubEnv("GIT_TRACE2_CONFIG_PARAMS", "core.*");
			const repo = yield* checkout;
			const [, spawns] = yield* GitFixture.recordSpawns(Effect.flatMap(Git, (git) => git.lsFiles(repo)));
			assert.lengthOf(spawns, 1);
			assert.deepStrictEqual(spawns[0]?.config, []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a spawn under a hook's inherited parent sid is still the code under test's, not a child", () =>
		Effect.gen(function* () {
			vi.stubEnv("GIT_TRACE2_PARENT_SID", "20260101T000000.000000Z-Hdeadbeef-P00000001");
			const repo = yield* checkout;
			const [, spawns] = yield* GitFixture.recordSpawns(Effect.flatMap(Git, (git) => git.lsFiles(repo)));
			assert.lengthOf(spawns, 1);
			assert.isFalse(spawns[0]?.child);
		}).pipe(Effect.provide(FixtureLayer)),
	);
	it.effect("a Git member's own spawn carries the cwd it was given and the command it ran", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const repo = yield* checkout;
			const sub = path.join(repo, "sub");
			yield* fs.makeDirectory(sub);
			const [, spawns] = yield* GitFixture.recordSpawns(
				Effect.flatMap(Git, (git) => Effect.zip(git.lsFiles(sub), git.lsFiles(repo), { concurrent: true })),
				{ config: ["core.fsmonitor"] },
			);
			const own = spawns.filter((spawn) => !spawn.child);
			assert.lengthOf(own, 2);
			// Concurrent spawns, so no order is assumed: each is attributed by its own marker, not by position.
			assert.sameMembers(
				own.map((spawn) => spawn.cwd),
				[sub, repo],
			);
			for (const spawn of own) {
				assert.strictEqual(spawn.command, spawn.argv[0]);
				// The attribution marker is the recorder's own, never reported as config.
				assert.isFalse(spawn.config.some((entry) => entry.key.startsWith("EFFECTED_")));
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("git's own children carry the directory git started them in", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const lib = yield* GitFixture.makeRemote(dir, { "lib.txt": "lib\n" }, { name: "lib" });
			yield* GitFixture.git(dir, ["init", "-q", "super"]);
			const root = path.join(dir, "super");
			const [, spawns] = yield* GitFixture.recordSpawns(
				Effect.flatMap(Git, (git) => git.submoduleAdd(root, { url: lib.url, path: "vendor/lib" })),
			);
			const own = spawns.filter((spawn) => !spawn.child);
			assert.isTrue(own.every((spawn) => spawn.cwd === root));
			// The submodule's checkout runs inside it (trace2's `cd` on the child_start), relative to the parent's
			// worktree, which git reports as a real path.
			const fs = yield* FileSystem.FileSystem;
			const real = yield* fs.realPath(root);
			const checkoutChild = spawns.find((spawn) => spawn.child && spawn.argv.includes("checkout"));
			assert.isDefined(checkoutChild);
			assert.strictEqual(checkoutChild?.cwd, path.join(real, "vendor/lib"));
			// Every child is somewhere: none is reported with an empty directory.
			for (const spawn of spawns) assert.isAbove(spawn.cwd.length, 0, spawn.argv.join(" "));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("GitFixture.git env (real git)", () => {
	it.effect("adds a variable to one run: GIT_INDEX_FILE stages into another index, the real one untouched", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const work = path.join(dir, "work");
			yield* fs.makeDirectory(work);
			yield* GitFixture.git(work, ["init", "-q"]);
			yield* fs.writeFileString(path.join(work, "a.txt"), "a\n");
			const scratch = path.join(dir, "scratch-index");

			yield* GitFixture.git(work, ["add", "--", "a.txt"], { env: { GIT_INDEX_FILE: scratch } });
			assert.strictEqual(yield* GitFixture.git(work, ["ls-files"], { env: { GIT_INDEX_FILE: scratch } }), "a.txt");
			// Control: the same listing against the checkout's own index sees nothing staged.
			assert.strictEqual(yield* GitFixture.git(work, ["ls-files"]), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("never lets a variable undo a fixture pin", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const work = path.join(dir, "work");
			yield* fs.makeDirectory(work);
			yield* GitFixture.git(work, ["init", "-q"]);
			yield* GitFixture.git(work, ["commit", "-q", "--allow-empty", "-m", "pinned"], {
				env: { GIT_AUTHOR_NAME: "Someone Else" },
			});
			assert.strictEqual(yield* GitFixture.git(work, ["log", "-1", "--format=%an"]), "Effected Fixture");
			assert.strictEqual(
				yield* GitFixture.git(work, ["var", "GIT_AUTHOR_IDENT"], { env: { GIT_AUTHOR_NAME: "Someone Else" } }),
				"Effected Fixture <fixture@example.com> 978307200 +0000",
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("LocalRemote.advance and GitFixture.gitBytes (real git)", () => {
	it.effect("advance commits on top of a branch another clone pushed, where push is refused", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" });
			// The code under test's side: a clone that pushes its own branch, and a commit to main.
			const clone = path.join(dir, "clone");
			yield* GitFixture.git(dir, ["clone", "-q", remote.path, clone]);
			yield* fs.writeFileString(path.join(clone, "pr.txt"), "pr\n");
			yield* GitFixture.git(clone, ["add", "pr.txt"]);
			yield* GitFixture.git(clone, ["commit", "-q", "-m", "pr"]);
			yield* GitFixture.git(clone, ["push", "-q", "origin", "HEAD:refs/heads/pr", "HEAD:refs/heads/main"]);
			const pushed = yield* GitFixture.git(clone, ["rev-parse", "HEAD"]);
			assert.strictEqual(yield* remote.head("pr"), pushed);
			// Control: the fixture's own copy of main is behind, so a plain push is refused as a non-fast-forward.
			const refused = yield* Effect.flip(remote.push({ "late.txt": "late\n" }, "late"));
			assert.strictEqual(refused.code, "git-failed");
			assert.strictEqual(yield* remote.head(), pushed);
			// The remote moves under the clone: a commit on the branch it pushed, and one on the base it pushed too.
			const onBranch = yield* remote.advance("pr", { "review.txt": "a person pushed\n" }, "review");
			assert.strictEqual(yield* remote.head("pr"), onBranch);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", `${onBranch}~1`]), pushed);
			const onBase = yield* remote.advance("main", { "base.txt": "base advanced\n" }, "base", {
				remove: ["README.md"],
			});
			assert.strictEqual(yield* remote.head(), onBase);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", `${onBase}~1`]), pushed);
			assert.strictEqual(yield* GitFixture.git(remote.path, ["ls-tree", "--name-only", onBase]), "base.txt\npr.txt");
			// The clone sees both moves on its next fetch.
			yield* GitFixture.git(clone, ["fetch", "-q", "origin"]);
			assert.strictEqual(yield* GitFixture.git(clone, ["rev-parse", "origin/pr"]), onBranch);
			// After an advance, push works on that branch again: the fixture's copy is at the new tip.
			const next = yield* remote.push({ "more.txt": "more\n" }, "more", { branch: "pr" });
			assert.strictEqual(yield* GitFixture.git(remote.path, ["rev-parse", `${next}~1`]), onBranch);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("advance fails git-failed for a branch the remote lacks, and empty-commit when nothing changes", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" });
			const missing = yield* Effect.flip(remote.advance("nope", { "a.txt": "a\n" }, "a"));
			assert.strictEqual(missing.code, "git-failed");
			const empty = yield* Effect.flip(remote.advance("main", { "README.md": "hello\n" }, "same"));
			assert.strictEqual(empty.code, "empty-commit");
			assert.strictEqual(empty.branch, "main");
			assert.strictEqual(yield* remote.head(), remote.seedHead);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("gitBytes answers stdout byte for byte, where git trims the trailing newlines", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			const content = Uint8Array.from([0x61, 0x0a, 0x0a, 0xff, 0x0a, 0x0a]);
			const remote = yield* GitFixture.makeRemote(dir, { "blob.bin": content, "text.txt": "t\n\n\n" });
			assert.deepStrictEqual(yield* GitFixture.gitBytes(remote.path, ["cat-file", "blob", "main:blob.bin"]), content);
			assert.deepStrictEqual(
				yield* GitFixture.gitBytes(remote.path, ["cat-file", "blob", "main:text.txt"]),
				new TextEncoder().encode("t\n\n\n"),
			);
			// Control: the text variant drops them.
			assert.strictEqual(yield* GitFixture.git(remote.path, ["cat-file", "blob", "main:text.txt"]), "t");
			const failed = yield* Effect.flip(GitFixture.gitBytes(remote.path, ["cat-file", "blob", "main:nope"]));
			assert.strictEqual(failed.code, "git-failed");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("GitFixture.layerWith beforeSpawn (real git)", () => {
	it.effect("runs before each process a Git member starts, with its arguments, and the process sees what it did", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			yield* GitFixture.git(dir, ["init", "-q"]);
			const seen: Array<ReadonlyArray<string>> = [];
			const beforeSpawn = (argv: ReadonlyArray<string>) =>
				Effect.sync(() => {
					seen.push(argv);
				}).pipe(
					Effect.andThen(
						argv.includes("ls-files")
							? Effect.orDie(fs.writeFileString(path.join(dir, "late.txt"), "late\n"))
							: Effect.void,
					),
				);
			const git = yield* Git;
			// The file did not exist when the member was called: the listing process started after the step wrote it.
			const untracked = yield* git.untrackedFiles(dir).pipe(Effect.provide(GitFixture.layerWith({ beforeSpawn })));
			assert.deepStrictEqual([...untracked], ["late.txt"]);
			assert.strictEqual(seen.length, 1);
			assert.include(seen[0], "ls-files");

			// The fixture's own git calls are not a member's, and a call outside the layer's reach is not in it.
			yield* GitFixture.git(dir, ["status", "--porcelain"]).pipe(Effect.provide(GitFixture.layerWith({ beforeSpawn })));
			yield* git.untrackedFiles(dir);
			assert.strictEqual(seen.length, 1);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("is given the -c pairs the service adds in front of the subcommand, and every process of the member", () =>
		Effect.gen(function* () {
			const dir = yield* tempDir;
			yield* GitFixture.git(dir, ["init", "-q"]);
			const seen: Array<ReadonlyArray<string>> = [];
			const beforeSpawn = (argv: ReadonlyArray<string>) =>
				Effect.sync(() => {
					seen.push(argv);
				});
			const git = yield* Git;
			yield* Git.withRunOptions(git.lsFiles(dir), { untrusted: true }).pipe(
				Effect.provide(GitFixture.layerWith({ beforeSpawn })),
			);
			const own = seen.filter((argv) => argv.includes("ls-files"));
			assert.strictEqual(own.length, 1);
			assert.strictEqual(own[0]?.[0], "-c");
			// Untrusted mode's discovery reads are processes of the member too.
			assert.isAbove(seen.length, 1);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a failure in the step is a defect of the member's call, and the process never starts", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			yield* GitFixture.git(dir, ["init", "-q"]);
			yield* fs.writeFileString(path.join(dir, "a.txt"), "a\n");
			const git = yield* Git;
			const exit = yield* git
				.add(dir, ["."])
				.pipe(Effect.provide(GitFixture.layerWith({ beforeSpawn: () => Effect.die("the step failed") })), Effect.exit);
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) assert.isTrue(Cause.hasDies(exit.cause));
			assert.strictEqual(yield* GitFixture.git(dir, ["ls-files"]), "");
			// Control: the same call with no step stages the file.
			yield* git.add(dir, ["."]);
			assert.strictEqual(yield* GitFixture.git(dir, ["ls-files"]), "a.txt");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
