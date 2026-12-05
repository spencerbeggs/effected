import { assert, describe, it } from "@effect/vitest";
import type { MemoryFileSystemSeed } from "@effected/memfs";
import { MemoryFileSystem } from "@effected/memfs";
import { Cause, ConfigProvider, Effect, Exit, Layer, Option, Path } from "effect";
import { vi } from "vitest";
import type { GitShape } from "../src/Git.js";
import {
	DirtyWorktreeError,
	FastForwardRefusedError,
	Git,
	GitCommandError,
	NotARepositoryError,
	OperationInProgressError,
	UnknownRefError,
	WorkTreeState,
	WorkTreeUpstream,
} from "../src/Git.js";
import { mergeRunOptions } from "../src/GitRunOptions.js";
import type { ScriptResult } from "./fixtures.js";
import { scripted } from "./fixtures.js";

vi.mock("../src/internal/allowList.js", async (original) =>
	(await import("./allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

// workTreeState, submoduleState, mergeFastForward and the untrusted-repository
// mode over a scripted spawner. Real-git counterparts:
// integration/GitCheckoutState.int.test.ts and integration/GitUntrusted.int.test.ts.

const cwd = "/repo";
const SHA = "a".repeat(40);
const SHA2 = "b".repeat(40);

/** Whether an argv is the ssh-command probe a network member runs first. */
const isSshProbe = (args: ReadonlyArray<string>): boolean =>
	args.length === 3 &&
	args[0] === "config" &&
	args[1] === "--get" &&
	(args[2] === "core.sshCommand" || args[2] === "ssh.variant");

/** The argv with untrusted mode's leading `-c` pairs removed. */
const ownArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> => {
	let index = 0;
	while (args[index] === "-c") index += 2;
	return args.slice(index);
};

/** Whether an argv is the state-path read `workTreeState` and `mergeFastForward` run beside their own. */
const isStatePaths = (args: ReadonlyArray<string>): boolean => {
	const own = ownArgs(args);
	return own[0] === "rev-parse" && own[1] === "--git-path";
};

/**
 * git's answer to the state-path read: `.git/<path>` per path, relative to the working directory, then the ref
 * format (`files` unless `format` says otherwise) when the read asks for it.
 */
const statePaths = (args: ReadonlyArray<string>, format = "files"): string => {
	const own = ownArgs(args);
	const paths = own
		.filter((arg, index) => index % 2 === 0 && index > 0 && arg !== "--show-ref-format")
		.map((path) => `.git/${path}\n`)
		.join("");
	return own.at(-1) === "--show-ref-format" ? `${paths}${format}\n` : paths;
};

/**
 * Runs `program` over the scripted spawner. The state-path read is answered here, never by `byArgs`, against a
 * memfs volume seeded with `files` (by default only an empty `/repo/.git`: no operation in progress, and the
 * repository directory untrusted mode's discovery read names, which its work-tree check reads back).
 */
const run = <A, E, R>(
	program: Effect.Effect<A, E, R>,
	byArgs: (args: ReadonlyArray<string>, env: Readonly<Record<string, string | undefined>>) => ScriptResult,
	files: MemoryFileSystemSeed = { [`${cwd}/.git`]: MemoryFileSystem.directory() },
	ambient: Readonly<Record<string, string>> = {},
) =>
	program.pipe(
		Effect.provide(Git.layer),
		Effect.provide(
			scripted((args, env) =>
				isSshProbe(args) ? { exit: 1 } : isStatePaths(args) ? { stdout: statePaths(args) } : byArgs(args, env),
			),
		),
		Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord(ambient))),
		Effect.provide(Layer.mergeAll(MemoryFileSystem.layerWith(files), Path.layer)),
	);

const call = <A, E, R>(f: (git: GitShape) => Effect.Effect<A, E, R>) => Effect.flatMap(Git, f);

const neverSpawn = (): ScriptResult => {
	throw new Error("spawned — a pre-spawn guard did not fire");
};

const z = (...records: ReadonlyArray<string>) => records.map((record) => `${record}\0`).join("");

describe("workTreeState", () => {
	const stateOf = (stdout: string) =>
		run(
			call((git) => git.workTreeState(cwd)),
			() => ({ stdout }),
		);

	it.effect("runs the porcelain v2 argv with every output-shaping flag explicit", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* run(
				call((git) => git.workTreeState(cwd)),
				(args) => {
					seen.push(args);
					return { stdout: z(`# branch.oid ${SHA}`, "# branch.head main") };
				},
			);
			assert.deepStrictEqual(seen, [
				["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal", "--ahead-behind", "--no-renames"],
			]);
		}),
	);

	it.effect("a clean branch with an upstream in sync", () =>
		Effect.gen(function* () {
			const state = yield* stateOf(
				z(`# branch.oid ${SHA}`, "# branch.head main", "# branch.upstream origin/main", "# branch.ab +2 -3"),
			);
			assert.deepStrictEqual(
				state,
				WorkTreeState.make({
					branch: "main",
					head: SHA,
					upstream: WorkTreeUpstream.make({ name: "origin/main", gone: false, ahead: 2, behind: 3 }),
					staged: false,
					unstaged: false,
					conflicted: false,
					untracked: false,
				}),
			);
		}),
	);

	it.effect("an unborn branch has a branch and no head", () =>
		Effect.gen(function* () {
			const state = yield* stateOf(z("# branch.oid (initial)", "# branch.head main"));
			assert.strictEqual(state.branch, "main");
			assert.isFalse("head" in state);
			assert.isFalse("upstream" in state);
		}),
	);

	it.effect("a detached HEAD has a head and no branch", () =>
		Effect.gen(function* () {
			const state = yield* stateOf(z(`# branch.oid ${SHA}`, "# branch.head (detached)"));
			assert.strictEqual(state.head, SHA);
			assert.isFalse("branch" in state);
		}),
	);

	it.effect("an upstream line with no ab line is a gone upstream", () =>
		Effect.gen(function* () {
			const state = yield* stateOf(z(`# branch.oid ${SHA}`, "# branch.head main", "# branch.upstream origin/main"));
			assert.deepStrictEqual(
				state.upstream,
				WorkTreeUpstream.make({ name: "origin/main", gone: true, ahead: 0, behind: 0 }),
			);
		}),
	);

	it.effect("reads staged, unstaged, conflicted and untracked from the records' XY", () =>
		Effect.gen(function* () {
			const head = [`# branch.oid ${SHA}`, "# branch.head main"];
			const staged = yield* stateOf(z(...head, `1 A. N... 000000 100644 100644 ${"0".repeat(40)} ${SHA} a`));
			assert.isTrue(staged.staged);
			assert.isFalse(staged.unstaged);
			const unstaged = yield* stateOf(z(...head, `1 .M N... 100644 100644 100644 ${SHA} ${SHA} a`));
			assert.isFalse(unstaged.staged);
			assert.isTrue(unstaged.unstaged);
			const conflicted = yield* stateOf(z(...head, `u UU N... 100644 100644 100644 100644 ${SHA} ${SHA} ${SHA} a`));
			assert.isTrue(conflicted.conflicted);
			const untracked = yield* stateOf(z(...head, "? new.txt", "! ignored.log"));
			assert.isTrue(untracked.untracked);
			assert.isFalse(untracked.staged || untracked.unstaged || untracked.conflicted);
		}),
	);

	it.effect("a rename record's original path is skipped, so a path that looks like a record is not read as one", () =>
		Effect.gen(function* () {
			const state = yield* stateOf(
				z(
					`# branch.oid ${SHA}`,
					"# branch.head main",
					`2 R. N... 100644 100644 100644 ${SHA} ${SHA} R100 new`,
					"? old",
				),
			);
			assert.isTrue(state.staged);
			assert.isFalse(state.untracked);
		}),
	);

	it.effect("output it cannot read is a GitCommandError with detail", () =>
		Effect.gen(function* () {
			for (const stdout of [
				z("# branch.head main"),
				z(`# branch.oid ${SHA}`, "# branch.head main", "# branch.upstream o/m", "# branch.ab +? -?"),
				z(`# branch.oid ${SHA}`, "# branch.head main", "X what"),
			]) {
				const error = yield* Effect.flip(stateOf(stdout));
				assert.instanceOf(error, GitCommandError);
				assert.strictEqual(error.detail, "unparseable porcelain v2 status");
			}
		}),
	);

	it.effect("operation names the first state path that exists, in git status's order", () =>
		Effect.gen(function* () {
			const clean = z(`# branch.oid ${SHA}`, "# branch.head (detached)");
			const stateWith = (files: MemoryFileSystemSeed) =>
				run(
					call((git) => git.workTreeState(cwd)),
					() => ({ stdout: clean }),
					files,
				);
			// Control: no state file, no operation.
			assert.isFalse("operation" in (yield* stateWith({ "/repo/.git/HEAD": SHA })));
			const cases: ReadonlyArray<readonly [MemoryFileSystemSeed, string]> = [
				[{ "/repo/.git/MERGE_HEAD": SHA }, "merge"],
				[{ "/repo/.git/rebase-merge/head-name": "refs/heads/main" }, "rebase"],
				[{ "/repo/.git/rebase-apply/next": "1" }, "rebase"],
				[{ "/repo/.git/CHERRY_PICK_HEAD": SHA }, "cherry-pick"],
				[{ "/repo/.git/REVERT_HEAD": SHA }, "revert"],
				[{ "/repo/.git/BISECT_LOG": "" }, "bisect"],
				// Two at once: git status's order decides.
				[{ "/repo/.git/BISECT_LOG": "", "/repo/.git/MERGE_HEAD": SHA }, "merge"],
				[{ "/repo/.git/REVERT_HEAD": SHA, "/repo/.git/rebase-merge/done": "" }, "rebase"],
				// A resolved step of a multi-commit pick or revert leaves only the sequencer: its first command names it,
				// as git's sequencer_get_last_command reads it.
				[{ "/repo/.git/sequencer/todo": `pick ${SHA} one\npick ${SHA2} two\n` }, "cherry-pick"],
				[{ "/repo/.git/sequencer/todo": `  \n\tp ${SHA} one\n` }, "cherry-pick"],
				[{ "/repo/.git/sequencer/todo": `revert\t${SHA} one\n` }, "revert"],
				// The sequencer is consulted after REVERT_HEAD and before BISECT_LOG, as git status does.
				[{ "/repo/.git/sequencer/todo": `revert ${SHA} one\n`, "/repo/.git/CHERRY_PICK_HEAD": SHA }, "cherry-pick"],
				[{ "/repo/.git/sequencer/todo": `pick ${SHA} one\n`, "/repo/.git/BISECT_LOG": "" }, "cherry-pick"],
			];
			for (const [files, operation] of cases) {
				assert.strictEqual((yield* stateWith(files)).operation, operation, JSON.stringify(Object.keys(files)));
			}
		}),
	);

	it.effect("a sequencer todo list git would not read as a pick or revert names no operation", () =>
		Effect.gen(function* () {
			const clean = z(`# branch.oid ${SHA}`, "# branch.head main");
			for (const todo of ["", "\n", `pickle ${SHA}\n`, "pick\n", `exec make\n`, `edit ${SHA}\n`, `reverted ${SHA}`]) {
				const state = yield* run(
					call((git) => git.workTreeState(cwd)),
					() => ({ stdout: clean }),
					{ "/repo/.git/sequencer/todo": todo },
				);
				assert.isFalse("operation" in state, JSON.stringify(todo));
			}
			// A todo path under a file is no sequencer, not a failure (git's ENOTDIR).
			const underFile = yield* run(
				call((git) => git.workTreeState(cwd)),
				() => ({ stdout: clean }),
				{ "/repo/.git/sequencer": "not a directory" },
			);
			assert.isFalse("operation" in underFile);
			// Positive control: the same harness does read a pick.
			const picking = yield* run(
				call((git) => git.workTreeState(cwd)),
				() => ({ stdout: clean }),
				{ "/repo/.git/sequencer/todo": `pick ${SHA}\n` },
			);
			assert.strictEqual(picking.operation, "cherry-pick");
		}),
	);

	it.effect("under reftable the pseudorefs come from one for-each-ref, and a files repository spawns none", () =>
		Effect.gen(function* () {
			const clean = z(`# branch.oid ${SHA}`, "# branch.head main");
			const operationUnder = (format: string, rootRefs: string, files: MemoryFileSystemSeed = {}) =>
				Effect.gen(function* () {
					const seen: Array<ReadonlyArray<string>> = [];
					const operation = yield* call((git) => git.operationInProgress(cwd)).pipe(
						Effect.provide(Git.layer),
						Effect.provide(
							scripted((args) => {
								seen.push(ownArgs(args));
								if (isStatePaths(args)) return { stdout: statePaths(args, format) };
								if (ownArgs(args)[0] === "for-each-ref") return { stdout: rootRefs };
								return { stdout: clean };
							}),
						),
						Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
						Effect.provide(Layer.mergeAll(MemoryFileSystem.layerWith(files), Path.layer)),
					);
					return { operation, refReads: seen.filter((args) => args[0] === "for-each-ref") };
				});
			const picking = yield* operationUnder("reftable", "CHERRY_PICK_HEAD\n");
			assert.deepStrictEqual(picking.operation, Option.some("cherry-pick"));
			assert.deepStrictEqual(picking.refReads, [
				["for-each-ref", "--include-root-refs", "--format=%(refname)", "CHERRY_PICK_HEAD", "REVERT_HEAD"],
			]);
			const reverting = yield* operationUnder("reftable", "REVERT_HEAD\n");
			assert.deepStrictEqual(reverting.operation, Option.some("revert"));
			assert.lengthOf(reverting.refReads, 1);
			// Under reftable a stray CHERRY_PICK_HEAD file is not the ref: git would not read it.
			const stray = yield* operationUnder("reftable", "", { "/repo/.git/CHERRY_PICK_HEAD": SHA });
			assert.deepStrictEqual(stray.operation, Option.none());
			// A marker found before the ref rows spawns no ref read.
			const merging = yield* operationUnder("reftable", "CHERRY_PICK_HEAD\n", { "/repo/.git/MERGE_HEAD": SHA });
			assert.deepStrictEqual(merging.operation, Option.some("merge"));
			assert.lengthOf(merging.refReads, 0);
			// files, and a git before 2.45 that echoes the unknown flag, stat the file and spawn no ref read.
			for (const format of ["files", "--show-ref-format"]) {
				const filed = yield* operationUnder(format, "REVERT_HEAD\n", { "/repo/.git/CHERRY_PICK_HEAD": SHA });
				assert.deepStrictEqual(filed.operation, Option.some("cherry-pick"), format);
				assert.lengthOf(filed.refReads, 0, format);
			}
		}),
	);

	it.effect(
		"passes ignoreSubmodules as --ignore-submodules, and under untrusted mode raises none and untracked to dirty",
		() =>
			Effect.gen(function* () {
				const seen: Array<ReadonlyArray<string>> = [];
				const record = (args: ReadonlyArray<string>): ScriptResult => {
					const own = ownArgs(args);
					if (own[0] === "status" || own[0] === "diff") seen.push(own);
					return own[0] === "status" ? { stdout: z(`# branch.oid ${SHA}`, "# branch.head main") } : { stdout: "" };
				};
				const flags = () => seen.splice(0).map((args) => args.find((arg) => arg.startsWith("--ignore-submodules")));
				yield* run(
					call((git) =>
						Effect.all([
							git.workTreeState(cwd),
							git.workTreeState(cwd, { ignoreSubmodules: "all" }),
							git.unstagedChanges(cwd, { ignoreSubmodules: "none" }),
						]),
					),
					record,
				);
				assert.deepStrictEqual(flags(), [undefined, "--ignore-submodules=all", "--ignore-submodules=none"]);
				const answer = (args: ReadonlyArray<string>): ScriptResult => {
					const own = ownArgs(args);
					if (own[0] === "rev-parse" && own.includes("--show-toplevel"))
						return { stdout: `${cwd}\n${cwd}/.git\ntrue\n` };
					if (own[0] === "config") return { stdout: "" };
					return record(args);
				};
				yield* run(
					Git.withRunOptions(
						call((git) =>
							Effect.all([
								git.workTreeState(cwd, { ignoreSubmodules: "none" }),
								git.workTreeState(cwd, { ignoreSubmodules: "untracked" }),
								git.unstagedChanges(cwd, { ignoreSubmodules: "none" }),
								git.workTreeState(cwd, { ignoreSubmodules: "all" }),
								git.workTreeState(cwd),
							]),
						),
						{ untrusted: true },
					),
					answer,
				);
				assert.deepStrictEqual(flags(), [
					"--ignore-submodules=dirty",
					"--ignore-submodules=dirty",
					"--ignore-submodules=dirty",
					"--ignore-submodules=all",
					undefined,
				]);
			}),
	);

	it.effect("the state paths are read in one rev-parse, every --git-path in order", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* call((git) => git.workTreeState(cwd)).pipe(
				Effect.provide(Git.layer),
				Effect.provide(
					scripted((args) => {
						seen.push(args);
						return isStatePaths(args)
							? { stdout: statePaths(args) }
							: { stdout: z(`# branch.oid ${SHA}`, "# branch.head main") };
					}),
				),
				Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
				Effect.provide(Layer.mergeAll(MemoryFileSystem.layerWith({}), Path.layer)),
			);
			assert.strictEqual(seen.length, 2);
			assert.deepStrictEqual(seen.find(isStatePaths), [
				"rev-parse",
				...[
					"MERGE_HEAD",
					"rebase-apply",
					"rebase-merge",
					"CHERRY_PICK_HEAD",
					"REVERT_HEAD",
					"sequencer/todo",
					"BISECT_LOG",
				].flatMap((path) => ["--git-path", path]),
				"--show-ref-format",
			]);
		}),
	);

	it.effect("outside a repository is a NotARepositoryError", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(
					call((git) => git.workTreeState(cwd)),
					() => ({ exit: 128, stderr: "fatal: not a git repository (or any of the parent directories): .git\n" }),
				),
			);
			assert.instanceOf(error, NotARepositoryError);
		}),
	);
});

