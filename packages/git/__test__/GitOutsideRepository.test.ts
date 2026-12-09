// How Git.layer classifies git's answers in a directory outside any repository, over a scripted spawner fed the
// stderr real git prints there (git 2.56, LC_ALL=C; the head of each capture, usage text cut after its first
// lines). The parity suite (`integration/GitNotARepository.int.test.ts`) holds the same answers to a real git; this
// suite pins each phrase on its own, and the failures that must not read as "outside a repository".

import { assert, describe, it } from "@effect/vitest";
import { ConfigProvider, Effect, Result } from "effect";
import type { GitShape } from "../src/Git.js";
import { Git, GitCommandError, NotARepositoryError } from "../src/Git.js";
import type { ScriptResult } from "./fixtures.js";
import { GitOverMemory, scripted } from "./fixtures.js";

const cwd = "/work/plain";

const USAGE = "usage: git diff --no-index [<options>] <path> <path> [<pathspec>...]\n\nDiff output format options\n";
/** `git diff` (any form but `--cached`) outside a repository: exit 129. */
const DIFF_OUTSIDE: ScriptResult = {
	exit: 129,
	stderr: `warning: Not a git repository. Use --no-index to compare two paths outside a working tree\n${USAGE}`,
};
/** `git diff --cached` outside a repository: exit 129, and the text names no repository. */
const CACHED_OUTSIDE: ScriptResult = { exit: 129, stderr: `error: unknown option \`cached'\n${USAGE}` };
/** A `git config` write, unset or section edit with no `-f` outside a repository: exit 128. */
const CONFIG_WRITE_OUTSIDE: ScriptResult = { exit: 128, stderr: "fatal: not in a git directory\n" };
/** A `git config` read or list at a repository scope outside a repository: exit 128. */
const scopeOutside = (scope: "local" | "worktree"): ScriptResult => ({
	exit: 128,
	stderr: `fatal: --${scope} can only be used inside a git repository\n`,
});
/** Any repository-bound command outside a repository: exit 128. */
const NOT_A_REPOSITORY: ScriptResult = {
	exit: 128,
	stderr: "fatal: not a git repository (or any of the parent directories): .git\n",
};

/** Runs `call` against `Git.layer` over `byArgs`, recording each spawned argv; a network member's ssh probes read unset. */
const run = <A, E>(
	call: (git: GitShape) => Effect.Effect<A, E>,
	byArgs: (args: ReadonlyArray<string>) => ScriptResult,
) =>
	Effect.gen(function* () {
		const spawned: Array<ReadonlyArray<string>> = [];
		const result = yield* Effect.result(
			Effect.gen(function* () {
				return yield* call(yield* Git);
			}).pipe(
				Effect.provide(GitOverMemory),
				Effect.provide(
					scripted((args) => {
						if (args[0] === "config" && args[1] === "--get") return { exit: 1 };
						spawned.push(args);
						return byArgs(args);
					}),
				),
				Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
			),
		);
		const error: E | undefined = Result.isFailure(result) ? result.failure : undefined;
		return { error, spawned };
	});

/** The error `call` fails with over `byArgs`, or a failed assertion when it succeeds. */
const failureOf = <A, E>(
	call: (git: GitShape) => Effect.Effect<A, E>,
	byArgs: (args: ReadonlyArray<string>) => ScriptResult,
): Effect.Effect<E> =>
	Effect.map(run(call, byArgs), ({ error }): E => (error === undefined ? assert.fail("expected a failure") : error));

