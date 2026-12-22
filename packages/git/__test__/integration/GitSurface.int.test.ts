// @module-tag int
// Proves the Task 3-6 surface additions (nameStatus, the promoted working-tree
// primitives, the quiet probes, commitInfo/status, and the mutating tier)
// against a REAL git binary and a real filesystem, through
// @effect/platform-node's NodeServices.layer. ../Git.int.test.ts remains the
// authority for the ORIGINAL surface (show/lsTree/refExists/mergeBase/
// changedFiles/workingChanges/revParse/checkout) and the runCollected
// backpressure guard; this file is the only place the expanded surface meets
// real git.
//
// Two fixtures, each in their own mkdtemp dir removed in afterAll:
//  - Fixture A: a single introspection repository with a rename, a modified
//    file, a staged addition and an untracked file, exercising the read tier.
//  - Fixture B: one read-only "library" repo plus a fresh "superproject" per
//    test, exercising the mutating tier (submoduleAdd, add, fetch, checkout
//    --detach, sparseCheckoutSet, submoduleUpdate) against a local file://
//    remote.
//
// Every test in this file is independent of its siblings' run order: the
// suite passes under `--sequence.shuffle` with any seed. A shared fixture is
// therefore read-only to the tests that share it, or any write a test makes to
// it is scoped (acquireUseRelease) or lands outside the working tree.
//
// git >= 2.38 blocks file-protocol submodules unless protocol.file.allow is
// set to "always" — the superproject (and any clone of it) sets that BEFORE
// the submodule operation that would otherwise be refused.

import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, afterEach, assert, beforeAll, describe, it } from "@effect/vitest";
import { Cause, DateTime, Effect, Exit, Layer, Option, Result } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { vi } from "vitest";
import {
	BranchUpstream,
	Git,
	NotARepositoryError,
	TreeIdentity,
	UnknownRefError,
	UpstreamBranch,
} from "../../src/Git.js";
import { REPOSITORY_ENV_VARS } from "../../src/internal/repositoryEnv.js";
import { runCollected } from "../../src/internal/run.js";

// Every git spawn in this file runs with SUITE_ENV, handed to the spawn itself
// (the `Git` service's through `Git.layerRunOptions`, the raw fixture spawns
// through their own `env`) and never written to `process.env`:
//
//  - GIT_CONFIG_GLOBAL / GIT_CONFIG_SYSTEM: the `Git` service probes
//    `ssh.variant` before every network-touching member, and that read is a
//    MERGED config read — so without this it reaches the developer's or
//    runner's own global git config. A machine with a global `ssh.variant`
//    outside `auto`/`ssh` would decline the ssh pin and fail the assertions
//    below with a message that says nothing about why. Pointing both config
//    scopes at /dev/null makes every git spawn in this file see only the
//    repository config its fixture wrote. Safe here because the fixtures pin
//    everything they depend on locally, including `init.defaultBranch`.
//  - GIT_ALLOW_PROTOCOL: git >= 2.38 (CVE-2022-39253) refuses a file://
//    submodule remote unless explicitly allowed. Probed against the installed
//    git (2.54.0): a repo-local `git config protocol.file.allow always` on the
//    superproject does NOT reach `git submodule add`'s internal clone
//    subprocess — only a command-line `-c`, the environment, or global config
//    do. A run option's `env` reaches the service's own
//    submoduleAdd/fetch/sparseCheckoutSet spawns, and git passes it on to the
//    clone it runs. The fixtures below also set the repo-local config,
//    matching the documented mutating-tier contract, but it is this
//    environment variable that actually authorizes the file-protocol
//    clone/fetch on this git version.
const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
} as const;

/** Resolves both `Git`, every spawn under {@link SUITE_ENV}, and every Node platform service (including the real `ChildProcessSpawner`). */
const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

/** Runs `effect` against the real stack. */
const run = <A, E>(effect: Effect.Effect<A, E, Git | ChildProcessSpawner.ChildProcessSpawner>) =>
	effect.pipe(Effect.provide(TestLayer));

/** The locale and prompt pins the `Git` service applies to its own spawns (#670), plus {@link SUITE_ENV}. */
const FIXTURE_ENV = { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV } as const;

/**
 * Runs one raw `git` invocation for fixture setup — the operations that are
 * deliberately NOT part of the `Git` surface (init, config, add, commit,
 * branch, tag, mv, clone, remote, update-ref, symbolic-ref). Dies loudly
 * (never cascades as a passed test) if git itself could not be spawned, or if
 * it ran and exited non-zero.
 */
const runFixtureGit = (
	cwd: string,
	args: ReadonlyArray<string>,
): Effect.Effect<string, never, ChildProcessSpawner.ChildProcessSpawner> =>
	runCollected(ChildProcess.setCwd(ChildProcess.make("git", args, { env: FIXTURE_ENV, extendEnv: true }), cwd)).pipe(
		Effect.orDie,
		Effect.flatMap((result) =>
			result.exitCode === 0
				? Effect.succeed(result.stdout)
				: Effect.die(
						new Error(
							`fixture setup failed: git ${args.join(" ")} in ${cwd} (exit ${result.exitCode}): ${result.stderr}`,
						),
					),
		),
	);

/** Confirms a path exists on the real FS — dies (via the rejected promise) if it does not. */
const assertExists = (path: string): Effect.Effect<void> => Effect.promise(() => stat(path)).pipe(Effect.asVoid);