describe("operationInProgress", () => {
	it.effect("answers what workTreeState's operation does, with no status spawn", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const cases: ReadonlyArray<readonly [MemoryFileSystemSeed, string | undefined]> = [
				[{ "/repo/.git/HEAD": SHA }, undefined],
				[{ "/repo/.git/MERGE_HEAD": SHA }, "merge"],
				[{ "/repo/.git/rebase-merge/done": "" }, "rebase"],
				[{ "/repo/.git/CHERRY_PICK_HEAD": SHA }, "cherry-pick"],
				[{ "/repo/.git/sequencer/todo": `revert ${SHA}\n` }, "revert"],
				[{ "/repo/.git/BISECT_LOG": "" }, "bisect"],
			];
			for (const [files, expected] of cases) {
				const [alone, state] = yield* run(
					call((git) => Effect.all([git.operationInProgress(cwd), git.workTreeState(cwd)])),
					(args) => {
						seen.push(ownArgs(args));
						return { stdout: z(`# branch.oid ${SHA}`, "# branch.head main") };
					},
					files,
				);
				assert.deepStrictEqual(alone, Option.fromUndefinedOr(expected), JSON.stringify(Object.keys(files)));
				assert.strictEqual(state.operation, expected);
			}
			// Only workTreeState's status reached the script; operationInProgress spawned the state-path read alone.
			assert.lengthOf(seen, cases.length);
			assert.isTrue(seen.every((args) => args[0] === "status"));
		}),
	);

	it.effect("outside a repository is a NotARepositoryError", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				call((git) => git.operationInProgress(cwd)).pipe(
					Effect.provide(Git.layer),
					Effect.provide(
						scripted(() => ({
							exit: 128,
							stderr: "fatal: not a git repository (or any of the parent directories): .git\n",
						})),
					),
					Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
					Effect.provide(Layer.mergeAll(MemoryFileSystem.layerWith({}), Path.layer)),
				),
			);
			assert.instanceOf(error, NotARepositoryError);
		}),
	);
});

