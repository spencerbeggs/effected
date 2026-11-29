import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { ConfigProvider, Effect, Layer, Option, Path } from "effect";
import type { GitShape } from "../src/Git.js";
import {
	DirtyWorktreeError,
	FastForwardRefusedError,
	Git,
	GitCommandError,
	NotARepositoryError,
	UnknownRefError,
	WorkTreeState,
	WorkTreeUpstream,
} from "../src/Git.js";
import { mergeRunOptions } from "../src/GitRunOptions.js";
import type { ScriptResult } from "./fixtures.js";
import { scripted } from "./fixtures.js";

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

const run = <A, E, R>(
	program: Effect.Effect<A, E, R>,
	byArgs: (args: ReadonlyArray<string>, env: Readonly<Record<string, string | undefined>>) => ScriptResult,
) =>
	program.pipe(
		Effect.provide(Git.layer),
		Effect.provide(scripted((args, env) => (isSshProbe(args) ? { exit: 1 } : byArgs(args, env)))),
		Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord({}))),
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
		).pipe(Effect.provide(Layer.mergeAll(MemoryFileSystem.layerWith(files), Path.layer)));

	const gitlink = (stage = 0) => ({ stdout: `160000 ${SHA} ${stage}\tvendor/docs\0` });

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
				["ls-files", "--stage", "-z", "--", "vendor/docs"],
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

	const untrusted = <A, E, R>(effect: Effect.Effect<A, E, R>) => Git.withRunOptions(effect, { untrusted: true });

	/** The spawns, with the discovery reads answered from `config` and `gitmodules`. */
	const discover =
		(seen: Array<ReadonlyArray<string>>, config = CONFIG, gitmodules = "") =>
		(args: ReadonlyArray<string>) => {
			seen.push(args);
			const rest = args.slice(args.findIndex((arg) => !arg.startsWith("-c") && !arg.includes("=")));
			if (rest[0] === "config" && rest[1] === "--list") return { stdout: config };
			if (rest[0] === "rev-parse" && rest[1] === "--show-toplevel") return { stdout: `${cwd}\n` };
			if (rest[0] === "config" && rest[1] === "--file") return gitmodules === "" ? { exit: 1 } : { stdout: gitmodules };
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
		"log.showSignature=false",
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
			assert.deepStrictEqual(applied.slice(0, 4), FIXED);
			assert.sameMembers(applied.slice(4), [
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
				[4, "submodule.c=d.ignore", "dirty"],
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
				[2, "submodule.c=d.ignore", "dirty"],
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
			assert.deepStrictEqual(countEntries(member?.env ?? {}), [[0, "submodule.c=d.ignore", "dirty"]]);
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
			assert.include(error.args.join(" "), "config --list --show-scope -z");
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

	it("is sticky across nested scopes, and unset merges as a union", () => {
		assert.isTrue(mergeRunOptions({ untrusted: true }, { untrusted: false }).untrusted);
		assert.isTrue(mergeRunOptions({}, { untrusted: true }).untrusted);
		assert.isFalse("untrusted" in mergeRunOptions({ untrusted: false }, {}));
		assert.deepStrictEqual(mergeRunOptions({ unset: ["A", "B"] }, { unset: ["B", "C"] }).unset, ["A", "B", "C"]);
		assert.isFalse("unset" in mergeRunOptions({}, {}));
	});
});
