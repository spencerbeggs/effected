// @module-tag int
// workTreeState, submoduleState and mergeFastForward against a REAL git, a
// real filesystem and local repositories, through NodeServices.layer. Pins the
// porcelain v2 `--branch` header grammar (`# branch.oid`, `# branch.head`,
// `# branch.upstream`, `# branch.ab`, `(initial)`, `(detached)`, the gone
// upstream) against the installed git, the submodule status prefixes, and the
// shallow re-fetch that cannot fast-forward. Unit coverage:
// ../GitCheckoutState.test.ts.
//
// A bare `origin.git` with two commits on `main` is built once in beforeAll and
// is read-only to every test; each test clones or builds what it writes into a
// fresh directory under the suite's mkdtemp root, removed in afterAll.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import type { GitShape } from "../../src/Git.js";
import { DirtyWorktreeError, FastForwardRefusedError, Git, WorkTreeUpstream } from "../../src/Git.js";

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
	GIT_AUTHOR_NAME: "Checkout State",
	GIT_AUTHOR_EMAIL: "state@example.com",
	GIT_COMMITTER_NAME: "Checkout State",
	GIT_COMMITTER_EMAIL: "state@example.com",
} as const;

const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

const withGit = <A, E, R>(f: (git: GitShape) => Effect.Effect<A, E, R>) =>
	Effect.flatMap(Git, f).pipe(Effect.provide(TestLayer));

let root: string;
let originUrl: string;
let counter = 0;

const raw = (cwd: string, args: ReadonlyArray<string>) =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
	}).trim();

const fresh = (label: string) => {
	const dir = join(root, `${label}-${++counter}`);
	mkdirSync(dir, { recursive: true });
	return dir;
};