describe("mergeFastForward", () => {
	const merge = (byArgs: (args: ReadonlyArray<string>) => ScriptResult, ref = "origin/main") =>
		run(
			call((git) => git.mergeFastForward(cwd, ref)),
			byArgs,
		);

	it.effect("runs merge --ff-only with no fetch", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* merge((args) => {
				seen.push(args);
				return { stdout: "Updating a..b\nFast-forward\n" };
			});
			assert.deepStrictEqual(seen, [["merge", "--ff-only", "--no-edit", "origin/main", "--"]]);
		}),
	);

	it.effect("a checkout stopped in a rebase is an OperationInProgressError, and no merge runs", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const error = yield* Effect.flip(
				run(
					call((git) => git.mergeFastForward(cwd, "origin/main")),
					(args) => {
						seen.push(args);
						return {};
					},
					{ "/repo/.git/rebase-merge/head-name": "refs/heads/main" },
				),
			);
			assert.instanceOf(error, OperationInProgressError);
			assert.strictEqual(error.operation, "rebase");
			assert.deepStrictEqual(seen, []);
		}),
	);

	it.effect("diverged histories are a FastForwardRefusedError with histories diverged", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				merge(() => ({
					exit: 128,
					stderr: "hint: Diverging branches can't be fast-forwarded\nfatal: Not possible to fast-forward, aborting.\n",
				})),
			);
			assert.instanceOf(error, FastForwardRefusedError);
			assert.strictEqual(error.histories, "diverged");
			assert.strictEqual(error.ref, "origin/main");
		}),
	);

	it.effect("unrelated histories (the shallow re-fetch) are histories unrelated", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				merge(() => ({ exit: 128, stderr: "fatal: refusing to merge unrelated histories\n" })),
			);
			assert.instanceOf(error, FastForwardRefusedError);
			assert.strictEqual(error.histories, "unrelated");
		}),
	);

	it.effect("local changes in the way are a DirtyWorktreeError", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				merge(() => ({
					exit: 1,
					stderr: "error: Your local changes to the following files would be overwritten by merge:\n\tf\nAborting\n",
				})),
			);
			assert.instanceOf(error, DirtyWorktreeError);
		}),
	);

	it.effect("a ref git cannot merge is an UnknownRefError", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				merge(() => ({ exit: 1, stderr: "merge: nope - not something we can merge\n" }), "nope"),
			);
			assert.instanceOf(error, UnknownRefError);
			assert.strictEqual(error.ref, "nope");
		}),
	);

	it.effect("an option-like ref is refused before any spawn", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(merge(neverSpawn, "--no-ff"));
			assert.instanceOf(error, GitCommandError);
			assert.strictEqual(error.kind, "refused");
			assert.isUndefined(error.reason);
		}),
	);

	it.effect("control: pull fed the same refusal stays a plain GitCommandError (the rows are kind-gated)", () =>
		Effect.gen(function* () {
			for (const stderr of [
				"fatal: Not possible to fast-forward, aborting.\n",
				"fatal: refusing to merge unrelated histories\n",
			]) {
				const error = yield* Effect.flip(
					run(
						call((git) => git.pull(cwd, { ref: "main", ffOnly: true })),
						() => ({ exit: 128, stderr }),
					),
				);
				assert.instanceOf(error, GitCommandError);
			}
		}),
	);
});

