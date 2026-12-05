// @module-tag int
// Git.operationInProgress against a REAL git: a linked worktree and a
// repository that is itself a submodule (both keep their state files away from
// `<top>/.git`), the sequencer state a resolved multi-commit cherry-pick or
// revert leaves with no CHERRY_PICK_HEAD or REVERT_HEAD, and agreement with
// workTreeState's `operation` in every case. git status's own prose is the
// positive control for the sequencer rows. Under the reftable ref format
// CHERRY_PICK_HEAD and REVERT_HEAD are ref-table entries, not files, so those
// rows run only where the installed git can init a reftable repository and
// list root refs (git 2.46). Unit coverage:
// ../GitCheckoutState.test.ts.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import type { GitShape, WorkTreeOperation } from "../../src/Git.js";
import { Git } from "../../src/Git.js";
import { GitFixture } from "../../src/testing/GitFixture.js";

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
	GIT_AUTHOR_NAME: "Operation",
	GIT_AUTHOR_EMAIL: "operation@example.com",
	GIT_COMMITTER_NAME: "Operation",
	GIT_COMMITTER_EMAIL: "operation@example.com",
} as const;

const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

const withGit = <A, E, R>(f: (git: GitShape) => Effect.Effect<A, E, R>) =>
	Effect.flatMap(Git, f).pipe(Effect.provide(TestLayer));

let root: string;
let counter = 0;

/** Whether the installed git can init a reftable repository and list its root refs; the reftable rows skip if not. */
const reftableSupported = ((): boolean => {
	const probe = mkdtempSync(join(tmpdir(), "effected-git-reftable-probe-"));
	try {
		const env = { PATH: process.env.PATH ?? "", HOME: probe, ...SUITE_ENV };
		const repo = join(probe, "r");
		const init = spawnSync("git", ["init", "-q", "--ref-format=reftable", repo], { env, encoding: "utf8" });
		if (init.status !== 0) return false;
		const list = spawnSync("git", ["for-each-ref", "--include-root-refs", "HEAD"], {
			cwd: repo,
			env,
			encoding: "utf8",
		});
		return list.status === 0;
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
})();

/** Runs git; a failing command (a conflicted pick) is allowed when `allowFailure`. */
const raw = (cwd: string, args: ReadonlyArray<string>, allowFailure = false): string => {
	try {
		return execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
			cwd,
			env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
			encoding: "utf8",
			stdio: ["pipe", "pipe", "pipe"],
		}).trim();
	} catch (error) {
		if (allowFailure) return "";
		throw error;
	}
};

const commit = (repo: string, file: string, text: string) => {
	writeFileSync(join(repo, file), text);
	raw(repo, ["add", "--", file]);
	raw(repo, ["commit", "-qm", `${file}: ${text.trim()}`]);
};

/** A repository with `main` and a `side` branch whose first commit conflicts with main's tip on `f`. */
const forked = (label: string, refFormat: "files" | "reftable" = "files") => {
	const repo = join(root, `${label}-${++counter}`);
	mkdirSync(repo);
	raw(repo, ["init", "-q", `--ref-format=${refFormat}`]);
	commit(repo, "f", "base\n");
	raw(repo, ["checkout", "-q", "-b", "side"]);
	commit(repo, "f", "side\n");
	commit(repo, "g", "g\n");
	commit(repo, "h", "h\n");
	raw(repo, ["checkout", "-q", "main"]);
	commit(repo, "f", "main\n");
	return repo;
};

/** Both answers for `cwd`: the new member's, and workTreeState's field. */
const both = (cwd: string) =>
	withGit((git) =>
		Effect.all([git.operationInProgress(cwd), Effect.map(git.workTreeState(cwd), (state) => state.operation)]),
	);