describe("Git surface — introspection repository (fixture A)", () => {
	let dirA: string;
	let commit1Sha: string;

	/**
	 * commit1 = a.txt ("one") + sub/c.txt ("c"); then sub/c.txt is renamed to
	 * renamed.txt, a.txt is modified, staged.txt is staged new, and
	 * untracked.txt is left untracked — every stage of the working tree in one
	 * fixture.
	 */
	beforeAll(async () => {
		dirA = await mkdtemp(join(tmpdir(), "effected-git-surface-a-"));
		commit1Sha = await Effect.runPromise(
			run(
				Effect.gen(function* () {
					const raw = (args: ReadonlyArray<string>) => runFixtureGit(dirA, args);

					yield* raw(["-c", "init.defaultBranch=main", "init"]);
					yield* raw(["config", "user.email", "git-integration@example.com"]);
					yield* raw(["config", "user.name", "Git Integration"]);

					yield* Effect.promise(() => writeFile(join(dirA, "a.txt"), "one\n"));
					yield* Effect.promise(() => mkdir(join(dirA, "sub"), { recursive: true }));
					yield* Effect.promise(() => writeFile(join(dirA, "sub", "c.txt"), "c\n"));
					yield* raw(["add", "-A"]);
					yield* raw(["-c", "commit.gpgsign=false", "commit", "-m", "commit1"]);
					const commit1 = (yield* raw(["rev-parse", "HEAD"])).trim();

					yield* raw(["mv", "sub/c.txt", "renamed.txt"]);
					yield* Effect.promise(() => writeFile(join(dirA, "a.txt"), "two\n"));
					yield* Effect.promise(() => writeFile(join(dirA, "staged.txt"), "staged\n"));
					yield* raw(["add", "staged.txt"]);
					yield* Effect.promise(() => writeFile(join(dirA, "untracked.txt"), "loose\n"));

					return commit1;
				}),
			),
		);
	}, 30_000);

	afterAll(async () => {
		if (dirA) await rm(dirA, { recursive: true, force: true });
	});

	it.effect("nameStatus (working-tree form) reports modify, rename and add with typed statuses", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.nameStatus(dirA, { base: "HEAD" });

				const modified = entries.find((entry) => entry.path === "a.txt");
				assert.isDefined(modified);
				assert.strictEqual(modified?.status, "modified");

				const renamed = entries.find((entry) => entry.path === "renamed.txt");
				assert.isDefined(renamed);
				assert.strictEqual(renamed?.status, "renamed");
				assert.strictEqual(renamed?.oldPath, "sub/c.txt");

				const added = entries.find((entry) => entry.path === "staged.txt");
				assert.isDefined(added);
				assert.strictEqual(added?.status, "added");

				// untracked.txt never appears in a diff.
				assert.isUndefined(entries.find((entry) => entry.path === "untracked.txt"));
			}),
		),
	);

	it.effect("the promoted primitives partition the working tree", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const unstaged = yield* git.unstagedChanges(dirA);
				const staged = yield* git.stagedChanges(dirA);
				const untracked = yield* git.untrackedFiles(dirA);

				assert.include(unstaged, "a.txt");
				assert.include(staged, "staged.txt");
				// --name-only reports only the NEW path for a staged rename (unlike
				// --name-status's three-token form, which carries the old path too) —
				// probed against real git; "the rename pair" is visible via nameStatus
				// above, not through this name-only primitive.
				assert.include(staged, "renamed.txt");
				assert.notInclude(staged, "sub/c.txt");
				assert.deepStrictEqual(untracked, ["untracked.txt"]);
			}),
		),
	);

	it.effect("status --porcelain reports the same tree with XY codes", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.status(dirA);

				const untrackedEntry = entries.find((entry) => entry.path === "untracked.txt");
				assert.isDefined(untrackedEntry);
				assert.strictEqual(untrackedEntry?.x, "?");
				assert.strictEqual(untrackedEntry?.y, "?");

				const renamedEntry = entries.find((entry) => entry.path === "renamed.txt");
				assert.isDefined(renamedEntry);
				assert.strictEqual(renamedEntry?.x, "R");
				assert.strictEqual(renamedEntry?.origPath, "sub/c.txt");
			}),
		),
	);

	it.effect("lsTree with a pathspec narrows to the subtree", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.lsTree(dirA, commit1Sha, { pathspec: ["sub"] });
				assert.deepStrictEqual(
					entries.map((entry) => entry.path),
					["sub/c.txt"],
				);
			}),
		),
	);

	it.effect("configGet reads what configSet wrote, and -f writes into an explicit file", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;

				yield* git.configSet(dirA, "test.kit", "yes");
				assert.deepStrictEqual(yield* git.configGet(dirA, "test.kit"), Option.some("yes"));
				assert.deepStrictEqual(yield* git.configGet(dirA, "test.unset"), Option.none());

				// The explicit file lives under .git/, outside the working tree: written
				// into the checkout it would be one more untracked file, and the
				// partition test's untracked listing would then depend on run order.
				const modcfg = join(dirA, ".git", "modcfg");
				yield* git.configSet(dirA, "submodule.x.shallow", "true", { file: modcfg });
				const written = yield* runFixtureGit(dirA, ["config", "-f", modcfg, "--get", "submodule.x.shallow"]);
				assert.strictEqual(written.trim(), "true");
			}),
		),
	);

	it.effect("remoteUrl is none before a remote exists and some after", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.deepStrictEqual(yield* git.remoteUrl(dirA), Option.none());

				yield* runFixtureGit(dirA, ["remote", "add", "origin", "https://example.com/o/r.git"]);
				assert.deepStrictEqual(yield* git.remoteUrl(dirA), Option.some("https://example.com/o/r.git"));
			}),
		),
	);

	it.effect("defaultBranch is none until origin/HEAD is set symbolically", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.deepStrictEqual(yield* git.defaultBranch(dirA), Option.none());

				yield* runFixtureGit(dirA, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
				yield* runFixtureGit(dirA, ["symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main"]);

				assert.deepStrictEqual(yield* git.defaultBranch(dirA), Option.some("main"));
			}),
		),
	);

	it.effect("currentBranch names the branch, and repoRoot agrees with rev-parse", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.deepStrictEqual(yield* git.currentBranch(dirA), Option.some("main"));

				const root = yield* git.repoRoot(dirA);
				const expected = (yield* runFixtureGit(dirA, ["rev-parse", "--show-toplevel"])).trim();
				assert.strictEqual(root, expected);
			}),
		),
	);

	it.effect("commitInfo reads HEAD's sha, N signature and exact message", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const info = yield* git.commitInfo(dirA);
				const sha = yield* git.revParse(dirA, "HEAD");

				assert.strictEqual(info.sha, sha);
				// The fixture's commits are never signed.
				assert.strictEqual(info.signatureStatus, "N");
				// Raw %B output is byte-identical to commitInfo's untrimmed message —
				// a trim or mutation anywhere in the pipeline breaks this equality.
				const expectedMessage = yield* runFixtureGit(dirA, ["log", "-1", "--format=%B"]);
				assert.strictEqual(info.message, expectedMessage);
			}),
		),
	);
});