/** Commits `file` with `text` in `repo`. */
const commit = (repo: string, file: string, text: string) => {
	writeFileSync(join(repo, file), text);
	raw(repo, ["add", "--", file]);
	raw(repo, ["commit", "-qm", `${file}: ${text.trim()}`]);
};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-state-"));
	const source = join(root, "source");
	mkdirSync(source);
	raw(source, ["init", "-q"]);
	commit(source, "a", "one\n");
	commit(source, "a", "two\n");
	const bare = join(root, "origin.git");
	raw(root, ["clone", "-q", "--bare", "--", source, bare]);
	originUrl = `file://${bare}`;
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("workTreeState (real git)", () => {
	it.effect("an unborn branch: (initial) is no head, the branch is still named", () =>
		Effect.gen(function* () {
			const repo = fresh("unborn");
			raw(repo, ["init", "-q"]);
			const state = yield* withGit((git) => git.workTreeState(repo));
			assert.strictEqual(state.branch, "main");
			assert.isFalse("head" in state);
			assert.isFalse("upstream" in state);
			writeFileSync(join(repo, "new"), "n\n");
			raw(repo, ["add", "new"]);
			const staged = yield* withGit((git) => git.workTreeState(repo));
			assert.isTrue(staged.staged);
		}),
	);

	it.effect("a clone tracks origin/main in sync; ahead, dirty and untracked read from one run", () =>
		Effect.gen(function* () {
			const dir = fresh("clone");
			raw(dir, ["clone", "-q", originUrl, "c"]);
			const repo = join(dir, "c");
			const synced = yield* withGit((git) => git.workTreeState(repo));
			assert.strictEqual(synced.branch, "main");
			assert.strictEqual(synced.head, raw(repo, ["rev-parse", "HEAD"]));
			assert.deepStrictEqual(
				synced.upstream,
				WorkTreeUpstream.make({ name: "origin/main", gone: false, ahead: 0, behind: 0 }),
			);
			assert.isFalse(synced.staged || synced.unstaged || synced.untracked || synced.conflicted);

			commit(repo, "b", "b\n");
			writeFileSync(join(repo, "a"), "dirty\n");
			mkdirSync(join(repo, "loose"));
			writeFileSync(join(repo, "loose", "x"), "x\n");
			const busy = yield* withGit((git) => git.workTreeState(repo));
			assert.strictEqual(busy.upstream?.ahead, 1);
			assert.strictEqual(busy.upstream?.behind, 0);
			assert.isTrue(busy.unstaged);
			assert.isFalse(busy.staged);
			assert.isTrue(busy.untracked);

			raw(repo, ["reset", "-q", "--hard", "HEAD~2"]);
			const behind = yield* withGit((git) => git.workTreeState(repo));
			assert.strictEqual(behind.upstream?.behind, 1);
		}),
	);

	it.effect("a deleted upstream is gone, and a detached HEAD has no branch and no upstream", () =>
		Effect.gen(function* () {
			const dir = fresh("gone");
			const bare = join(dir, "o.git");
			raw(dir, ["clone", "-q", "--bare", originUrl.slice("file://".length), bare]);
			raw(dir, ["clone", "-q", `file://${bare}`, "c"]);
			const repo = join(dir, "c");
			raw(repo, ["checkout", "-q", "-b", "topic", "--track", "origin/main"]);
			raw(repo, ["update-ref", "-d", "refs/remotes/origin/main"]);
			const gone = yield* withGit((git) => git.workTreeState(repo));
			assert.strictEqual(gone.branch, "topic");
			assert.deepStrictEqual(
				gone.upstream,
				WorkTreeUpstream.make({ name: "origin/main", gone: true, ahead: 0, behind: 0 }),
			);
			// The same answer `upstream` gives.
			const upstream = yield* withGit((git) => git.upstream(repo));
			assert.isTrue(Option.getOrThrow(upstream).gone);

			raw(repo, ["checkout", "-q", "--detach"]);
			const detached = yield* withGit((git) => git.workTreeState(repo));
			assert.isFalse("branch" in detached);
			assert.isFalse("upstream" in detached);
			assert.strictEqual(detached.head, raw(repo, ["rev-parse", "HEAD"]));
		}),
	);

	it.effect("an unmerged path is conflicted", () =>
		Effect.gen(function* () {
			const dir = fresh("conflict");
			raw(dir, ["clone", "-q", originUrl, "c"]);
			const repo = join(dir, "c");
			raw(repo, ["checkout", "-q", "-b", "other", "HEAD~1"]);
			commit(repo, "a", "other\n");
			const merged = (() => {
				try {
					raw(repo, ["merge", "-q", "main"]);
					return true;
				} catch {
					return false;
				}
			})();
			assert.isFalse(merged);
			const state = yield* withGit((git) => git.workTreeState(repo));
			assert.isTrue(state.conflicted);
		}),
	);
});

describe("submoduleState (real git)", () => {
	it.effect("registered, at the pin, moved, uninitialised; and Option.none for an unregistered path", () =>
		Effect.gen(function* () {
			const dir = fresh("submodule");
			const superproject = join(dir, "super");
			mkdirSync(superproject);
			raw(superproject, ["init", "-q"]);
			commit(superproject, "top", "top\n");
			raw(superproject, ["submodule", "add", "-q", "-b", "main", "--name", "lib", originUrl, "vendor/lib"]);
			raw(superproject, ["commit", "-qm", "lib"]);
			const pinned = raw(superproject, ["rev-parse", "HEAD:vendor/lib"]);

			const atPin = Option.getOrThrow(
				yield* withGit((git) => git.submoduleState(join(superproject, "vendor"), "vendor/lib")),
			);
			assert.strictEqual(atPin.entry.name, "lib");
			assert.strictEqual(atPin.entry.url, originUrl);
			assert.strictEqual(atPin.entry.branch, "main");
			assert.isTrue(atPin.initialized);
			assert.strictEqual(atPin.recorded, pinned);
			assert.strictEqual(atPin.checkout, pinned);
			assert.isFalse(atPin.differs);

			raw(join(superproject, "vendor", "lib"), ["checkout", "-q", "HEAD~1"]);
			const moved = Option.getOrThrow(yield* withGit((git) => git.submoduleState(superproject, "vendor/lib/")));
			assert.isTrue(moved.differs);
			assert.strictEqual(moved.recorded, pinned);
			assert.strictEqual(moved.checkout, raw(join(superproject, "vendor", "lib"), ["rev-parse", "HEAD"]));

			// A fresh clone of the superproject has the submodule registered and recorded, but not initialised.
			raw(dir, ["clone", "-q", `file://${superproject}`, "fresh"]);
			const uninit = Option.getOrThrow(yield* withGit((git) => git.submoduleState(join(dir, "fresh"), "vendor/lib")));
			assert.isFalse(uninit.initialized);
			assert.strictEqual(uninit.recorded, pinned);
			assert.isFalse("checkout" in uninit);

			const none = yield* withGit((git) => git.submoduleState(superproject, "top"));
			assert.isTrue(Option.isNone(none));
		}),
	);
});