const assertBoth = (
	answers: readonly [Option.Option<WorkTreeOperation>, WorkTreeOperation | undefined],
	expected: WorkTreeOperation | undefined,
	label: string,
) => {
	assert.deepStrictEqual(answers[0], Option.fromUndefinedOr(expected), label);
	assert.strictEqual(answers[1], expected, label);
};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-operation-"));
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("operationInProgress (real git)", () => {
	it.effect("none on a clean checkout, and a merge stopped on a conflict", () =>
		Effect.gen(function* () {
			const repo = forked("merge");
			assertBoth(yield* both(repo), undefined, "clean");
			raw(repo, ["merge", "side"], true);
			assert.isTrue(existsSync(join(repo, ".git", "MERGE_HEAD")));
			assertBoth(yield* both(repo), "merge", "merging");
		}),
	);

	it.effect(
		"a resolved step of a multi-commit cherry-pick leaves only the sequencer, and still reads cherry-pick",
		() =>
			Effect.gen(function* () {
				const repo = forked("pick");
				raw(repo, ["cherry-pick", "side~2", "side~1", "side"], true);
				assertBoth(yield* both(repo), "cherry-pick", "stopped");
				writeFileSync(join(repo, "f"), "resolved\n");
				raw(repo, ["add", "f"]);
				raw(repo, ["commit", "-q", "--no-edit"]);
				// The state the issue asked about: no CHERRY_PICK_HEAD, the sequencer left behind.
				assert.isFalse(existsSync(join(repo, ".git", "CHERRY_PICK_HEAD")));
				assert.isTrue(existsSync(join(repo, ".git", "sequencer", "todo")));
				// Positive control: git itself still calls it in progress.
				assert.include(raw(repo, ["status"]), "Cherry-pick currently in progress");
				assertBoth(yield* both(repo), "cherry-pick", "sequencer only");
				raw(repo, ["cherry-pick", "--quit"]);
				assertBoth(yield* both(repo), undefined, "quit");
			}),
	);

	it.effect("a resolved step of a multi-commit revert leaves only the sequencer, and still reads revert", () =>
		Effect.gen(function* () {
			const repo = join(root, `revert-${++counter}`);
			mkdirSync(repo);
			raw(repo, ["init", "-q"]);
			commit(repo, "f", "base\n");
			commit(repo, "f", "one\n");
			commit(repo, "g", "g\n");
			commit(repo, "f", "two\n");
			raw(repo, ["revert", "--no-edit", "HEAD~2", "HEAD~1"], true);
			assertBoth(yield* both(repo), "revert", "stopped");
			writeFileSync(join(repo, "f"), "resolved\n");
			raw(repo, ["add", "f"]);
			raw(repo, ["commit", "-q", "--no-edit"]);
			assert.isFalse(existsSync(join(repo, ".git", "REVERT_HEAD")));
			assert.isTrue(existsSync(join(repo, ".git", "sequencer", "todo")));
			assert.include(raw(repo, ["status"]), "Revert currently in progress");
			assertBoth(yield* both(repo), "revert", "sequencer only");
		}),
	);

	it.effect("a linked worktree reads its own state, not the main worktree's, and the other way round", () =>
		Effect.gen(function* () {
			const repo = forked("worktree");
			const linked = join(root, `linked-${++counter}`);
			raw(repo, ["worktree", "add", "-q", "--detach", linked, "main"]);
			raw(linked, ["cherry-pick", "side~2"], true);
			// The pick's state lives under .git/worktrees/<name>, never in the main .git.
			assert.isFalse(existsSync(join(repo, ".git", "CHERRY_PICK_HEAD")));
			assertBoth(yield* both(linked), "cherry-pick", "linked");
			assertBoth(yield* both(repo), undefined, "main beside a picking worktree");
			raw(repo, ["merge", "side"], true);
			assertBoth(yield* both(repo), "merge", "main merging");
			assertBoth(yield* both(linked), "cherry-pick", "linked unaffected by main");
		}),
	);

	it.effect("a repository that is itself a submodule reads its state under the superproject's .git/modules", () =>
		Effect.gen(function* () {
			const lib = forked("lib");
			const sup = join(root, `super-${++counter}`);
			mkdirSync(sup);
			raw(sup, ["init", "-q"]);
			raw(sup, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"]);
			raw(sup, ["commit", "-qm", "sub"]);
			const sub = join(sup, "sub");
			raw(sub, ["checkout", "-q", "main"]);
			raw(sub, ["merge", "origin/side"], true);
			assert.isTrue(existsSync(join(sup, ".git", "modules", "sub", "MERGE_HEAD")));
			assertBoth(yield* both(sub), "merge", "submodule");
			// Control: the superproject itself is in no operation.
			assert.isTrue(Option.isNone(yield* withGit((git) => git.operationInProgress(sup))));
		}),
	);
});

describe.each(["files", "reftable"] as const)("pseudorefs under the %s ref format (real git)", (refFormat) => {
	const skip = refFormat === "reftable" && !reftableSupported;

	/** The member's answer, and how many processes it started itself. */
	const recorded = (cwd: string) =>
		withGit((git) => GitFixture.recordSpawns(git.operationInProgress(cwd))).pipe(
			Effect.map(([operation, spawns]) => ({ operation, own: spawns.filter((spawn) => !spawn.child).length })),
		);

	it.effect.skipIf(skip)(
		"a cherry-pick and a revert stopped on a conflict read as such, in two processes at most",
		() =>
			Effect.gen(function* () {
				const repo = forked("pseudo", refFormat);
				raw(repo, ["cherry-pick", "side~2"], true);
				// The format's own storage: a file under files, none under reftable, where a stat alone reads nothing.
				assert.strictEqual(existsSync(join(repo, ".git", "CHERRY_PICK_HEAD")), refFormat === "files");
				assert.include(raw(repo, ["status"]), "You are currently cherry-picking");
				assertBoth(yield* both(repo), "cherry-pick", `${refFormat} cherry-pick`);
				const picking = yield* recorded(repo);
				assert.deepStrictEqual(picking.operation, Option.some("cherry-pick"));
				assert.strictEqual(picking.own, refFormat === "files" ? 1 : 2);
				raw(repo, ["cherry-pick", "--abort"]);

				raw(repo, ["checkout", "-q", "side"]);
				commit(repo, "f", "later\n");
				// HEAD~3 is side's change to `f`, which "later" rewrote: reverting it conflicts.
				raw(repo, ["revert", "--no-edit", "HEAD~3"], true);
				assert.strictEqual(existsSync(join(repo, ".git", "REVERT_HEAD")), refFormat === "files");
				assert.include(raw(repo, ["status"]), "You are currently reverting");
				assertBoth(yield* both(repo), "revert", `${refFormat} revert`);
				raw(repo, ["revert", "--abort"]);

				// Control: nothing in progress reads none, still in one process under files.
				const idle = yield* recorded(repo);
				assert.deepStrictEqual(idle.operation, Option.none());
				assert.strictEqual(idle.own, refFormat === "files" ? 1 : 2);
			}),
	);

	it.effect.skipIf(skip)("a linked worktree's pseudoref is its own, and a merge stays a file", () =>
		Effect.gen(function* () {
			const repo = forked("pseudo-worktree", refFormat);
			const linked = join(root, `pseudo-linked-${++counter}`);
			raw(repo, ["worktree", "add", "-q", "--detach", linked, "main"]);
			raw(linked, ["cherry-pick", "side~2"], true);
			assertBoth(yield* both(linked), "cherry-pick", "linked");
			assertBoth(yield* both(repo), undefined, "main beside a picking worktree");
			raw(repo, ["merge", "side"], true);
			assert.isTrue(existsSync(join(repo, ".git", "MERGE_HEAD")));
			assertBoth(yield* both(repo), "merge", "main merging");
		}),
	);
});