describe("Git surface — submodule/fetch pair (fixture B)", () => {
	let libDir: string;
	let libTagSha: string;
	/** Every superproject and clone a test built, removed together in afterAll. */
	const scratchDirs: Array<string> = [];

	/**
	 * "library" = a one-commit repo on `main`, tagged `v1.0.0`. It is the one
	 * fixture the block shares, and it is read-only: every test fetches or
	 * clones FROM it and writes into a superproject of its own, so no test can
	 * leave state a sibling then trips over, whatever order the suite runs in.
	 */
	beforeAll(async () => {
		libDir = await mkdtemp(join(tmpdir(), "effected-git-surface-lib-"));
		libTagSha = await Effect.runPromise(
			run(
				Effect.gen(function* () {
					const rawLib = (args: ReadonlyArray<string>) => runFixtureGit(libDir, args);

					yield* rawLib(["-c", "init.defaultBranch=main", "init"]);
					yield* rawLib(["config", "user.email", "git-integration@example.com"]);
					yield* rawLib(["config", "user.name", "Git Integration"]);
					yield* Effect.promise(() => writeFile(join(libDir, "lib.txt"), "library\n"));
					yield* rawLib(["add", "-A"]);
					yield* rawLib(["-c", "commit.gpgsign=false", "commit", "-m", "lib commit"]);
					yield* rawLib(["tag", "v1.0.0"]);
					return (yield* rawLib(["rev-parse", "v1.0.0"])).trim();
				}),
			),
		);
	}, 30_000);

	afterAll(async () => {
		if (libDir) await rm(libDir, { recursive: true, force: true });
		await Promise.all(scratchDirs.map((dir) => rm(dir, { recursive: true, force: true })));
	});

	/** A fresh mkdtemp directory the block owns and removes in afterAll. */
	const scratchDir = (prefix: string) =>
		Effect.promise(() => mkdtemp(join(tmpdir(), prefix))).pipe(
			Effect.tap((dir) =>
				Effect.sync(() => {
					scratchDirs.push(dir);
				}),
			),
		);

	/**
	 * "superproject" = an empty repo with `protocol.file.allow always` set
	 * BEFORE any submodule operation — git >= 2.38 refuses a file:// submodule
	 * otherwise (see the GIT_ALLOW_PROTOCOL note above for what actually
	 * authorizes the internal clone).
	 */
	const emptySuperproject = Effect.fn("emptySuperproject")(function* () {
		const superDir = yield* scratchDir("effected-git-surface-super-");
		const raw = (args: ReadonlyArray<string>) => runFixtureGit(superDir, args);
		yield* raw(["-c", "init.defaultBranch=main", "init"]);
		yield* raw(["config", "user.email", "git-integration@example.com"]);
		yield* raw(["config", "user.name", "Git Integration"]);
		yield* raw(["config", "protocol.file.allow", "always"]);
		return superDir;
	});

	/**
	 * A superproject that has already vendored the library at `vendor/lib` and
	 * committed it — raw fixture git, not the service, so a test of a later
	 * stage does not rest on the `submoduleAdd` test having run first.
	 */
	const vendoredSuperproject = Effect.fn("vendoredSuperproject")(function* () {
		const superDir = yield* emptySuperproject();
		yield* runFixtureGit(superDir, ["submodule", "add", libDir, "vendor/lib"]);
		yield* runFixtureGit(superDir, ["-c", "commit.gpgsign=false", "commit", "-m", "vendor lib"]);
		const subDir = join(superDir, "vendor", "lib");
		yield* assertExists(join(subDir, "lib.txt"));
		return { superDir, subDir };
	});

	it.effect(
		"submoduleAdd vendors the library and add stages the result",
		() =>
			run(
				Effect.gen(function* () {
					const git = yield* Git;
					const superDir = yield* emptySuperproject();
					// No depth: local-path clones ignore/warn on --depth; the depth argv
					// is already unit-tested.
					yield* git.submoduleAdd(superDir, { url: libDir, path: "vendor/lib" });
					yield* assertExists(join(superDir, "vendor", "lib", "lib.txt"));

					yield* git.add(superDir, [".gitmodules", "vendor/lib"]);
					const entries = yield* git.status(superDir);

					const gitmodules = entries.find((entry) => entry.path === ".gitmodules");
					assert.isDefined(gitmodules);
					assert.strictEqual(gitmodules?.x, "A");

					const vendorLib = entries.find((entry) => entry.path === "vendor/lib");
					assert.isDefined(vendorLib);
					assert.strictEqual(vendorLib?.x, "A");
				}),
			),
		20_000,
	);

	it.effect(
		"fetch tag + checkout --detach pins the submodule, currentBranch reads none",
		() =>
			run(
				Effect.gen(function* () {
					const git = yield* Git;
					const { subDir } = yield* vendoredSuperproject();
					yield* git.fetch(subDir, { ref: "v1.0.0", tag: true });
					yield* git.checkout(subDir, "FETCH_HEAD", { detach: true });

					assert.deepStrictEqual(yield* git.currentBranch(subDir), Option.none());
					assert.strictEqual(yield* git.revParse(subDir, "HEAD"), libTagSha);
				}),
			),
		20_000,
	);

	it.effect(
		"fetch of a tag the remote does not have fails typed",
		() =>
			run(
				Effect.gen(function* () {
					const git = yield* Git;
					const { subDir } = yield* vendoredSuperproject();
					// Control: the library really is reachable from this submodule, so
					// the failure below can only be the missing tag, never a missing
					// remote or a directory that is not a repository.
					yield* git.fetch(subDir, { ref: "v1.0.0", tag: true });

					const exit = yield* Effect.exit(git.fetch(subDir, { ref: "v9.9.9", tag: true }));
					assert.isTrue(Exit.isFailure(exit));
					if (Exit.isFailure(exit)) {
						const found = Cause.findFail(exit.cause);
						assert.isTrue(Result.isSuccess(found));
						if (Result.isSuccess(found)) {
							assert.instanceOf(found.success.error, UnknownRefError);
							assert.strictEqual(found.success.error.ref, "v9.9.9");
						}
					}
				}),
			),
		20_000,
	);

	it.effect(
		"sparseCheckoutSet --no-cone narrows the submodule's tree",
		() =>
			run(
				Effect.gen(function* () {
					const git = yield* Git;
					const { subDir } = yield* vendoredSuperproject();
					yield* git.sparseCheckoutSet(subDir, ["src"], { cone: false });
					assert.deepStrictEqual(yield* git.configGet(subDir, "core.sparseCheckout"), Option.some("true"));
					// The narrowing must be real, not just configured: lib.txt sits at the
					// tree root, outside the "src" pattern, so it leaves the working tree.
					const libGone = yield* Effect.promise(() =>
						stat(join(subDir, "lib.txt")).then(
							() => false,
							() => true,
						),
					);
					assert.isTrue(libGone);
				}),
			),
		20_000,
	);

	it.effect(
		"a fresh clone materializes the submodule via submoduleUpdate --init",
		() =>
			run(
				Effect.gen(function* () {
					const git = yield* Git;
					// The vendored superproject carries the "vendor lib" commit, so the
					// clone has something to check out.
					const { superDir } = yield* vendoredSuperproject();
					const cloneDir = yield* scratchDir("effected-git-surface-clone-");
					yield* runFixtureGit(tmpdir(), ["clone", superDir, cloneDir]);
					// Any clone needs protocol.file.allow set BEFORE submoduleUpdate --init too.
					yield* runFixtureGit(cloneDir, ["config", "protocol.file.allow", "always"]);

					yield* git.submoduleUpdate(cloneDir, { init: true, paths: ["vendor/lib"] });
					yield* assertExists(join(cloneDir, "vendor", "lib", "lib.txt"));
				}),
			),
		30_000,
	);
});