describe("mergeFastForward (real git)", () => {
	it.effect("fast-forwards to a fetched ref, and is a no-op when already there", () =>
		Effect.gen(function* () {
			const dir = fresh("ff");
			raw(dir, ["clone", "-q", originUrl, "c"]);
			const repo = join(dir, "c");
			raw(repo, ["reset", "-q", "--hard", "HEAD~1"]);
			yield* withGit((git) => git.mergeFastForward(repo, "origin/main"));
			assert.strictEqual(raw(repo, ["rev-parse", "HEAD"]), raw(repo, ["rev-parse", "origin/main"]));
			yield* withGit((git) => git.mergeFastForward(repo, "origin/main"));
		}),
	);

	it.effect("diverged histories are refused as diverged, and nothing moves", () =>
		Effect.gen(function* () {
			const dir = fresh("diverged");
			raw(dir, ["clone", "-q", originUrl, "c"]);
			const repo = join(dir, "c");
			raw(repo, ["reset", "-q", "--hard", "HEAD~1"]);
			commit(repo, "local", "local\n");
			const before = raw(repo, ["rev-parse", "HEAD"]);
			const error = yield* Effect.flip(withGit((git) => git.mergeFastForward(repo, "origin/main")));
			assert.instanceOf(error, FastForwardRefusedError);
			assert.strictEqual(error.histories, "diverged");
			assert.strictEqual(raw(repo, ["rev-parse", "HEAD"]), before);
		}),
	);

	it.effect("local changes in the way are a DirtyWorktreeError", () =>
		Effect.gen(function* () {
			const dir = fresh("dirty");
			raw(dir, ["clone", "-q", originUrl, "c"]);
			const repo = join(dir, "c");
			raw(repo, ["reset", "-q", "--hard", "HEAD~1"]);
			writeFileSync(join(repo, "a"), "mine\n");
			const error = yield* Effect.flip(withGit((git) => git.mergeFastForward(repo, "origin/main")));
			assert.instanceOf(error, DirtyWorktreeError);
		}),
	);

	it.effect("a shallow clone fetched again with a depth cannot fast-forward: unrelated histories", () =>
		Effect.gen(function* () {
			const dir = fresh("shallow");
			const source = join(dir, "source");
			raw(dir, ["clone", "-q", originUrl.slice("file://".length), source]);
			raw(dir, ["clone", "-q", "--depth", "1", `file://${source}`, "c"]);
			const repo = join(dir, "c");
			commit(source, "a", "three\n");
			raw(repo, ["fetch", "-q", "--depth", "1", "origin", "main"]);
			const error = yield* Effect.flip(withGit((git) => git.mergeFastForward(repo, "origin/main")));
			assert.instanceOf(error, FastForwardRefusedError);
			assert.strictEqual(error.histories, "unrelated");
			// Control: the same fetch without a depth fast-forwards.
			raw(dir, ["clone", "-q", "--depth", "1", `file://${source}`, "d"]);
			commit(source, "a", "four\n");
			raw(join(dir, "d"), ["fetch", "-q", "origin", "main"]);
			yield* withGit((git) => git.mergeFastForward(join(dir, "d"), "origin/main"));
		}),
	);
});