describe("submoduleState", () => {
	const GITMODULES =
		'[submodule "docs"]\n\tpath = vendor/docs\n\turl = https://example.com/docs.git\n\tbranch = main\n';

	const state = (
		files: Record<string, string>,
		byArgs: (args: ReadonlyArray<string>) => ScriptResult,
		path = "vendor/docs",
	) =>
		run(
			call((git) => git.submoduleState(`${cwd}/sub/dir`, path)),
			(args) => (args[0] === "rev-parse" && args[1] === "--show-toplevel" ? { stdout: `${cwd}\n` } : byArgs(args)),
			files,
		);

	const gitlink = (stage = 0) => ({ stdout: `${stage === 0 ? "H" : "M"} 160000 ${SHA} ${stage}\tvendor/docs\0` });

	it.effect("a path .gitmodules does not register is Option.none, with no index read", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, neverSpawn, "elsewhere");
			assert.isTrue(Option.isNone(answer));
		}),
	);

	it.effect("no .gitmodules in the working tree registers nothing", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/README": "" }, neverSpawn);
			assert.isTrue(Option.isNone(answer));
		}),
	);

	it.effect("an uninitialised submodule: recorded, no checkout, not initialized", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, (args) => {
				seen.push(args);
				return args[0] === "ls-files" ? gitlink() : { stdout: `-${SHA} vendor/docs\n` };
			});
			const value = Option.getOrThrow(answer);
			assert.strictEqual(value.entry.name, "docs");
			assert.strictEqual(value.entry.url, "https://example.com/docs.git");
			assert.strictEqual(value.entry.branch, "main");
			assert.isFalse(value.initialized);
			assert.strictEqual(value.recorded, SHA);
			assert.isFalse("checkout" in value);
			assert.isFalse(value.differs);
			assert.deepStrictEqual(seen, [
				["ls-files", "--stage", "-v", "-z", "--", "vendor/docs"],
				["submodule", "status", "--", "vendor/docs"],
			]);
		}),
	);

	it.effect("a moved checkout: initialized, its own HEAD, differs", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, (args) =>
				args[0] === "ls-files" ? gitlink() : { stdout: `+${SHA2} vendor/docs (heads/main)\n` },
			);
			const value = Option.getOrThrow(answer);
			assert.isTrue(value.initialized);
			assert.strictEqual(value.checkout, SHA2);
			assert.isTrue(value.differs);
		}),
	);

	it.effect("a checkout at the pin: initialized, checkout equals recorded", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, (args) =>
				args[0] === "ls-files" ? gitlink() : { stdout: ` ${SHA} vendor/docs (heads/main)\n` },
			);
			const value = Option.getOrThrow(answer);
			assert.isTrue(value.initialized);
			assert.strictEqual(value.checkout, value.recorded);
			assert.isFalse(value.differs);
		}),
	);

	it.effect("registered with no gitlink in the index: no recorded commit, and no submodule status run", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, (args) =>
				args[0] === "ls-files" ? { stdout: "" } : neverSpawn(),
			);
			const value = Option.getOrThrow(answer);
			assert.isFalse("recorded" in value);
			assert.isFalse(value.initialized);
		}),
	);

	it.effect("an unmerged gitlink is conflicted", () =>
		Effect.gen(function* () {
			const answer = yield* state({ "/repo/.gitmodules": GITMODULES }, (args) =>
				args[0] === "ls-files" ? gitlink(2) : neverSpawn(),
			);
			assert.isTrue(Option.getOrThrow(answer).conflicted);
		}),
	);

	it.effect("a .gitmodules that does not parse is a GitCommandError with detail", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(state({ "/repo/.gitmodules": '[submodule "docs"]\n\turl = x\n' }, neverSpawn));
			assert.instanceOf(error, GitCommandError);
			assert.include(error.detail ?? "", "unparseable /repo/.gitmodules");
		}),
	);
});