describe("Git.layer outside a repository", () => {
	it.effect("git diff's --no-index warning reads as NotARepositoryError for each diff read", () =>
		Effect.gen(function* () {
			const calls: ReadonlyArray<(git: GitShape) => Effect.Effect<unknown, unknown>> = [
				(git) => git.changedFiles(cwd, { base: "main", head: "HEAD" }),
				(git) => git.nameStatus(cwd, { base: "main" }),
				(git) => git.unstagedChanges(cwd),
				(git) => git.workingChanges(cwd),
			];
			for (const call of calls) {
				const error: unknown = yield* failureOf(call, () => DIFF_OUTSIDE);
				assert.instanceOf(error, NotARepositoryError);
				assert.strictEqual((error as NotARepositoryError).cwd, cwd);
			}
		}),
	);

	it.effect("a config write's `not in a git directory` reads as NotARepositoryError", () =>
		Effect.gen(function* () {
			const calls: ReadonlyArray<(git: GitShape) => Effect.Effect<unknown, unknown>> = [
				(git) => git.configSet(cwd, "a.b", "c"),
				(git) => git.configAdd(cwd, "a.b", "c"),
				(git) => git.configUnset(cwd, "a.b"),
				(git) => git.configRemoveSection(cwd, "a"),
				(git) => git.configRenameSection(cwd, "a", "b"),
			];
			for (const call of calls)
				assert.instanceOf(yield* failureOf(call, () => CONFIG_WRITE_OUTSIDE), NotARepositoryError);
		}),
	);

	it.effect("a repository-scoped config read reads as NotARepositoryError at both scopes and for both reads", () =>
		Effect.gen(function* () {
			for (const scope of ["local", "worktree"] as const) {
				const get = yield* failureOf(
					(git) => git.configGet(cwd, "a.b", { scope }),
					() => scopeOutside(scope),
				);
				assert.instanceOf(get, NotARepositoryError);
				const list = yield* failureOf(
					(git) => git.configList(cwd, { scope }),
					() => scopeOutside(scope),
				);
				assert.instanceOf(list, NotARepositoryError);
			}
		}),
	);

	describe("stagedChanges", () => {
		const isCached = (args: ReadonlyArray<string>) => args[0] === "diff" && args.includes("--cached");
		const isLocate = (args: ReadonlyArray<string>) => args[0] === "rev-parse" && args.includes("--absolute-git-dir");

		it.effect("a refused --cached asks git where the repository is, and fails NotARepositoryError when none", () =>
			Effect.gen(function* () {
				const { error, spawned } = yield* run(
					(git) => git.stagedChanges(cwd),
					(args) => (isCached(args) ? CACHED_OUTSIDE : isLocate(args) ? NOT_A_REPOSITORY : { exit: 0 }),
				);
				assert.instanceOf(error, NotARepositoryError);
				assert.strictEqual((error as NotARepositoryError).cwd, cwd);
				assert.deepStrictEqual(
					spawned.map((args) => args[0]),
					["diff", "rev-parse"],
				);
			}),
		);

		it.effect("a usage failure inside a repository stays the diff's own GitCommandError", () =>
			Effect.gen(function* () {
				const usage: ScriptResult = { exit: 129, stderr: `error: invalid option: --bogus\n${USAGE}` };
				const { error, spawned } = yield* run(
					(git) => git.stagedChanges(cwd),
					(args) => (isCached(args) ? usage : isLocate(args) ? { stdout: "/repo/.git\n" } : { exit: 0 }),
				);
				if (!(error instanceof GitCommandError)) return assert.fail(`expected a GitCommandError, got ${String(error)}`);
				assert.strictEqual(error.exitCode, 129);
				assert.include(error.args, "--cached");
				assert.include(error.stderr, "invalid option: --bogus");
				assert.deepStrictEqual(
					spawned.map((args) => args[0]),
					["diff", "rev-parse"],
				);
			}),
		);

		it.effect("a success spawns the diff alone, and a failure other than exit 129 asks nothing more", () =>
			Effect.gen(function* () {
				const ok = yield* run(
					(git) => git.stagedChanges(cwd),
					() => ({ stdout: "a.txt\0" }),
				);
				assert.isUndefined(ok.error);
				assert.deepStrictEqual(
					ok.spawned.map((args) => args[0]),
					["diff"],
				);
				const other = yield* run(
					(git) => git.stagedChanges(cwd),
					(args) => (isCached(args) ? { exit: 128, stderr: "fatal: unable to read index\n" } : NOT_A_REPOSITORY),
				);
				assert.instanceOf(other.error, GitCommandError);
				assert.deepStrictEqual(
					other.spawned.map((args) => args[0]),
					["diff"],
				);
			}),
		);
	});

	describe("failures that are not the cwd being outside a repository", () => {
		it.effect("a usage failure of a diff inside a repository stays a GitCommandError", () =>
			Effect.gen(function* () {
				const error = yield* failureOf(
					(git) => git.changedFiles(cwd, { base: "main", head: "HEAD" }),
					() => ({ exit: 129, stderr: `error: invalid option: --bogus\n${USAGE}` }),
				);
				assert.instanceOf(error, GitCommandError);
			}),
		);

		it.effect("a remote that is not a repository stays a GitCommandError with access not-found", () =>
			Effect.gen(function* () {
				const remote: ScriptResult = {
					exit: 128,
					stderr:
						"fatal: '/work/plain' does not appear to be a git repository\nfatal: Could not read from remote repository.\n",
				};
				const listed = yield* failureOf(
					(git) => git.lsRemote(cwd, "/work/plain"),
					() => remote,
				);
				if (!(listed instanceof GitCommandError))
					return assert.fail(`expected a GitCommandError, got ${String(listed)}`);
				assert.strictEqual(listed.access, "not-found");
				const cloned = yield* failureOf(
					(git) => git.clone(cwd, { url: "file:///work/plain", directory: "c" }),
					() => ({ ...remote, stderr: `Cloning into 'c'...\n${remote.stderr}` }),
				);
				assert.instanceOf(cloned, GitCommandError);
			}),
		);

		it.effect("a message that quotes one of the new phrases mid-line stays a GitCommandError", () =>
			Effect.gen(function* () {
				for (const phrase of [
					"Warning: Not a git repository. Use --no-index to compare two paths outside a working tree",
					"fatal: not in a git directory",
					"fatal: --local can only be used inside a git repository",
				]) {
					const error = yield* failureOf(
						(git) => git.lsRemote(cwd, "/x"),
						() => ({
							exit: 128,
							stderr: `fatal: '/x/${phrase}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n`,
						}),
					);
					assert.instanceOf(error, GitCommandError, phrase);
				}
			}),
		);
	});
});