// Fixture C is `Git.log`'s own: it is the only member whose answer depends on
// the SHAPE of history rather than one tree, so it needs a repository with a
// rename across the scoped path, an off-pathspec commit, and a real merge.
// A mock spawner can pin the parser; only real git can tell us whether
// `--follow` actually walks the rename and whether `--diff-merges` actually
// changes what a merge contributes.
describe("Git.log — history repository (fixture C)", () => {
	let dirC: string;
	let emptyDir: string;

	/**
	 * main:  c1 (tracked/old.txt + other.txt)
	 *     -> c2 (tracked/old.txt renamed to tracked/new.txt)
	 *     -> c3 (other.txt only — the off-pathspec commit)
	 *     -> c4 (main edits tracked/new.txt)   \
	 *        side branched at c2, also edits it -> merge (conflict, resolved)
	 */
	beforeAll(async () => {
		dirC = await mkdtemp(join(tmpdir(), "effected-git-log-c-"));
		emptyDir = await mkdtemp(join(tmpdir(), "effected-git-log-empty-"));
		await Effect.runPromise(
			run(
				Effect.gen(function* () {
					const raw = (args: ReadonlyArray<string>) => runFixtureGit(dirC, args);
					const commit = (message: string) => raw(["-c", "commit.gpgsign=false", "commit", "-m", message]);

					yield* raw(["-c", "init.defaultBranch=main", "init"]);
					yield* raw(["config", "user.email", "log-integration@example.com"]);
					yield* raw(["config", "user.name", "Log Integration"]);

					yield* Effect.promise(() => mkdir(join(dirC, "tracked"), { recursive: true }));
					yield* Effect.promise(() => writeFile(join(dirC, "tracked", "old.txt"), "one\n"));
					yield* Effect.promise(() => writeFile(join(dirC, "other.txt"), "other\n"));
					// A path with a space, to prove -z leaves names unquoted.
					yield* Effect.promise(() => writeFile(join(dirC, "a name.txt"), "spaced\n"));
					yield* raw(["add", "-A"]);
					yield* commit("c1");

					yield* raw(["mv", "tracked/old.txt", "tracked/new.txt"]);
					yield* commit("c2");
					const branchPoint = (yield* raw(["rev-parse", "HEAD"])).trim();

					yield* Effect.promise(() => writeFile(join(dirC, "other.txt"), "other again\n"));
					yield* raw(["add", "-A"]);
					yield* commit("c3");

					yield* Effect.promise(() => writeFile(join(dirC, "tracked", "new.txt"), "main\n"));
					yield* raw(["add", "-A"]);
					yield* commit("c4");

					yield* raw(["checkout", "-b", "side", branchPoint]);
					yield* Effect.promise(() => writeFile(join(dirC, "tracked", "new.txt"), "side\n"));
					yield* raw(["add", "-A"]);
					yield* commit("side");

					yield* raw(["checkout", "main"]);
					// The merge conflicts on purpose; the resolution is what makes the
					// merge commit differ from its first parent.
					yield* runCollected(
						ChildProcess.setCwd(
							ChildProcess.make("git", ["merge", "side"], { env: FIXTURE_ENV, extendEnv: true }),
							dirC,
						),
					).pipe(Effect.orDie);
					yield* Effect.promise(() => writeFile(join(dirC, "tracked", "new.txt"), "resolved\n"));
					yield* raw(["add", "-A"]);
					yield* commit("merge side");

					yield* runFixtureGit(emptyDir, ["-c", "init.defaultBranch=main", "init"]);
				}),
			),
		);
	}, 60_000);

	afterAll(async () => {
		if (dirC) await rm(dirC, { recursive: true, force: true });
		if (emptyDir) await rm(emptyDir, { recursive: true, force: true });
	});

	it.effect("--follow walks a real rename; the same query without it stops at the rename", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const followed = yield* git.log(dirC, { paths: ["tracked/new.txt"], follow: true });
				const unfollowed = yield* git.log(dirC, { paths: ["tracked/new.txt"] });

				// The discriminating pair: `--follow` reaches back past c2's rename to
				// c1, where the blob was still tracked/old.txt. Without it, history
				// for this path begins at the rename. Note this is NOT a
				// longer-vs-shorter comparison — `--follow` also drops merge commits
				// (probed against git 2.54), so the two walks are the same LENGTH here
				// and only their contents discriminate.
				assert.include(
					followed.flatMap((entry) => entry.paths),
					"tracked/old.txt",
				);
				assert.notInclude(
					unfollowed.flatMap((entry) => entry.paths),
					"tracked/old.txt",
				);
				// ...and the merge, present unfollowed, is gone under --follow.
				const merged = unfollowed.find((entry) => entry.paths.length === 0);
				assert.isDefined(merged);
				assert.isUndefined(followed.find((entry) => entry.sha === merged?.sha));
			}),
		),
	);

	it.effect("a pathspec scopes the walk — an off-pathspec commit never appears", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const scoped = yield* git.log(dirC, { paths: ["other.txt"] });
				const everything = yield* git.log(dirC);

				assert.isTrue(scoped.length < everything.length);
				// Every scoped entry touched other.txt and nothing that is not it.
				for (const entry of scoped) {
					assert.deepStrictEqual(entry.paths, ["other.txt"]);
				}
				// The control: c2's rename IS in the unscoped walk, so the absence
				// above is scoping rather than an empty query.
				assert.include(
					everything.flatMap((entry) => entry.paths),
					"tracked/new.txt",
				);
			}),
		),
	);

	it.effect("firstParentDiffMerges is what gives a merge commit any paths at all", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const plain = yield* git.log(dirC, { paths: ["tracked/new.txt"], limit: 1 });
				const firstParent = yield* git.log(dirC, {
					paths: ["tracked/new.txt"],
					limit: 1,
					firstParentDiffMerges: true,
				});

				// Same commit both times — the merge — but git omits a merge's diff by
				// default, so the entry's path list is empty until we ask for the
				// first-parent diff.
				assert.strictEqual(plain[0]?.sha, firstParent[0]?.sha);
				assert.deepStrictEqual(plain[0]?.paths, []);
				assert.deepStrictEqual(firstParent[0]?.paths, ["tracked/new.txt"]);
			}),
		),
	);

	it.effect("entries arrive newest-first with real, ordered, decoded dates", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.log(dirC);
				assert.isTrue(entries.length >= 5);
				for (let index = 1; index < entries.length; index++) {
					const newer = entries[index - 1];
					const older = entries[index];
					assert.isDefined(newer);
					assert.isDefined(older);
					if (newer === undefined || older === undefined) continue;
					assert.isTrue(DateTime.toEpochMillis(newer.committedAt) >= DateTime.toEpochMillis(older.committedAt));
				}
				assert.strictEqual(entries[0]?.authorEmail, "log-integration@example.com");
			}),
		),
	);

	it.effect("limit caps the walk, and limit 0 is the empty listing", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.strictEqual((yield* git.log(dirC, { limit: 2 })).length, 2);
				assert.deepStrictEqual(yield* git.log(dirC, { limit: 0 }), []);
			}),
		),
	);

	it.effect("a path with a space comes back raw, never C-quoted", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.log(dirC, { paths: ["a name.txt"], follow: true });
				assert.deepStrictEqual(entries.at(-1)?.paths, ["a name.txt"]);
			}),
		),
	);

	it.effect("an unborn HEAD is the empty listing against real git, not a failure", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.deepStrictEqual(yield* git.log(emptyDir), []);
			}),
		),
	);

	it.effect("a directory that is not a repository still fails NotARepositoryError", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const error = yield* Effect.flip(git.log(tmpdir()));
				assert.isTrue(error instanceof NotARepositoryError);
			}),
		),
	);
});

