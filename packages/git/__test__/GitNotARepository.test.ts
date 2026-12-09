import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Option } from "effect";
import type { GitShape } from "../src/Git.js";
import { Git, NotARepositoryError } from "../src/Git.js";

const cwd = "/work/plain";

/** The defect message `exit` died with, or a failed assertion when it did anything else. */
const defectOf = (exit: Exit.Exit<unknown, unknown>): string => {
	if (Exit.isSuccess(exit)) return assert.fail("expected a defect, got a success");
	assert.isFalse(exit.cause.reasons.some(Cause.isFailReason), "a typed failure, not a defect");
	const die = exit.cause.reasons.find(Cause.isDieReason);
	if (die === undefined) return assert.fail("expected a defect");
	assert.instanceOf(die.defect, Error);
	return (die.defect as Error).message;
};

describe("Git.makeNotARepository", () => {
	it.effect("a locating read fails with NotARepositoryError naming the call's own cwd", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const error = yield* Effect.flip(git.repoRoot(cwd));
			assert.instanceOf(error, NotARepositoryError);
			assert.strictEqual(error.cwd, cwd);
			const other = yield* Effect.flip(git.commonDir("/elsewhere"));
			assert.instanceOf(other, NotARepositoryError);
			assert.strictEqual(other.cwd, "/elsewhere");
		}),
	);

	it.effect("the mutating tier fails the same way", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const error = yield* Effect.flip(git.commit(cwd, "message"));
			assert.instanceOf(error, NotARepositoryError);
			assert.strictEqual(error.cwd, cwd);
		}),
	);

	it.effect("treeIdentity answers none, as the live layer does outside a repository", () =>
		Effect.gen(function* () {
			assert.isTrue(Option.isNone(yield* Git.makeNotARepository().treeIdentity(cwd)));
		}),
	);

	it.effect("the diff reads fail with NotARepositoryError, as every other repository-bound member does", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const calls: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
				git.changedFiles(cwd, { base: "main", head: "HEAD" }),
				git.nameStatus(cwd, { base: "main" }),
				git.unstagedChanges(cwd, { ignoreSubmodules: "none" }),
				git.stagedChanges(cwd),
				git.workingChanges(cwd),
			];
			for (const call of calls) {
				const error = yield* Effect.flip(call);
				assert.instanceOf(error, NotARepositoryError);
				assert.strictEqual(error.cwd, cwd);
			}
		}),
	);

	it.effect("a config write with no file fails with NotARepositoryError; with a file it dies", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const calls: ReadonlyArray<Effect.Effect<unknown, unknown>> = [
				git.configSet(cwd, "user.token", "s3cret"),
				git.configAdd(cwd, "a.b", "c"),
				git.configUnset(cwd, "a.b", { all: true }),
				git.configRemoveSection(cwd, "a"),
				git.configRenameSection(cwd, "a", "b"),
			];
			for (const call of calls) assert.instanceOf(yield* Effect.flip(call), NotARepositoryError);
			const exit = yield* Effect.exit(git.configSet(cwd, "a.b", "c", { file: "/x/config" }));
			assert.include(defectOf(exit), "configSet() was called but not stubbed");
		}),
	);

	it.effect("a repository-scoped config read fails; the merged read dies, since it depends on the user's config", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			assert.instanceOf(yield* Effect.flip(git.configGet(cwd, "a.b", { scope: "worktree" })), NotARepositoryError);
			assert.instanceOf(yield* Effect.flip(git.configList(cwd, { scope: "local" })), NotARepositoryError);
			const merged = defectOf(yield* Effect.exit(git.configGet(cwd, "a.b")));
			assert.include(merged, "Git.makeNotARepository: configGet() was called but not stubbed");
			assert.include(merged, "the user's and the system's configuration");
		}),
	);

	it.effect("hashObject fails when it would write and dies when it would only hash", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const writing = yield* Effect.flip(git.hashObject(cwd, "x", { write: true }));
			assert.instanceOf(writing, NotARepositoryError);
			assert.include(defectOf(yield* Effect.exit(git.hashObject(cwd, "x"))), "hashObject()");
		}),
	);

	it.effect("each member with no answer of its own outside a repository dies, naming itself", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository();
			const calls: ReadonlyArray<readonly [string, Effect.Effect<unknown, unknown>]> = [
				["diffFile", git.diffFile(cwd, "HEAD", "f.txt")],
				["clone", git.clone(cwd, { url: "/r", directory: "c" })],
				["lfsInstall", git.lfsInstall(cwd)],
				["lfsFetch", git.lfsFetch(cwd, { ref: "main" })],
				["remoteHead", git.remoteHead(cwd, "origin")],
				["init", git.init(cwd, "fresh")],
				["version", git.version(cwd)],
				["lsRemote", git.lsRemote(cwd, "origin")],
				["apply", git.apply(cwd, "x")],
				["applyReport", git.applyReport(cwd, "x")],
				["raw", git.raw(cwd, ["status"])],
				["hashFile", git.hashFile(cwd, "f.txt")],
				["configListWithScope", git.configListWithScope(cwd)],
				["configGetAll", git.configGetAll(cwd, "a.b")],
				["configList", git.configList(cwd)],
			];
			for (const [method, call] of calls) {
				assert.include(defectOf(yield* Effect.exit(call)), `Git.makeNotARepository: ${method}() was called`);
			}
		}),
	);

	it.effect("an override replaces its member and leaves the rest", () =>
		Effect.gen(function* () {
			const git = Git.makeNotARepository({ version: () => Effect.die("unused"), repoRoot: () => Effect.succeed("/r") });
			assert.strictEqual(yield* git.repoRoot(cwd), "/r");
			assert.instanceOf(yield* Effect.flip(git.status(cwd)), NotARepositoryError);
		}),
	);

	it("fills every member of the shape", () => {
		assert.sameMembers(Object.keys(Git.makeNotARepository()), Object.keys(Git.makeTest()));
	});
});

describe("Git.layerNotARepository", () => {
	const OutsideGit = Git.layerNotARepository({ configGet: () => Effect.succeed(Option.some("stub")) });

	it.effect("provides the double as the Git service, overrides included", () =>
		Effect.gen(function* () {
			const git: GitShape = yield* Git;
			assert.deepStrictEqual(yield* git.configGet(cwd, "a.b"), Option.some("stub"));
			const error = yield* Effect.flip(git.currentBranch(cwd));
			assert.instanceOf(error, NotARepositoryError);
		}).pipe(Effect.provide(OutsideGit)),
	);
});
