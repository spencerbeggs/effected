// @module-tag int
// Git.stamp against a REAL git (#1696): the stamp moves on a commit, on staging and on a branch switch at the same
// commit, stays equal when nothing moved, reads a linked worktree's own index and HEAD, and answers an unborn branch
// and a detached HEAD. Each "moved" case has its "unchanged" control on the same repository, so a stamp that never
// changes, or one that always does, fails here.

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Equal, Layer } from "effect";
import type { GitStamp } from "../../src/Git.js";
import { Git, NotARepositoryError } from "../../src/Git.js";

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
	GIT_AUTHOR_NAME: "Stamp",
	GIT_AUTHOR_EMAIL: "stamp@example.com",
	GIT_COMMITTER_NAME: "Stamp",
	GIT_COMMITTER_EMAIL: "stamp@example.com",
} as const;

const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

let root: string;
let counter = 0;

const raw = (cwd: string, args: ReadonlyArray<string>): string =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	}).trim();

const fresh = (label: string): string => {
	const repo = join(root, `${label}-${++counter}`);
	mkdirSync(repo);
	raw(repo, ["init", "-q"]);
	return repo;
};

const commit = (repo: string, file: string, text: string) => {
	writeFileSync(join(repo, file), text);
	raw(repo, ["add", "--", file]);
	raw(repo, ["commit", "-qm", file]);
};

const stamp = (cwd: string) => Effect.flatMap(Git, (git) => git.stamp(cwd));

/** Whether two stamps are the same, by both comparisons a cache would use; the two must agree. */
const same = (a: GitStamp, b: GitStamp): boolean => {
	const equal = Equal.equals(a, b);
	assert.strictEqual(a.key === b.key, equal, "key equality agrees with Equal.equals");
	return equal;
};

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "effected-git-stamp-")));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true });
});

describe("Git.stamp", () => {
	it.effect("names HEAD's commit and branch, and the index; unchanged when nothing moved", () =>
		Effect.gen(function* () {
			const repo = fresh("plain");
			commit(repo, "a", "a\n");
			const first = yield* stamp(repo);
			assert.strictEqual(first.head, raw(repo, ["rev-parse", "HEAD"]));
			assert.strictEqual(first.ref, "refs/heads/main");
			assert.isDefined(first.index);
			const again = yield* stamp(repo);
			assert.isTrue(same(first, again), "two reads of an unchanged checkout");
			// An unstaged edit is outside what the stamp reads.
			writeFileSync(join(repo, "a"), "edited\n");
			assert.isTrue(same(first, yield* stamp(repo)), "an unstaged edit does not move it");
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("staging moves it, and so does a commit", () =>
		Effect.gen(function* () {
			const repo = fresh("moves");
			commit(repo, "a", "a\n");
			const before = yield* stamp(repo);
			writeFileSync(join(repo, "b"), "b\n");
			raw(repo, ["add", "--", "b"]);
			const staged = yield* stamp(repo);
			assert.isFalse(same(before, staged), "staging a new file moves the index");
			assert.strictEqual(staged.head, before.head, "staging leaves HEAD where it was");
			raw(repo, ["commit", "-qm", "b"]);
			const committed = yield* stamp(repo);
			assert.isFalse(same(staged, committed), "a commit moves HEAD");
			assert.notStrictEqual(committed.head, staged.head);
			// A commit that writes no index entry still moves HEAD.
			raw(repo, ["commit", "-q", "--allow-empty", "-m", "empty"]);
			const empty = yield* stamp(repo);
			assert.notStrictEqual(empty.head, committed.head);
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("a switch between two branches at one commit moves the ref, and a detached HEAD has none", () =>
		Effect.gen(function* () {
			const repo = fresh("switch");
			commit(repo, "a", "a\n");
			raw(repo, ["branch", "other"]);
			const onMain = yield* stamp(repo);
			raw(repo, ["switch", "-q", "other"]);
			const onOther = yield* stamp(repo);
			assert.strictEqual(onOther.head, onMain.head);
			assert.strictEqual(onOther.ref, "refs/heads/other");
			assert.isFalse(same(onMain, onOther));
			raw(repo, ["switch", "-q", "--detach"]);
			const detached = yield* stamp(repo);
			assert.strictEqual(detached.head, onMain.head);
			assert.isUndefined(detached.ref);
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("an unborn branch has a ref and no head, and no index until something is staged", () =>
		Effect.gen(function* () {
			const repo = fresh("unborn");
			const empty = yield* stamp(repo);
			assert.isUndefined(empty.head);
			assert.strictEqual(empty.ref, "refs/heads/main");
			assert.isUndefined(empty.index);
			writeFileSync(join(repo, "a"), "a\n");
			raw(repo, ["add", "--", "a"]);
			const staged = yield* stamp(repo);
			assert.isUndefined(staged.head);
			assert.isDefined(staged.index);
			assert.isFalse(same(empty, staged));
			raw(repo, ["checkout", "-q", "--orphan", "fresh"]);
			assert.strictEqual((yield* stamp(repo)).ref, "refs/heads/fresh");
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("a linked worktree reads its own HEAD and index, apart from the main worktree's", () =>
		Effect.gen(function* () {
			const repo = fresh("main");
			commit(repo, "a", "a\n");
			const linked = join(root, `linked-${counter}`);
			raw(repo, ["worktree", "add", "-q", "-b", "side", linked]);
			const mainBefore = yield* stamp(repo);
			const linkedBefore = yield* stamp(linked);
			assert.strictEqual(linkedBefore.ref, "refs/heads/side");
			assert.strictEqual(mainBefore.ref, "refs/heads/main");
			// Staging in the linked worktree moves its stamp and leaves the main worktree's alone.
			writeFileSync(join(linked, "b"), "b\n");
			raw(linked, ["add", "--", "b"]);
			assert.isFalse(same(linkedBefore, yield* stamp(linked)), "the linked index moved");
			assert.isTrue(same(mainBefore, yield* stamp(repo)), "the main index did not");
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("outside a repository fails NotARepositoryError", () =>
		Effect.gen(function* () {
			const outside = join(root, `outside-${++counter}`);
			mkdirSync(outside);
			assert.instanceOf(yield* Effect.flip(stamp(outside)), NotARepositoryError);
		}).pipe(Effect.provide(TestLayer)),
	);
});