describe("Git surface — repository identity across worktrees (commonDir)", () => {
	let base: string;
	let main: string;
	let worktree: string;
	let linked: string;
	let bare: string;
	let spaced: string;
	let outside: string;

	/**
	 * A repository with a subdirectory and one linked worktree, a directory
	 * symlink onto the repository, a bare repository, and a plain directory.
	 * `base` is the UNRESOLVED tmpdir path, so on macOS every cwd below sits
	 * behind the `/var` -> `/private/var` link, and `linked` adds an explicit
	 * symlink so the same trap is exercised on Linux, whose tmpdir is real.
	 */
	beforeAll(async () => {
		base = await mkdtemp(join(tmpdir(), "effected-git-common-dir-"));
		main = join(base, "main");
		worktree = join(base, "worktree");
		linked = join(base, "linked");
		bare = join(base, "bare.git");
		spaced = join(base, "spaced.git ");
		outside = join(base, "outside");
		await mkdir(join(main, "sub"), { recursive: true });
		await mkdir(outside);
		await Effect.runPromise(
			run(
				Effect.gen(function* () {
					yield* runFixtureGit(main, ["-c", "init.defaultBranch=main", "init"]);
					yield* runFixtureGit(main, [
						"-c",
						"user.email=git-integration@example.com",
						"-c",
						"user.name=Git Integration",
						"-c",
						"commit.gpgsign=false",
						"commit",
						"--allow-empty",
						"-m",
						"init",
					]);
					yield* runFixtureGit(main, ["worktree", "add", "-b", "side", worktree]);
					yield* runFixtureGit(base, ["init", "--bare", bare]);
					yield* runFixtureGit(base, ["init", "--bare", spaced]);
				}),
			),
		);
		await symlink(main, linked, "dir");
	});

	afterAll(async () => {
		await rm(base, { recursive: true, force: true });
	});

	it.effect("answers one realpath'd directory from the checkout, a subdirectory, a worktree and a symlink", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const expected = yield* Effect.promise(() => realpath(join(main, ".git")));
				for (const cwd of [main, join(main, "sub"), worktree, linked, join(linked, "sub")]) {
					assert.strictEqual(yield* git.commonDir(cwd), expected, cwd);
				}
			}),
		),
	);

	it.effect("answers the repository directory itself for a bare repository", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				assert.strictEqual(yield* git.commonDir(bare), yield* Effect.promise(() => realpath(bare)));
			}),
		),
	);

	it.effect("keeps a trailing space that belongs to the repository path", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const answer = yield* git.commonDir(spaced);
				assert.strictEqual(answer, yield* Effect.promise(() => realpath(spaced)));
				assert.isTrue(answer.endsWith(" "));
			}),
		),
	);

	it.effect("fails NotARepositoryError outside any repository", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const failure = yield* Effect.flip(git.commonDir(outside));
				assert.instanceOf(failure, NotARepositoryError);
			}),
		),
	);

	it.effect("treeIdentity answers git's physical pair from every spelling of one tree, with no realpath", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const toplevel = yield* Effect.promise(() => realpath(main));
				const commonDir = yield* Effect.promise(() => realpath(join(main, ".git")));
				for (const cwd of [main, join(main, "sub"), linked, join(linked, "sub")]) {
					const identity = yield* git.treeIdentity(cwd);
					assert.deepStrictEqual(identity, Option.some(TreeIdentity.make({ toplevel, commonDir })), cwd);
				}
			}),
		),
	);

	it.effect("treeIdentity relates a linked worktree as a sibling and another repository as different", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const fromMain = Option.getOrThrow(yield* git.treeIdentity(join(main, "sub")));
				const fromLinked = Option.getOrThrow(yield* git.treeIdentity(linked));
				const fromWorktree = Option.getOrThrow(yield* git.treeIdentity(worktree));
				assert.strictEqual(fromWorktree.toplevel, yield* Effect.promise(() => realpath(worktree)));
				assert.strictEqual(TreeIdentity.relation(fromMain, fromLinked), "same-tree");
				assert.strictEqual(TreeIdentity.relation(fromMain, fromWorktree), "sibling-worktree");
				const other = TreeIdentity.make({ toplevel: fromMain.toplevel, commonDir: `${fromMain.commonDir}-other` });
				assert.strictEqual(TreeIdentity.relation(fromMain, other), "different-repo");
			}),
		),
	);

	it.effect("treeIdentity is Option.none with no working tree: bare, inside .git, and outside any repository", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				for (const cwd of [bare, join(main, ".git"), outside]) {
					assert.deepStrictEqual(yield* git.treeIdentity(cwd), Option.none(), cwd);
				}
			}),
		),
	);

	it.effect("repoRoot in a bare repository still fails as a GitCommandError (the no-work-tree row is scoped)", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const failure = yield* Effect.flip(git.repoRoot(bare));
				assert.strictEqual(failure._tag, "GitCommandError");
			}),
		),
	);
});

describe("Git surface — git's stderr echo of a mistyped credential URL is masked", () => {
	let dir: string;

	// This file pins GIT_ALLOW_PROTOCOL=file, under which git refuses the
	// `https` transport before it ever echoes the URL. Widen it for this block
	// only: the inner run option merges over the suite's, key by key.
	const WIDENED = { GIT_ALLOW_PROTOCOL: "file:https" } as const;

	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "effected-git-stderr-mask-"));
	});

	afterAll(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	// Both fail locally, with no network: the `https` helper aborts on a URL with
	// no scheme, and `//...` is a missing local path.
	// The last two hold a quote and a space: the token-wise shape masker splits
	// on those, so only the exact-string mask of the argv's secret catches them.
	for (const remote of [
		"https:://u:tok3n@github.com/o/r",
		"//u:tok3n@h/r",
		"https:://u:to'k3n@github.com/o/r",
		"https:://u:to k3n@github.com/o/r",
	]) {
		it.effect(`${remote}: git echoes the token, the GitCommandError does not`, () =>
			run(
				Effect.gen(function* () {
					// Positive control: real git really does print the token on stderr,
					// so the assertions below can fail.
					const raw = yield* runCollected(
						ChildProcess.setCwd(
							ChildProcess.make("git", ["ls-remote", remote], {
								env: { ...FIXTURE_ENV, ...WIDENED },
								extendEnv: true,
							}),
							dir,
						),
					).pipe(Effect.orDie);
					assert.notStrictEqual(raw.exitCode, 0);
					const secret = remote.includes("to'k3n") ? "to'k3n" : remote.includes("to k3n") ? "to k3n" : "tok3n";
					assert.include(raw.stderr, secret);

					const git = yield* Git;
					const error = yield* Effect.flip(git.lsRemote(dir, remote).pipe(Git.withRunOptions({ env: WIDENED })));
					assert.strictEqual(error._tag, "GitCommandError");
					if (error._tag !== "GitCommandError") return;
					assert.include(error.stderr, "<redacted>");
					for (const field of [error.stderr, error.message, JSON.stringify(error), error.args.join(" ")]) {
						assert.notInclude(field, secret);
						assert.notInclude(field, "k3n");
					}
				}),
			),
		);
	}
});