describe("untrusted-repository mode", () => {
	const CONFIG = [
		["system", "core.fsmonitor\nfalse"],
		["global", "filter.lfs.process\ngit-lfs filter-process"],
		["global", "filter.lfs.required\ntrue"],
		["local", "filter.lfs.process\nevil"],
		["local", "filter.evil.clean\nevil"],
		["global", "gpg.program\n/usr/local/bin/gpg"],
		["local", "gpg.program\nevil"],
		["local", "gpg.ssh.program\nevil"],
		["local", "submodule.Docs.url\nx"],
		["local", "core.bare"],
	]
		.map(([scope, record]) => `${scope}\0${record}\0`)
		.join("");

	// The second layer and the work-tree check on their own: this file mocks the first layer, the allow-list, out
	// (allowListSeam.ts); its own coverage is GitUntrustedInventory.test.ts.
	const untrusted = <A, E, R>(effect: Effect.Effect<A, E, R>) => Git.withRunOptions(effect, { untrusted: true });

	/** The spawns, with the discovery reads answered from `config` and `gitmodules`. */
	const discover =
		(seen: Array<ReadonlyArray<string>>, config = CONFIG, gitmodules = "") =>
		(args: ReadonlyArray<string>) => {
			seen.push(args);
			const rest = args.slice(args.findIndex((arg) => !arg.startsWith("-c") && !arg.includes("=")));
			if (rest[0] === "config" && rest[1] === "--list") return { stdout: config };
			// The discovery read also asks for the repository directory and whether the directory lies inside the work tree.
			if (rest[0] === "rev-parse" && rest[1] === "--show-toplevel") {
				return { stdout: rest.includes("--is-inside-work-tree") ? `${cwd}\n${cwd}/.git\ntrue\n` : `${cwd}\n` };
			}
			if (rest[0] === "config" && (rest[1] === "--file" || rest[1] === "--blob")) {
				return gitmodules === "" ? { exit: 1 } : { stdout: gitmodules };
			}
			// With no .gitmodules file on the volume, git's fallback: the index entry (answered as a blob when the
			// scripted .gitmodules has entries), else HEAD's.
			if (rest[0] === "cat-file" && rest[1] === "--batch-check") {
				return {
					stdout: `${gitmodules === "" ? ":.gitmodules missing" : `${SHA} blob 1`}\nHEAD:.gitmodules missing\n`,
				};
			}
			// A push under the mode first asks git where the remote pushes to: a network address here.
			if (rest[0] === "remote" && rest[1] === "get-url") return { stdout: "https://example.invalid/r.git\n" };
			return { stdout: SHA };
		};

	/** The `-c` pairs in front of an argv. */
	const overrides = (args: ReadonlyArray<string>) => {
		const out: Array<string> = [];
		for (let index = 0; args[index] === "-c"; index += 2) out.push(args[index + 1] ?? "");
		return out;
	};

	const FIXED = [
		"core.fsmonitor=false",
		"core.hooksPath=/dev/null",
		"protocol.ext.allow=never",
		"protocol.fd.allow=never",
		"log.showSignature=false",
		"submodule.recurse=false",
		"maintenance.auto=false",
		"gc.auto=0",
		"core.editor=:",
		"sequence.editor=:",
		"core.commitGraph=false",
	];

	it.effect("off by default: the member's argv is spawned as built, with no discovery read", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* run(
				call((git) => git.revParse(cwd, "HEAD")),
				discover(seen),
			);
			assert.deepStrictEqual(seen, [["rev-parse", "--verify", "HEAD"]]);
		}),
	);

	it.effect("on: every discovery read carries the fixed overrides, and the member carries them all", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* run(
				untrusted(call((git) => git.revParse(cwd, "HEAD"))),
				discover(seen, CONFIG, `submodule.docs.path\nvendor/docs\0submodule.docs.ignore\nnone\0`),
				// A .gitmodules file on the volume: git reads it, never the index.
				{ [`${cwd}/.git`]: MemoryFileSystem.directory(), [`${cwd}/.gitmodules`]: "" },
			);
			const member = seen.find((args) => args.includes("--verify"));
			assert.isDefined(member);
			for (const args of seen.filter((candidate) => candidate !== member)) {
				assert.deepStrictEqual(overrides(args), FIXED);
			}
			assert.deepStrictEqual(seen.find((args) => args.includes("--file"))?.slice(-5), [
				"--file",
				"/repo/.gitmodules",
				"--null",
				"--get-regexp",
				"^submodule\\.",
			]);
			const applied = overrides(member ?? []);
			assert.deepStrictEqual(applied.slice(0, FIXED.length), FIXED);
			assert.sameMembers(applied.slice(FIXED.length), [
				// the repository-set lfs process goes back to the global value; required stays global
				"filter.lfs.clean=",
				"filter.lfs.smudge=",
				"filter.lfs.process=git-lfs filter-process",
				"filter.lfs.required=true",
				// a driver only the repository defines is emptied
				"filter.evil.clean=",
				"filter.evil.smudge=",
				"filter.evil.process=",
				"filter.evil.required=false",
				// gpg programs: the global value, or git's default
				"gpg.program=/usr/local/bin/gpg",
				"gpg.ssh.program=ssh-keygen",
				// pinned on every spawn, set or not: nothing sets one here, so true
				"core.alternateRefsCommand=true",
				// every submodule's update pinned to a mode: nothing sets one, so git's default
				"submodule.Docs.update=checkout",
				"submodule.docs.update=checkout",
				"diff.ignoreSubmodules=dirty",
				// both submodule names, the .gitmodules `none` raised to dirty
				"submodule.Docs.ignore=dirty",
				"submodule.docs.ignore=dirty",
			]);
			assert.deepStrictEqual(member?.slice(applied.length * 2), ["rev-parse", "--verify", "HEAD"]);
		}),
	);

	it.effect("an ignore of all, from config or .gitmodules, is kept", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			yield* run(
				untrusted(call((git) => git.revParse(cwd, "HEAD"))),
				discover(seen, `global\0diff.ignoresubmodules\nall\0`, `submodule.m.ignore\nall\0`),
			);
			const applied = overrides(seen.find((args) => args.includes("--verify")) ?? []);
			assert.include(applied, "diff.ignoreSubmodules=all");
			assert.include(applied, "submodule.m.ignore=all");
		}),
	);

	it.effect("submodule.<name>.update keeps a mode, never a ! command, on reads and writes alike", () =>
		Effect.gen(function* () {
			const config = [
				["local", "submodule.evil.update\n!touch pwned"],
				["global", "submodule.mine.update\nrebase"],
				["local", "submodule.mine.update\n!touch pwned"],
				["local", "submodule.off.update\nnone"],
				["global", "submodule.ours.update\n!my-own-command"],
			]
				.map(([scope, record]) => `${scope}\0${record}\0`)
				.join("");
			const expected = [
				// the repository's command goes to git's default
				"submodule.evil.update=checkout",
				// the user's mode beats the repository's command
				"submodule.mine.update=rebase",
				// a mode the repository sets is kept
				"submodule.off.update=none",
				// a command is never kept, even the user's own
				"submodule.ours.update=checkout",
				// a mode .gitmodules sets is kept
				"submodule.mods.update=merge",
			];
			for (const member of [(git: GitShape) => git.revParse(cwd, "HEAD"), (git: GitShape) => git.add(cwd, ["f"])]) {
				const seen: Array<ReadonlyArray<string>> = [];
				yield* run(untrusted(call(member)), discover(seen, config, `submodule.mods.update\nmerge\0`));
				const applied = overrides(seen.at(-1) ?? []);
				assert.includeMembers(applied, expected);
				assert.isUndefined(applied.find((pair) => pair.includes("update=!")));
			}
		}),
	);

	it.effect("a work tree that does not contain the directory refuses the call, spawning no member", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const error = yield* Effect.flip(
				run(untrusted(call((git) => git.add(cwd, ["f"]))), (args) => {
					seen.push(args);
					return args.includes("--is-inside-work-tree")
						? { stdout: "/elsewhere\n/elsewhere/.git\nfalse\n" }
						: discover([])(args);
				}),
			);
			assert.instanceOf(error, GitCommandError);
			assert.strictEqual(error._tag === "GitCommandError" ? error.kind : undefined, "refused");
			assert.strictEqual(error._tag === "GitCommandError" ? error.reason : undefined, "work-tree-moved");
			if (!(error instanceof GitCommandError)) return;
			// The work tree git found is a field; no text of the refusal carries it or the working directory.
			assert.strictEqual(error.workTree, "/elsewhere");
			for (const text of [error.message, error.detail ?? "", error.display]) {
				assert.notInclude(text, "/elsewhere");
				assert.notInclude(text, cwd);
			}
			assert.include(error.display, "untrusted mode");
			assert.isUndefined(seen.find((args) => args.includes("add")));
		}),
	);

	/** Runs `add` under the mode with the discovery read answering `answer`, over `files`, with `env` in force. */
	const addWith = (
		answer: string,
		files: MemoryFileSystemSeed,
		env: Readonly<Record<string, string>> = {},
		ambient: Readonly<Record<string, string>> = {},
	) => {
		const seen: Array<ReadonlyArray<string>> = [];
		const program = run(
			Git.withRunOptions(
				call((git) => git.add(cwd, ["f"])),
				{ untrusted: true, env },
			),
			(args) => {
				seen.push(args);
				return args.includes("--is-inside-work-tree") ? { stdout: answer } : discover([])(args);
			},
			files,
			ambient,
		);
		return Effect.map(Effect.exit(program), (exit) => ({ exit, added: seen.some((args) => args.includes("add")) }));
	};

	/** The `GitCommandError` kind an exit failed with, if it did. */
	const refusedKind = (exit: Exit.Exit<unknown, unknown>) => {
		const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
		// Every work-tree refusal carries its reason; one without it is not this refusal.
		if (!(error instanceof GitCommandError)) return undefined;
		return error.kind === "refused" && error.reason !== "work-tree-moved" ? "refused without reason" : error.kind;
	};

	it.effect("a work tree moved to an ancestor that holds the directory is refused: its .git is not the gitdir", () =>
		Effect.gen(function* () {
			// core.worktree = .. in /repo/.git/config: git answers / as the root, and true.
			const moved = yield* addWith(`/\n${cwd}/.git\ntrue\n`, { [`${cwd}/.git`]: MemoryFileSystem.directory() });
			assert.strictEqual(refusedKind(moved.exit), "refused");
			assert.isFalse(moved.added);
			// Control: the same volume with the root git discovered the repository in runs the member.
			const own = yield* addWith(`${cwd}\n${cwd}/.git\ntrue\n`, { [`${cwd}/.git`]: MemoryFileSystem.directory() });
			assert.isTrue(Exit.isSuccess(own.exit));
			assert.isTrue(own.added);
		}),
	);

	it.effect("a gitfile is accepted only when its gitdir line resolves, against the root, to the gitdir", () =>
		Effect.gen(function* () {
			const files = {
				[`${cwd}/.git`]: "gitdir: ../main/.git/worktrees/repo\n",
				"/main/.git/worktrees/repo": MemoryFileSystem.directory(),
				"/other": MemoryFileSystem.directory(),
			};
			const linked = yield* addWith(`${cwd}\n/main/.git/worktrees/repo\ntrue\n`, files);
			assert.isTrue(Exit.isSuccess(linked.exit));
			const pointsElsewhere = yield* addWith(`${cwd}\n/other\ntrue\n`, files);
			assert.strictEqual(refusedKind(pointsElsewhere.exit), "refused");
			assert.isFalse(pointsElsewhere.added);
			const notAGitfile = yield* addWith(`${cwd}\n/other\ntrue\n`, { [`${cwd}/.git`]: "nonsense\n" });
			assert.strictEqual(refusedKind(notAGitfile.exit), "refused");
		}),
	);

	it.effect("a root and gitdir holding newlines are split where the filesystem confirms them", () =>
		Effect.gen(function* () {
			const root = "/a\nb";
			const odd = yield* addWith(`${root}\n${root}/.git\ntrue\n`, { [`${root}/.git`]: MemoryFileSystem.directory() });
			assert.isTrue(Exit.isSuccess(odd.exit));
		}),
	);

	it.effect("a caller's GIT_WORK_TREE keeps the containing rule; a caller's GIT_DIR alone admits cwd itself", () =>
		Effect.gen(function* () {
			const empty = { "/work": MemoryFileSystem.directory(), [cwd]: MemoryFileSystem.directory() };
			// GIT_WORK_TREE=/repo: git's root is exactly that directory, with no .git of its own.
			const workTree = yield* addWith(`${cwd}\n/store.git\ntrue\n`, empty, { GIT_WORK_TREE: cwd });
			assert.isTrue(Exit.isSuccess(workTree.exit));
			// GIT_DIR alone: git takes cwd as the root unless the gitdir's core.worktree moved it.
			const here = yield* addWith(`${cwd}\n/store.git\ntrue\n`, empty, { GIT_DIR: "/store.git" });
			assert.isTrue(Exit.isSuccess(here.exit));
			const moved = yield* addWith(`/\n/store.git\ntrue\n`, empty, { GIT_DIR: "/store.git" });
			assert.strictEqual(refusedKind(moved.exit), "refused");
			assert.isFalse(moved.added);
		}),
	);

	it.effect("compares git's spelling and the platform's by real path on both sides, never raw", () =>
		Effect.gen(function* () {
			// git answers in its own spelling (Git for Windows prints C:/repo), the platform resolves to another
			// (C:\\repo): modelled by an alias that resolves to the same directory. Both name /repo/.git.
			const files = { [`${cwd}/.git`]: MemoryFileSystem.directory(), "/alias": MemoryFileSystem.symlink(cwd) };
			const spelled = yield* addWith(`/alias\n/alias/.git\ntrue\n`, files);
			assert.isTrue(Exit.isSuccess(spelled.exit));
			assert.isTrue(spelled.added);
			// A caller's GIT_WORK_TREE in the platform's spelling matches git's root in its own.
			const named = yield* addWith(`/alias\n/store.git\ntrue\n`, files, { GIT_WORK_TREE: cwd });
			assert.isTrue(Exit.isSuccess(named.exit));
			// A spelling that resolves nowhere still refuses: an unresolvable side matches nothing.
			const missing = yield* addWith(`/nowhere\n/nowhere/.git\ntrue\n`, files);
			assert.strictEqual(refusedKind(missing.exit), "refused");
		}),
	);

	it.effect("an inherited GIT_DIR + GIT_WORK_TREE pair counts as the caller's: a bare dotfiles repository runs", () =>
		Effect.gen(function* () {
			// No .git anywhere: the repository is /store.git, the work tree cwd, both from the process environment.
			const empty = { "/work": MemoryFileSystem.directory(), [cwd]: MemoryFileSystem.directory() };
			const answer = `${cwd}\n/store.git\ntrue\n`;
			const pair = { GIT_DIR: "/store.git", GIT_WORK_TREE: cwd };
			const inherited = yield* addWith(answer, empty, {}, pair);
			assert.isTrue(Exit.isSuccess(inherited.exit));
			assert.isTrue(inherited.added);
			// GIT_DIR alone, inherited: cwd itself is admitted as the root, as for a run option.
			const gitDirOnly = yield* addWith(answer, empty, {}, { GIT_DIR: "/store.git" });
			assert.isTrue(Exit.isSuccess(gitDirOnly.exit));
			// Inherited but moved: a GIT_WORK_TREE naming another directory than git's root is refused.
			const elsewhere = yield* addWith(answer, empty, {}, { GIT_DIR: "/store.git", GIT_WORK_TREE: "/work" });
			assert.strictEqual(refusedKind(elsewhere.exit), "refused");
			// Control: the same answer with nothing inherited has no .git to vouch for the root, and is refused.
			const none = yield* addWith(answer, empty);
			assert.strictEqual(refusedKind(none.exit), "refused");
			assert.isFalse(none.added);
		}),
	);

	/** The spawns with their environments, the discovery reads answered as `discover` does. */
	const discoverWithEnv =
		(
			seen: Array<{ readonly args: ReadonlyArray<string>; readonly env: Readonly<Record<string, string | undefined>> }>,
			config: string,
			gitmodules = "",
		) =>
		(args: ReadonlyArray<string>, env: Readonly<Record<string, string | undefined>>) => {
			seen.push({ args, env });
			return discover([], config, gitmodules)(args);
		};

	/** The `GIT_CONFIG_COUNT` entries an environment carries, as `[index, key, value]`. */
	const countEntries = (env: Readonly<Record<string, string | undefined>>) =>
		Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? "0") }, (_, index) => [
			index,
			env[`GIT_CONFIG_KEY_${index}`],
			env[`GIT_CONFIG_VALUE_${index}`],
		]);

	it.effect("a driver or submodule name holding = is overridden through GIT_CONFIG_COUNT, never as -c", () =>
		Effect.gen(function* () {
			const seen: Array<{
				readonly args: ReadonlyArray<string>;
				readonly env: Readonly<Record<string, string | undefined>>;
			}> = [];
			yield* run(
				untrusted(call((git) => git.revParse(cwd, "HEAD"))),
				discoverWithEnv(seen, `local\0filter.a=b.clean\nevil\0`, `submodule.c=d.path\nsub\0`),
			);
			const member = seen.find(({ args }) => args.includes("--verify"));
			assert.isDefined(member);
			const applied = overrides(member?.args ?? []);
			assert.isUndefined(applied.find((pair) => pair.startsWith("filter.a") || pair.startsWith("submodule.c")));
			assert.include(applied, "core.fsmonitor=false");
			assert.deepStrictEqual(countEntries(member?.env ?? {}), [
				[0, "filter.a=b.clean", ""],
				[1, "filter.a=b.smudge", ""],
				[2, "filter.a=b.process", ""],
				[3, "filter.a=b.required", "false"],
				[4, "submodule.c=d.update", "checkout"],
				[5, "submodule.c=d.ignore", "dirty"],
			]);
			// The discovery reads run under the fixed overrides alone.
			for (const { env } of seen.filter((entry) => entry !== member)) assert.isUndefined(env.GIT_CONFIG_COUNT);
		}),
	);

	it.effect("the mode's entries go after a caller's own GIT_CONFIG_COUNT and config, never over them", () =>
		Effect.gen(function* () {
			const seen: Array<{
				readonly args: ReadonlyArray<string>;
				readonly env: Readonly<Record<string, string | undefined>>;
			}> = [];
			yield* run(
				Git.withRunOptions(untrusted(call((git) => git.revParse(cwd, "HEAD"))), {
					env: { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.extraHeader", GIT_CONFIG_VALUE_0: "x" },
					config: { "user.name": "me" },
				}),
				discoverWithEnv(seen, `local\0submodule.c=d.url\nx\0`),
			);
			const member = seen.find(({ args }) => args.includes("--verify"));
			assert.deepStrictEqual(countEntries(member?.env ?? {}), [
				[0, "http.extraHeader", "x"],
				[1, "user.name", "me"],
				[2, "submodule.c=d.update", "checkout"],
				[3, "submodule.c=d.ignore", "dirty"],
			]);
		}),
	);

	it.effect("under ignoreRepositoryEnv the caller's config is dropped and the mode's entries still apply", () =>
		Effect.gen(function* () {
			const seen: Array<{
				readonly args: ReadonlyArray<string>;
				readonly env: Readonly<Record<string, string | undefined>>;
			}> = [];
			yield* run(
				Git.withRunOptions(untrusted(call((git) => git.repoRoot(cwd, { ignoreRepositoryEnv: true }))), {
					config: { "user.name": "me" },
				}),
				discoverWithEnv(seen, `local\0submodule.c=d.url\nx\0`),
			);
			const member = seen.at(-1);
			assert.deepStrictEqual(member?.args.slice(-1), ["--show-toplevel"]);
			assert.deepStrictEqual(countEntries(member?.env ?? {}), [
				[0, "submodule.c=d.update", "checkout"],
				[1, "submodule.c=d.ignore", "dirty"],
			]);
			// The rest of the repository environment is still removed.
			assert.isTrue("GIT_DIR" in (member?.env ?? {}));
			assert.isUndefined(member?.env.GIT_DIR);
		}),
	);

	it.effect("a failed discovery read fails the call closed", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const error = yield* Effect.flip(
				run(untrusted(call((git) => git.revParse(cwd, "HEAD"))), (args) => {
					seen.push(args);
					return args.includes("--list") ? { exit: 128, stderr: "fatal: bad config line 1\n" } : discover([])(args);
				}),
			);
			assert.instanceOf(error, GitCommandError);
			assert.include(error.args.join(" "), "config --list --includes --show-scope -z");
			assert.isUndefined(seen.find((args) => args.includes("--verify")));
		}),
	);

	it.effect("the persisted argv of a failure is the member's own, without the overrides", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(untrusted(call((git) => git.mergeFastForward(cwd, "x"))), (args) =>
					args.includes("--ff-only") ? { exit: 128, stderr: "fatal: something else\n" } : discover([])(args),
				),
			);
			assert.instanceOf(error, GitCommandError);
			assert.deepStrictEqual(error.args, ["merge", "--ff-only", "--no-edit", "x", "--"]);
		}),
	);

	type Seen = Array<{
		readonly args: ReadonlyArray<string>;
		readonly env: Readonly<Record<string, string | undefined>>;
	}>;

	/** The member's own spawn: the last one whose argv, past its `-c` pairs, starts with `subcommand`. */
	const memberSpawn = (seen: Seen, subcommand: string) =>
		seen.findLast(({ args }) => args[overrides(args).length * 2] === subcommand);

	const SUBMODULE_CONFIG = `local\0submodule.docs.url\nx\0local\0filter.evil.clean\nevil\0`;

	it.effect("a mutating member gets the write set: the read set without the submodule ignore pins", () =>
		Effect.gen(function* () {
			const reads: Seen = [];
			yield* run(untrusted(call((git) => git.revParse(cwd, "HEAD"))), discoverWithEnv(reads, SUBMODULE_CONFIG));
			const writes: Seen = [];
			yield* run(untrusted(call((git) => git.add(cwd, ["f"]))), discoverWithEnv(writes, SUBMODULE_CONFIG));
			const read = overrides(memberSpawn(reads, "rev-parse")?.args ?? []);
			const write = overrides(memberSpawn(writes, "add")?.args ?? []);
			assert.includeMembers(read, ["diff.ignoreSubmodules=dirty", "submodule.docs.ignore=dirty"]);
			assert.notInclude(write, "diff.ignoreSubmodules=dirty");
			assert.notInclude(write, "submodule.docs.ignore=dirty");
			// Everything else is shared: the fixed pins and the repository filter's neutral values.
			assert.deepStrictEqual(
				write,
				read.filter((pair) => !pair.includes("ignoreSubmodules") && !pair.endsWith(".ignore=dirty")),
			);
			assert.includeMembers(write, [...FIXED, "filter.evil.clean=", "filter.evil.required=false"]);
		}),
	);

	it.effect("one reuse scope serves a read and a write from one discovery, each with its own set", () =>
		Effect.gen(function* () {
			const seen: Seen = [];
			yield* run(
				Git.withRunOptions(
					Effect.flatMap(Git, (git) =>
						Effect.andThen(git.revParse(cwd, "HEAD"), git.add(cwd, ["f"])).pipe(
							Effect.andThen(git.revParse(cwd, "HEAD")),
						),
					),
					{ untrusted: { reuse: "scope" } },
				),
				discoverWithEnv(seen, SUBMODULE_CONFIG),
			);
			const listings = seen.filter(({ args }) => args.includes("--list"));
			// One discovery for the read and the write after it; the write clears the cache, so the last read re-reads.
			assert.strictEqual(listings.length, 2);
			const spawns = seen.filter(({ args }) => ["rev-parse", "add"].includes(args[overrides(args).length * 2] ?? ""));
			const own = spawns.filter(({ args }) => !args.includes("--show-toplevel"));
			assert.deepStrictEqual(
				own.map(({ args }) => [
					args[overrides(args).length * 2],
					overrides(args).includes("diff.ignoreSubmodules=dirty"),
				]),
				[
					["rev-parse", true],
					["add", false],
					["rev-parse", true],
				],
			);
		}),
	);

	it.effect("a repository-set uploadpack or receivepack is overridden by the subcommand's own flag", () =>
		Effect.gen(function* () {
			const programs = `local\0remote.origin.uploadpack\nevil\0local\0remote.origin.receivepack\nevil\0`;
			const fetches: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(fetches, programs));
			const fetch = memberSpawn(fetches, "fetch")?.args ?? [];
			assert.deepStrictEqual(fetch.slice(overrides(fetch).length * 2, overrides(fetch).length * 2 + 2), [
				"fetch",
				"--upload-pack=git-upload-pack",
			]);
			// No `-c` for either: git keeps the first value it reads, so one would only add a warning.
			assert.isUndefined(overrides(fetch).find((pair) => pair.startsWith("remote.")));
			const pushes: Seen = [];
			yield* run(untrusted(call((git) => git.push(cwd, { remote: "origin" }))), discoverWithEnv(pushes, programs));
			assert.include(memberSpawn(pushes, "push")?.args ?? [], "--receive-pack=git-receive-pack");
			// A key the user's own config also sets already runs the user's program (read first): no flag.
			const userToo: Seen = [];
			yield* run(
				untrusted(call((git) => git.fetch(cwd, { ref: "main" }))),
				discoverWithEnv(userToo, `global\0remote.origin.uploadpack\nmine\0${programs}`),
			);
			assert.notInclude(memberSpawn(userToo, "fetch")?.args ?? [], "--upload-pack=git-upload-pack");
			// Control: off the mode, the argv is the constructor's.
			const off: Seen = [];
			yield* run(
				call((git) => git.fetch(cwd, { ref: "main" })),
				discoverWithEnv(off, programs),
			);
			assert.notInclude(memberSpawn(off, "fetch")?.args ?? [], "--upload-pack=git-upload-pack");
		}),
	);

	it.effect("a repository-set core.gitProxy is neutralised with an empty GIT_PROXY_COMMAND, a caller's own kept", () =>
		Effect.gen(function* () {
			const proxy = `local\0core.gitproxy\nevil\0`;
			const seen: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(seen, proxy));
			assert.strictEqual(memberSpawn(seen, "fetch")?.env.GIT_PROXY_COMMAND, "");
			const kept: Seen = [];
			yield* run(
				Git.withRunOptions(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), {
					env: { GIT_PROXY_COMMAND: "/usr/bin/my-proxy" },
				}),
				discoverWithEnv(kept, proxy),
			);
			assert.strictEqual(memberSpawn(kept, "fetch")?.env.GIT_PROXY_COMMAND, "/usr/bin/my-proxy");
			// Control: no repository gitProxy, no variable.
			const none: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(none, ""));
			assert.isFalse("GIT_PROXY_COMMAND" in (memberSpawn(none, "fetch")?.env ?? {}));
		}),
	);

	it.effect("a fetch or pull with no recursion choice gets --no-recurse-submodules; an explicit choice stands", () =>
		Effect.gen(function* () {
			const argvOf = (seen: Seen, subcommand: string) => {
				const args = memberSpawn(seen, subcommand)?.args ?? [];
				return args.slice(overrides(args).length * 2);
			};
			const fetches: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(fetches, ""));
			assert.deepStrictEqual(argvOf(fetches, "fetch"), ["fetch", "--no-recurse-submodules", "origin", "main"]);
			const pulls: Seen = [];
			yield* run(untrusted(call((git) => git.pull(cwd))), discoverWithEnv(pulls, ""));
			assert.deepStrictEqual(argvOf(pulls, "pull"), ["pull", "--no-recurse-submodules", "origin"]);
			// The other fetch members reach the same default through the spawn, not their own options.
			const unshallow: Seen = [];
			yield* run(untrusted(call((git) => git.fetchUnshallow(cwd))), discoverWithEnv(unshallow, ""));
			assert.include(argvOf(unshallow, "fetch"), "--no-recurse-submodules");
			const chosen: Seen = [];
			yield* run(
				untrusted(call((git) => git.fetch(cwd, { ref: "main", recurseSubmodules: "on-demand" }))),
				discoverWithEnv(chosen, ""),
			);
			assert.deepStrictEqual(argvOf(chosen, "fetch"), ["fetch", "--recurse-submodules=on-demand", "origin", "main"]);
			// Control: off the mode, no flag is added and git's own default applies.
			const off: Seen = [];
			yield* run(
				call((git) => git.fetch(cwd, { ref: "main" })),
				discoverWithEnv(off, ""),
			);
			assert.deepStrictEqual(argvOf(off, "fetch"), ["fetch", "origin", "main"]);
		}),
	);

	it.effect("core.alternateRefsCommand is pinned on every spawn: the user's value, or true", () =>
		Effect.gen(function* () {
			const repository = `local\0core.alternaterefscommand\n/evil.sh\0`;
			const seen: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(seen, repository));
			assert.include(overrides(memberSpawn(seen, "fetch")?.args ?? []), "core.alternateRefsCommand=true");
			const user: Seen = [];
			yield* run(
				untrusted(call((git) => git.fetch(cwd, { ref: "main" }))),
				discoverWithEnv(user, `global\0core.alternaterefscommand\nmine\0${repository}`),
			);
			assert.include(overrides(memberSpawn(user, "fetch")?.args ?? []), "core.alternateRefsCommand=mine");
			// Set or not, it is pinned: an alternate's own config, or one git reads later, could name it too.
			const none: Seen = [];
			yield* run(untrusted(call((git) => git.fetch(cwd, { ref: "main" }))), discoverWithEnv(none, ""));
			assert.include(overrides(memberSpawn(none, "fetch")?.args ?? []), "core.alternateRefsCommand=true");
		}),
	);

	it("is sticky across nested scopes, and unset merges as a union", () => {
		assert.isTrue(mergeRunOptions({ untrusted: true }, { untrusted: false }).untrusted);
		assert.isTrue(mergeRunOptions({}, { untrusted: true }).untrusted);
		assert.isFalse("untrusted" in mergeRunOptions({ untrusted: false }, {}));
		assert.deepStrictEqual(mergeRunOptions({ unset: ["A", "B"] }, { unset: ["B", "C"] }).unset, ["A", "B", "C"]);
		assert.isFalse("unset" in mergeRunOptions({}, {}));
	});
});