describe("Git surface — upstream tracking", () => {
	let base: string;
	let repo: string;
	let remote: string;
	let unborn: string;

	const IDENTITY = [
		"-c",
		"user.email=git-integration@example.com",
		"-c",
		"user.name=Git Integration",
		"-c",
		"commit.gpgsign=false",
	];

	/**
	 * A repository whose branches each pin one upstream state, plus a bare
	 * remote and an unborn repository. Every test checks out its own branch in
	 * its own worktree, so tests never move a HEAD another test reads.
	 */
	beforeAll(async () => {
		base = await mkdtemp(join(tmpdir(), "effected-git-upstream-"));
		repo = join(base, "repo");
		remote = join(base, "remote.git");
		unborn = join(base, "unborn");
		await mkdir(repo);
		await mkdir(unborn);
		await Effect.runPromise(
			run(
				Effect.gen(function* () {
					yield* runFixtureGit(base, ["init", "--bare", remote]);
					yield* runFixtureGit(repo, ["-c", "init.defaultBranch=main", "init"]);
					yield* runFixtureGit(repo, [...IDENTITY, "commit", "--allow-empty", "-m", "init"]);
					yield* runFixtureGit(repo, ["remote", "add", "origin", remote]);
					// in-sync: tracks origin/in-sync at the same commit.
					yield* runFixtureGit(repo, ["branch", "in-sync"]);
					yield* runFixtureGit(repo, ["push", "-q", "-u", "origin", "in-sync"]);
					// diverged: one commit ahead, and the remote one commit ahead of it.
					yield* runFixtureGit(repo, ["branch", "diverged"]);
					yield* runFixtureGit(repo, ["push", "-q", "-u", "origin", "diverged"]);
					yield* runFixtureGit(repo, ["worktree", "add", "-q", join(base, "wt-diverged"), "diverged"]);
					yield* runFixtureGit(join(base, "wt-diverged"), [...IDENTITY, "commit", "--allow-empty", "-m", "remote"]);
					yield* runFixtureGit(join(base, "wt-diverged"), ["push", "-q", "origin", "diverged"]);
					yield* runFixtureGit(join(base, "wt-diverged"), ["reset", "-q", "--hard", "HEAD~1"]);
					yield* runFixtureGit(join(base, "wt-diverged"), [...IDENTITY, "commit", "--allow-empty", "-m", "local"]);
					// gone: tracks a remote branch whose remote-tracking ref was deleted.
					yield* runFixtureGit(repo, ["branch", "gone"]);
					yield* runFixtureGit(repo, ["push", "-q", "-u", "origin", "gone"]);
					yield* runFixtureGit(repo, ["update-ref", "-d", "refs/remotes/origin/gone"]);
					// local: tracks the local branch main (remote ".").
					yield* runFixtureGit(repo, ["branch", "--track", "local", "main"]);
					// ambiguous: a local branch named like the remote-tracking ref it tracks.
					// Its own remote ref, so the shadowing local branch shortens no other case.
					yield* runFixtureGit(repo, ["push", "-q", "origin", "main:shadowed"]);
					yield* runFixtureGit(repo, ["branch", "origin/shadowed"]);
					yield* runFixtureGit(repo, ["branch", "ambiguous", "--track", "refs/remotes/origin/shadowed"]);
					// renamed: tracks a remote branch of another name, through a remote whose refspec maps elsewhere.
					yield* runFixtureGit(repo, ["remote", "add", "fork", remote]);
					yield* runFixtureGit(repo, ["config", "remote.fork.fetch", "+refs/heads/*:refs/remotes/mirror/*"]);
					yield* runFixtureGit(repo, ["fetch", "-q", "fork"]);
					yield* runFixtureGit(repo, ["branch", "renamed"]);
					yield* runFixtureGit(repo, ["config", "branch.renamed.remote", "fork"]);
					yield* runFixtureGit(repo, ["config", "branch.renamed.merge", "refs/heads/diverged"]);
					// unmapped: the remote's fetch refspec does not cover the branch it names.
					yield* runFixtureGit(repo, ["remote", "add", "-t", "in-sync", "narrow", remote]);
					yield* runFixtureGit(repo, ["branch", "unmapped"]);
					yield* runFixtureGit(repo, ["config", "branch.unmapped.remote", "narrow"]);
					yield* runFixtureGit(repo, ["config", "branch.unmapped.merge", "refs/heads/diverged"]);
					// twin: a branch and a tag of one name, which git warns about on stderr.
					yield* runFixtureGit(repo, ["branch", "twin", "diverged"]);
					yield* runFixtureGit(repo, ["tag", "twin", "diverged"]);
					for (const branch of ["in-sync", "gone", "local", "ambiguous"]) {
						yield* runFixtureGit(repo, ["worktree", "add", "-q", join(base, `wt-${branch}`), branch]);
					}
					yield* runFixtureGit(repo, ["worktree", "add", "-q", "--detach", join(base, "wt-detached")]);
					yield* runFixtureGit(unborn, ["-c", "init.defaultBranch=fresh", "init"]);
				}),
			),
		);
	});

	afterAll(async () => {
		await rm(base, { recursive: true, force: true });
	});

	const upstreamIn = (dir: string) => Effect.flatMap(Git, (git) => git.upstream(join(base, dir)));

	/** What rev-parse --abbrev-ref @{upstream} answers in `dir`: the string the kit must match byte for byte. */
	const abbrevRef = (dir: string) =>
		runFixtureGit(join(base, dir), ["rev-parse", "--abbrev-ref", "@{upstream}"]).pipe(Effect.map((out) => out.trim()));

	it.effect("reports an in-sync upstream, its short name byte-identical to rev-parse --abbrev-ref", () =>
		run(
			Effect.gen(function* () {
				const upstream = Option.getOrThrow(yield* upstreamIn("wt-in-sync"));
				assert.deepStrictEqual(
					upstream,
					UpstreamBranch.make({
						ref: "refs/remotes/origin/in-sync",
						name: "origin/in-sync",
						gone: false,
						ahead: 0,
						behind: 0,
					}),
				);
				assert.strictEqual(upstream.name, yield* abbrevRef("wt-in-sync"));
			}),
		),
	);

	it.effect("counts commits ahead and behind a diverged upstream", () =>
		run(
			Effect.gen(function* () {
				const upstream = Option.getOrThrow(yield* upstreamIn("wt-diverged"));
				assert.strictEqual(upstream.ahead, 1);
				assert.strictEqual(upstream.behind, 1);
				assert.isFalse(upstream.gone);
			}),
		),
	);

	it.effect("still reports an upstream whose ref was deleted, as gone", () =>
		run(
			Effect.gen(function* () {
				const upstream = Option.getOrThrow(yield* upstreamIn("wt-gone"));
				assert.deepStrictEqual(
					upstream,
					UpstreamBranch.make({
						ref: "refs/remotes/origin/gone",
						name: "origin/gone",
						gone: true,
						ahead: 0,
						behind: 0,
					}),
				);
			}),
		),
	);

	it.effect("reports a local upstream (remote '.') and an ambiguous short name exactly as rev-parse does", () =>
		run(
			Effect.gen(function* () {
				const local = Option.getOrThrow(yield* upstreamIn("wt-local"));
				assert.strictEqual(local.ref, "refs/heads/main");
				assert.strictEqual(local.name, yield* abbrevRef("wt-local"));
				const ambiguous = Option.getOrThrow(yield* upstreamIn("wt-ambiguous"));
				assert.strictEqual(ambiguous.name, yield* abbrevRef("wt-ambiguous"));
				assert.strictEqual(ambiguous.name, "remotes/origin/shadowed");
			}),
		),
	);

	it.effect("is Option.none with no upstream, a detached HEAD, and an unborn branch", () =>
		run(
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* upstreamIn("repo"), Option.none());
				assert.deepStrictEqual(yield* upstreamIn("wt-detached"), Option.none());
				assert.deepStrictEqual(yield* upstreamIn("unborn"), Option.none());
			}),
		),
	);

	it.effect("fails NotARepositoryError outside any repository", () =>
		run(
			Effect.gen(function* () {
				const failure = yield* Effect.flip(upstreamIn(""));
				assert.instanceOf(failure, NotARepositoryError);
			}),
		),
	);

	const upstreamOf = (branch: string) => Effect.flatMap(Git, (git) => git.upstreamOf(repo, branch));

	it.effect("upstreamOf reads a branch that is not checked out, as upstream reads it where it is", () =>
		run(
			Effect.gen(function* () {
				for (const branch of ["in-sync", "diverged", "gone", "local", "ambiguous"]) {
					const { remote: name, remoteRef, ...tracked } = Option.getOrThrow(yield* upstreamOf(branch));
					assert.deepStrictEqual({ ...tracked }, { ...Option.getOrThrow(yield* upstreamIn(`wt-${branch}`)) }, branch);
					assert.strictEqual(name, branch === "local" ? "." : "origin");
					assert.strictEqual(
						remoteRef,
						`refs/heads/${{ local: "main", ambiguous: "shadowed" }[branch] ?? branch}`,
						branch,
					);
				}
			}),
		),
	);

	it.effect("upstreamOf follows branch.<name>.merge through the remote's own fetch refspec", () =>
		run(
			Effect.gen(function* () {
				assert.deepStrictEqual(
					yield* upstreamOf("renamed"),
					Option.some(
						BranchUpstream.make({
							remote: "fork",
							remoteRef: "refs/heads/diverged",
							ref: "refs/remotes/mirror/diverged",
							name: "mirror/diverged",
							gone: false,
							ahead: 0,
							behind: 1,
						}),
					),
				);
			}),
		),
	);

	it.effect("upstreamOf is Option.none with no upstream, an unmapped one, no such branch and a full refname", () =>
		run(
			Effect.gen(function* () {
				for (const branch of ["main", "unmapped", "no-such-branch", "refs/heads/in-sync", "in-*"]) {
					assert.deepStrictEqual(yield* upstreamOf(branch), Option.none(), branch);
				}
			}),
		),
	);

	const isAncestor = (a: string, b: string) => Effect.flatMap(Git, (git) => git.isAncestor(repo, a, b));

	it.effect("isAncestor: a stale branch, the reverse, diverged branches and a commit with itself", () =>
		run(
			Effect.gen(function* () {
				assert.isTrue(yield* isAncestor("main", "origin/diverged"));
				assert.isFalse(yield* isAncestor("origin/diverged", "main"));
				assert.isFalse(yield* isAncestor("diverged", "origin/diverged"));
				assert.isTrue(yield* isAncestor("main", "main"));
			}),
		),
	);

	it.effect("isAncestor answers false, not a failure, when git also warns of an ambiguous name", () =>
		run(
			Effect.gen(function* () {
				assert.isFalse(yield* isAncestor("twin", "main"));
				assert.isTrue(yield* isAncestor("main", "twin"));
			}),
		),
	);

	it.effect("isAncestor fails typed for an unknown ref on either side", () =>
		run(
			Effect.gen(function* () {
				for (const [a, b] of [
					["nope", "main"],
					["main", "nope"],
				] as const) {
					const error = yield* Effect.flip(isAncestor(a, b));
					assert.instanceOf(error, UnknownRefError);
					assert.strictEqual(error.ref, `${a}...${b}`);
				}
			}),
		),
	);

	it.effect("both answer the same under untrusted mode", () =>
		run(
			Effect.gen(function* () {
				const both = Effect.all([upstreamOf("diverged"), isAncestor("main", "origin/diverged")]);
				// `pin`: the fixture's remotes are local paths, which the allow-list refuses.
				const pinned = yield* Git.withRunOptions(both, { untrusted: { repositoryConfig: "pin" } });
				assert.deepStrictEqual(pinned, yield* both);
				assert.isTrue(Option.isSome(pinned[0]) && pinned[1]);
			}),
		),
	);
});

describe("Git surface — status untracked-files modes (#1061)", () => {
	let dir: string;

	/**
	 * The changesets pre-mode shape that broke silk-release-action: a committed
	 * changeset deleted from the working tree, and a new wholly-untracked
	 * `.changeset/pre/` directory holding two files and one gitignored file.
	 * Beside it, `vendor/inner` is an untracked nested repository.
	 */
	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "effected-git-surface-status-"));
		await Effect.runPromise(
			run(
				Effect.gen(function* () {
					const raw = (args: ReadonlyArray<string>) => runFixtureGit(dir, args);

					yield* raw(["-c", "init.defaultBranch=main", "init"]);
					yield* raw(["config", "user.email", "git-integration@example.com"]);
					yield* raw(["config", "user.name", "Git Integration"]);

					yield* Effect.promise(() => mkdir(join(dir, ".changeset"), { recursive: true }));
					yield* Effect.promise(() => writeFile(join(dir, ".changeset", "beta-wave.md"), "beta\n"));
					yield* Effect.promise(() => writeFile(join(dir, ".gitignore"), "*.log\n"));
					yield* raw(["add", "-A"]);
					yield* raw(["-c", "commit.gpgsign=false", "commit", "-m", "commit1"]);

					yield* Effect.promise(() => rm(join(dir, ".changeset", "beta-wave.md")));
					yield* Effect.promise(() => mkdir(join(dir, ".changeset", "pre", "nested"), { recursive: true }));
					yield* Effect.promise(() => writeFile(join(dir, ".changeset", "pre", "a.md"), "a\n"));
					yield* Effect.promise(() => writeFile(join(dir, ".changeset", "pre", "nested", "b.md"), "b\n"));
					yield* Effect.promise(() => writeFile(join(dir, ".changeset", "pre", "ignored.log"), "noise\n"));

					const inner = join(dir, "vendor", "inner");
					yield* Effect.promise(() => mkdir(inner, { recursive: true }));
					yield* runFixtureGit(inner, ["-c", "init.defaultBranch=main", "init"]);
					yield* Effect.promise(() => writeFile(join(inner, "inner.txt"), "inner\n"));
				}),
			),
		);
	}, 30_000);

	afterAll(async () => {
		if (dir) await rm(dir, { recursive: true, force: true });
	});

	const untrackedPaths = (entries: ReadonlyArray<{ readonly x: string; readonly y: string; readonly path: string }>) =>
		entries
			.filter((entry) => entry.x === "?" && entry.y === "?")
			.map((entry) => entry.path)
			.sort();

	it.effect("the default lists each untracked file, skips ignored files, and keeps the deletion", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.status(dir);

				assert.deepStrictEqual(untrackedPaths(entries), [
					".changeset/pre/a.md",
					".changeset/pre/nested/b.md",
					"vendor/inner/",
				]);
				const deleted = entries.find((entry) => entry.path === ".changeset/beta-wave.md");
				assert.isDefined(deleted);
				assert.strictEqual(deleted?.y, "D");
				// An explicit "all" is the same listing as the default.
				assert.deepStrictEqual(yield* git.status(dir, { untrackedFiles: "all" }), entries);
			}),
		),
	);

	it.effect("normal collapses each wholly-untracked directory to one `dir/` entry", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.status(dir, { untrackedFiles: "normal" });
				// The negative control: the fixture really does collapse, and a
				// directory holding a nested repository collapses at the OUTER level.
				assert.deepStrictEqual(untrackedPaths(entries), [".changeset/pre/", "vendor/"]);
			}),
		),
	);

	it.effect("no omits every untracked entry", () =>
		run(
			Effect.gen(function* () {
				const git = yield* Git;
				const entries = yield* git.status(dir, { untrackedFiles: "no" });
				assert.deepStrictEqual(untrackedPaths(entries), []);
				assert.isTrue(entries.some((entry) => entry.path === ".changeset/beta-wave.md"));
			}),
		),
	);

	// Writes repository-local config into the shared fixture, so it is scoped:
	// acquireUseRelease unsets the key however the body exits, and no other test
	// in this block sees it whatever order the suite runs in.
	it.effect("the listing ignores the caller's status.showUntrackedFiles config", () =>
		run(
			Effect.acquireUseRelease(
				runFixtureGit(dir, ["config", "status.showUntrackedFiles", "no"]),
				() =>
					Effect.gen(function* () {
						// Control: with no flag, git honours the config and lists no untracked file.
						const bare = yield* runFixtureGit(dir, ["status", "--porcelain", "-z"]);
						assert.notInclude(bare, "??");

						const git = yield* Git;
						assert.deepStrictEqual(untrackedPaths(yield* git.status(dir)), [
							".changeset/pre/a.md",
							".changeset/pre/nested/b.md",
							"vendor/inner/",
						]);
						assert.deepStrictEqual(untrackedPaths(yield* git.status(dir, { untrackedFiles: "normal" })), [
							".changeset/pre/",
							"vendor/",
						]);
					}),
				() => runFixtureGit(dir, ["config", "--unset", "status.showUntrackedFiles"]),
			),
		),
	);

	it.effect("the fixture carries no status.showUntrackedFiles config after the config test", () =>
		run(
			Effect.gen(function* () {
				// Bare git honours its own default ("normal") again: the untracked entries are back.
				const bare = yield* runFixtureGit(dir, ["status", "--porcelain", "-z"]);
				assert.include(bare, "?? .changeset/pre/");
			}),
		),
	);
});