describe("transport defaults on the members that take a remote address", () => {
	type Seen = Array<{
		readonly args: ReadonlyArray<string>;
		readonly env: Readonly<Record<string, string | undefined>>;
	}>;

	const record =
		(seen: Seen) =>
		(args: ReadonlyArray<string>, env: Readonly<Record<string, string | undefined>>): ScriptResult => {
			seen.push({ args, env });
			return { stdout: "" };
		};

	const entries = (env: Readonly<Record<string, string | undefined>>) =>
		Array.from({ length: Number(env.GIT_CONFIG_COUNT ?? "0") }, (_, index) => [
			env[`GIT_CONFIG_KEY_${index}`],
			env[`GIT_CONFIG_VALUE_${index}`],
		]);

	const PINNED = [
		["protocol.ext.allow", "never"],
		["protocol.fd.allow", "never"],
	];

	const members: ReadonlyArray<readonly [string, (git: GitShape) => Effect.Effect<unknown, unknown>]> = [
		["clone", (git) => git.clone(cwd, { url: "https://h/r.git", directory: "r" })],
		["submoduleAdd", (git) => git.submoduleAdd(cwd, { url: "https://h/r.git", path: "r" })],
		["submoduleUpdate", (git) => git.submoduleUpdate(cwd)],
		["remoteAdd", (git) => git.remoteAdd(cwd, "o", "https://h/r.git")],
		["lsRemote", (git) => git.lsRemote(cwd, "https://h/r.git")],
		["remoteHead", (git) => git.remoteHead(cwd, "https://h/r.git")],
		["fetch", (git) => git.fetch(cwd, { ref: "main", remote: "https://h/r.git" })],
		["fetchRefspecs", (git) => git.fetchRefspecs(cwd, { refspecs: ["main"] })],
		["fetchUnshallow", (git) => git.fetchUnshallow(cwd)],
	];

	it.effect("each pins ext and fd to never, untrusted mode or not", () =>
		Effect.gen(function* () {
			for (const [name, member] of members) {
				const seen: Seen = [];
				yield* Effect.exit(run(call(member), record(seen)));
				const own = seen.at(-1);
				assert.deepStrictEqual(entries(own?.env ?? {}), PINNED, name);
			}
		}),
	);

	it.effect("a caller's run-option config lands after the pins, so its own entry for either key wins", () =>
		Effect.gen(function* () {
			const seen: Seen = [];
			yield* run(
				Git.withRunOptions(
					call((git) => git.lsRemote(cwd, "ext::sh -c x")),
					{
						config: { "protocol.ext.allow": "always", "user.name": "me" },
					},
				),
				record(seen),
			);
			// One entry per key: the caller's value replaces the pin's in place, and it is still after nothing it loses to.
			assert.deepStrictEqual(entries(seen.at(-1)?.env ?? {}), [
				["protocol.ext.allow", "always"],
				["protocol.fd.allow", "never"],
				["user.name", "me"],
			]);
			// A differently spelled key is a second entry, after the pin, so git still reads the caller's last.
			const spelled: Seen = [];
			yield* run(
				Git.withRunOptions(
					call((git) => git.lsRemote(cwd, "ext::sh -c x")),
					{
						config: { "Protocol.Ext.Allow": "always" },
					},
				),
				record(spelled),
			);
			assert.deepStrictEqual(entries(spelled.at(-1)?.env ?? {}), [...PINNED, ["Protocol.Ext.Allow", "always"]]);
		}),
	);

	it.effect("control: a member that takes no remote address carries no pin", () =>
		Effect.gen(function* () {
			for (const member of <ReadonlyArray<(git: GitShape) => Effect.Effect<unknown, unknown>>>[
				(git) => git.status(cwd),
				(git) => git.push(cwd, { remote: "origin" }),
				(git) => git.pull(cwd, { ref: "main" }),
			]) {
				const seen: Seen = [];
				yield* Effect.exit(run(call(member), record(seen)));
				assert.deepStrictEqual(entries(seen.at(-1)?.env ?? {}), []);
			}
		}),
	);
});