describe("Git surface — locating a repository from inside a git hook (#1123)", () => {
	let base: string;
	let main: string;
	let worktree: string;
	let other: string;
	/** What git exports to a linked worktree's hook: its own gitdir and index. */
	let hookEnv: Record<string, string>;

	beforeAll(async () => {
		base = await mkdtemp(join(tmpdir(), "effected-git-hook-env-"));
		main = join(base, "main");
		worktree = join(base, "worktree");
		other = join(base, "other");
		await mkdir(main);
		await mkdir(other);
		await Effect.runPromise(
			run(
				Effect.gen(function* () {
					yield* runFixtureGit(main, ["-c", "init.defaultBranch=main", "init"]);
					yield* runFixtureGit(main, [
						"-c",
						"user.email=git-integration@example.com",
						"-c",
						"user.name=Git Integration",
						"-c",
						"commit.gpgsign=false",
						"commit",
						"--allow-empty",
						"-m",
						"init",
					]);
					yield* runFixtureGit(main, ["worktree", "add", "-b", "side", worktree]);
					yield* runFixtureGit(other, ["-c", "init.defaultBranch=main", "init"]);
				}),
			),
		);
		await mkdir(join(worktree, "sub"));
		const gitDir = join(await realpath(main), ".git", "worktrees", "worktree");
		hookEnv = { GIT_DIR: gitDir, GIT_INDEX_FILE: join(gitDir, "index"), GIT_PREFIX: "" };
	});

	afterAll(async () => {
		await rm(base, { recursive: true, force: true });
	});

	// The inherited parent environment is the point of these tests — a hook's
	// git children inherit `hookEnv` rather than being handed it — so it is
	// stubbed on this process, and unstubbed after each test.
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	/** Runs `body` with `hookEnv` stubbed on this process, the way a hook's git children inherit it. */
	const inHook = <A, E>(body: Effect.Effect<A, E, Git | ChildProcessSpawner.ChildProcessSpawner>) =>
		Effect.suspend(() => {
			for (const [key, value] of Object.entries(hookEnv)) vi.stubEnv(key, value);
			return run(body);
		});

	// The control: without the option the inherited GIT_DIR reaches git, which
	// answers the cwd itself. If this ever stops reproducing, the environment
	// never reached the child and the test below proves nothing.
	it.effect("without the option, an inherited GIT_DIR reports the cwd as the toplevel", () =>
		inHook(
			Effect.gen(function* () {
				const git = yield* Git;
				const sub = yield* Effect.promise(() => realpath(join(worktree, "sub")));
				assert.strictEqual(yield* git.repoRoot(sub), sub);
				const fromOther = Option.getOrThrow(yield* git.treeIdentity(other));
				assert.strictEqual(fromOther.toplevel, yield* Effect.promise(() => realpath(other)));
				assert.strictEqual(fromOther.commonDir, yield* Effect.promise(() => realpath(join(main, ".git"))));
			}),
		),
	);

	it.effect("ignoreRepositoryEnv makes repoRoot, treeIdentity and commonDir answer for the cwd", () =>
		inHook(
			Effect.gen(function* () {
				const git = yield* Git;
				const options = { ignoreRepositoryEnv: true };
				const toplevel = yield* Effect.promise(() => realpath(worktree));
				const commonDir = yield* Effect.promise(() => realpath(join(main, ".git")));
				const sub = join(worktree, "sub");
				assert.strictEqual(yield* git.repoRoot(sub, options), toplevel);
				assert.deepStrictEqual(
					yield* git.treeIdentity(sub, options),
					Option.some(TreeIdentity.make({ toplevel, commonDir })),
				);
				const otherTop = yield* Effect.promise(() => realpath(other));
				assert.deepStrictEqual(
					yield* git.treeIdentity(other, options),
					Option.some(TreeIdentity.make({ toplevel: otherTop, commonDir: join(otherTop, ".git") })),
				);
				assert.strictEqual(yield* git.commonDir(other, options), join(otherTop, ".git"));
			}),
		),
	);

	it.effect("stamp honours ignoreRepositoryEnv, stamping the repository the cwd is in rather than the hook's", () =>
		inHook(
			Effect.gen(function* () {
				const git = yield* Git;
				// The control: the inherited GIT_DIR names the linked worktree, whose HEAD is the born `side` branch.
				const inherited = yield* git.stamp(other);
				assert.strictEqual(inherited.ref, "refs/heads/side");
				assert.isString(inherited.head);
				// With the option, `other` answers for itself: an unborn `main`, so no commit, through both processes.
				const located = yield* git.stamp(other, { ignoreRepositoryEnv: true });
				assert.strictEqual(located.ref, "refs/heads/main");
				assert.isUndefined(located.head);
				assert.isUndefined(located.index);
			}),
		),
	);

	it.effect("the removed variables are exactly the installed git's --local-env-vars", () =>
		run(
			Effect.gen(function* () {
				const listed = yield* runFixtureGit(base, ["rev-parse", "--local-env-vars"]);
				const vars = listed.split("\n").filter((line) => line.length > 0);
				assert.deepStrictEqual([...REPOSITORY_ENV_VARS].sort(), [...vars].sort());
			}),
		),
	);
});
