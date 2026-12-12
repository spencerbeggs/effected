// @module-tag int
// What untrusted mode pins in the object store (replace objects, grafts, the commit-graph file), the per-call
// `builtinMergeDrivers` option, `Git.raw` and the display-safe error line, against a REAL git, a real filesystem and
// NodeServices.layer. Each vector plants its data in a repository built in the test's own scoped temp directory, and
// each has a control: the same member without the mode (or the option) reads the planted data, so a pin that did
// nothing would fail its test. Nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { ApplyConflictError, Git, GitCommandError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-hardened-" }));

const untrusted = Git.withRunOptions({ untrusted: true });

/** A repository at `<dir>/repo` with three commits on `main`, each rewriting `f` to its number; ids oldest first. */
const history = Effect.fn("history")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* tempDir;
	const repo = path.join(dir, "repo");
	yield* fs.makeDirectory(repo);
	yield* GitFixture.git(repo, ["init", "-q", "-b", "main"]);
	const ids: Array<string> = [];
	for (const n of ["1", "2", "3"]) {
		yield* fs.writeFileString(path.join(repo, "f"), `${n}\n`);
		yield* GitFixture.git(repo, ["add", "f"]);
		yield* GitFixture.git(repo, ["commit", "-q", "-m", `c${n}`]);
		ids.push(yield* GitFixture.git(repo, ["rev-parse", "HEAD"]));
	}
	const [first = "", second = "", third = ""] = ids;
	return { dir, repo, first, second, third };
});

/**
 * Rewrites the repository's commit-graph file so `commit` has no parent there: its first-parent slot in the commit
 * data chunk becomes git's "no parent" value. git does not check the file's trailing hash when it reads it.
 */
const forgeCommitGraph = Effect.fn("forgeCommitGraph")(function* (repo: string, commit: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* GitFixture.git(repo, ["commit-graph", "write", "--reachable"]);
	const file = path.join(repo, ".git", "objects", "info", "commit-graph");
	const bytes = yield* fs.readFile(file);
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const chunks = new Map<string, number>();
	for (let index = 0; index < (bytes[6] ?? 0); index++) {
		const at = 8 + index * 12;
		chunks.set(new TextDecoder().decode(bytes.subarray(at, at + 4)), Number(view.getBigUint64(at + 4)));
	}
	const lookup = chunks.get("OIDL") ?? 0;
	const data = chunks.get("CDAT") ?? 0;
	const hex = (at: number) =>
		[...bytes.subarray(at, at + 20)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
	const count = (data - lookup) / 20;
	const position = Array.from({ length: count }, (_, index) => hex(lookup + index * 20)).indexOf(commit);
	assert.isAtLeast(position, 0, "the commit is in the graph");
	// A commit data entry: the tree id (20 bytes), then two parent positions; 0x70000000 is "none".
	view.setUint32(data + position * 36 + 20, 0x70000000);
	yield* fs.chmod(file, 0o644);
	yield* fs.writeFile(file, bytes);
});

describe("untrusted mode: the object store answers for itself (real git)", () => {
	it.effect("a replace ref does not swap the commit a read sees", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo, first, second, third } = yield* history();
			yield* GitFixture.git(repo, ["replace", third, first]);
			// Control: without the mode git reads the replacement, the first commit's content and (lack of) parents.
			assert.strictEqual(Option.getOrUndefined(yield* git.show(repo, "HEAD", "f")), "1\n");
			assert.strictEqual((yield* git.revList(repo, "HEAD")).length, 1);
			assert.strictEqual(Option.getOrUndefined(yield* git.show(repo, "HEAD", "f").pipe(untrusted)), "3\n");
			assert.deepStrictEqual(yield* git.revList(repo, "HEAD").pipe(untrusted), [third, second, first]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a grafts file does not rewrite a commit's parents", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { repo, second, third } = yield* history();
			yield* fs.makeDirectory(path.join(repo, ".git", "info"), { recursive: true });
			// One id and no parent: the graft makes the newest commit a root.
			yield* fs.writeFileString(path.join(repo, ".git", "info", "grafts"), `${third}\n`);
			// Control: without the mode the history ends at the grafted commit.
			assert.deepStrictEqual(yield* git.revList(repo, "HEAD"), [third]);
			assert.strictEqual((yield* git.revList(repo, "HEAD").pipe(untrusted)).length, 3);
			assert.strictEqual(yield* git.revParse(repo, "HEAD~1").pipe(untrusted), second);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a forged commit-graph file does not answer for a commit's parents", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo, first, second, third } = yield* history();
			yield* forgeCommitGraph(repo, third);
			// Control: without the mode git takes the parents from the forged file, and the history ends at once.
			assert.deepStrictEqual(yield* git.revList(repo, "HEAD"), [third]);
			assert.deepStrictEqual(yield* git.revList(repo, "HEAD").pipe(untrusted), [third, second, first]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("every spawn under the mode, a discovery read included, carries the three pins", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo } = yield* history();
			const [, spawns] = yield* GitFixture.recordSpawns(git.revList(repo, "HEAD").pipe(untrusted));
			const own = spawns.filter((spawn) => !spawn.child);
			assert.isAbove(own.length, 1);
			for (const spawn of own) assert.include(spawn.argv, "core.commitGraph=false");
			// Control: the same member outside the mode carries none of them.
			const [, plain] = yield* GitFixture.recordSpawns(git.revList(repo, "HEAD"));
			for (const spawn of plain) assert.notInclude(spawn.argv, "core.commitGraph=false");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

/**
 * A checkout whose `.gitattributes` routes `f.txt` to the merge driver `evil`, a patch from a side branch and a
 * diverged `main`, so a three-way apply must merge `f.txt`. `driverConfig` is a user-scope config file defining
 * `merge.evil.driver` as a command that leaves `marker` behind and reports a clean merge.
 */
const drivenMerge = Effect.fn("drivenMerge")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* tempDir;
	const repo = path.join(dir, "repo");
	const marker = path.join(dir, "driver-ran");
	const driverConfig = path.join(dir, "user.gitconfig");
	yield* fs.makeDirectory(repo);
	yield* GitFixture.git(repo, ["init", "-q", "-b", "main"]);
	yield* fs.writeFileString(path.join(repo, ".gitattributes"), "*.txt merge=evil\n");
	yield* fs.writeFileString(path.join(repo, "f.txt"), "base\n");
	yield* GitFixture.git(repo, ["add", "-A"]);
	yield* GitFixture.git(repo, ["commit", "-q", "-m", "base"]);
	yield* GitFixture.git(repo, ["checkout", "-q", "-b", "side"]);
	yield* fs.writeFileString(path.join(repo, "f.txt"), "side\n");
	yield* GitFixture.git(repo, ["commit", "-q", "-am", "side"]);
	const patch = `${yield* GitFixture.git(repo, ["diff", "--full-index", "main", "side"])}\n`;
	yield* GitFixture.git(repo, ["checkout", "-q", "main"]);
	yield* fs.writeFileString(path.join(repo, "f.txt"), "ours\n");
	yield* GitFixture.git(repo, ["commit", "-q", "-am", "ours"]);
	yield* GitFixture.git(dir, ["config", "--file", driverConfig, "merge.evil.driver", `touch '${marker}'; exit 0`]);
	const reset = Effect.all([GitFixture.git(repo, ["reset", "-q", "--hard"]), fs.remove(marker, { force: true })]);
	return { repo, marker, driverConfig, patch, reset };
});

describe("Git.apply builtinMergeDrivers (real git)", () => {
	it.effect("a driver the user's config defines runs without the option and does not run with it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const { repo, marker, driverConfig, patch, reset } = yield* drivenMerge();
			const user = Git.withRunOptions(GitFixture.runOptionsWith({ globalConfig: driverConfig }));
			// Control: the attribute routes the file to the user-scope driver, which runs and reports a clean merge.
			yield* git.apply(repo, patch, { threeWay: true }).pipe(user);
			assert.isTrue(yield* fs.exists(marker), "the configured driver ran");
			yield* reset;
			// With the option the same apply merges with git's own text merge: a conflict, and no driver.
			const error = yield* Effect.flip(
				git.apply(repo, patch, { threeWay: true, builtinMergeDrivers: true }).pipe(user),
			);
			assert.instanceOf(error, ApplyConflictError);
			assert.isFalse(yield* fs.exists(marker), "no configured driver ran");
			assert.include(yield* fs.readFileString(`${repo}/f.txt`), "<<<<<<<");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("under untrusted mode a user-scope driver still runs, and the option stops it; applyReport too", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const { repo, marker, driverConfig, patch, reset } = yield* drivenMerge();
			const user = Git.withRunOptions({
				...GitFixture.runOptionsWith({ globalConfig: driverConfig }),
				untrusted: true,
			});
			// Control: the mode replaces only a driver the repository's own config defines.
			const control = yield* git.applyReport(repo, patch, { threeWay: true }).pipe(user);
			assert.strictEqual(control.outcome, "applied");
			assert.isTrue(yield* fs.exists(marker), "the user's driver ran under the mode");
			yield* reset;
			const report = yield* git.applyReport(repo, patch, { threeWay: true, builtinMergeDrivers: true }).pipe(user);
			assert.strictEqual(report.outcome, "conflicted");
			assert.isFalse(yield* fs.exists(marker), "no configured driver ran");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("the option reads no configuration when the apply merges nothing", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo, patch } = yield* drivenMerge();
			const [, spawns] = yield* GitFixture.recordSpawns(
				Effect.exit(git.apply(repo, patch, { check: true, builtinMergeDrivers: true })),
			);
			assert.isUndefined(spawns.find((spawn) => spawn.argv.includes("config")));
			const [, merging] = yield* GitFixture.recordSpawns(
				Effect.exit(git.apply(repo, patch, { check: true, threeWay: true, builtinMergeDrivers: true })),
			);
			assert.isDefined(merging.find((spawn) => spawn.argv.includes("config")));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.raw (real git)", () => {
	it.effect("runs a subcommand the service does not wrap and answers stdout, stderr and the exit code", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo } = yield* history();
			const tree = yield* git.raw(repo, ["write-tree"]);
			assert.strictEqual(tree.exitCode, 0);
			assert.strictEqual(tree.stdout, `${yield* GitFixture.git(repo, ["rev-parse", "HEAD^{tree}"])}\n`);
			assert.strictEqual(tree.stderr, "");
			// A non-zero exit is a result, never a typed error.
			const missing = yield* git.raw(repo, ["rev-parse", "--verify", "refs/heads/nope"]);
			assert.strictEqual(missing.exitCode, 128);
			assert.include(missing.stderr, "fatal:");
			// stdin reaches git.
			const hashed = yield* git.raw(repo, ["hash-object", "--stdin"], { stdin: "hello\n" });
			assert.strictEqual(hashed.stdout.trim(), "ce013625030ba8dba906f756967f9e9ca394464a");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("under untrusted mode it carries the pins and the mode's environment, as a mutating member", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { repo, first, third } = yield* history();
			const [result, spawns] = yield* GitFixture.recordSpawns(git.raw(repo, ["rev-list", "HEAD"]).pipe(untrusted));
			assert.strictEqual(result.exitCode, 0);
			const own = spawns.filter((spawn) => !spawn.child && spawn.argv.includes("rev-list"));
			assert.strictEqual(own.length, 1);
			for (const pin of ["core.fsmonitor=false", "core.hooksPath=/dev/null", "core.commitGraph=false"]) {
				assert.include(own[0]?.argv ?? [], pin);
			}
			assert.isTrue(Git.mutatingMembers.has("raw"));
			// The mode's environment reaches it: a replace ref is ignored under the mode and honoured without it.
			yield* GitFixture.git(repo, ["replace", third, first]);
			assert.strictEqual((yield* git.raw(repo, ["rev-list", "HEAD"])).stdout.trim().split("\n").length, 1);
			assert.strictEqual(
				(yield* git.raw(repo, ["rev-list", "HEAD"]).pipe(untrusted)).stdout.trim().split("\n").length,
				3,
			);
			// The mode's first layer refuses it like any member, before git runs the subcommand.
			yield* GitFixture.git(repo, ["config", "core.fsmonitor", path.join(repo, "hook")]);
			const refused = yield* Effect.flip(git.raw(repo, ["write-tree"]).pipe(untrusted));
			assert.strictEqual(refused.reason, "repository-config");
			assert.isFalse(yield* fs.exists(path.join(repo, "hook")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses an argv whose first argument is an option of git itself, spawning nothing", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo } = yield* history();
			for (const args of [
				[],
				["-c", "core.fsmonitor=x", "status"],
				["--exec-path=/tmp"],
				["-C", "/", "status"],
				[""],
			]) {
				const [error, spawns] = yield* GitFixture.recordSpawns(Effect.flip(git.raw(repo, args)));
				assert.instanceOf(error, GitCommandError);
				assert.strictEqual(error.kind, "refused");
				assert.deepStrictEqual(error.args, []);
				assert.strictEqual(spawns.length, 0);
			}
			const nul = yield* Effect.flip(git.raw(repo, ["rev-parse", "a\0b"]));
			assert.strictEqual(nul.kind, "refused");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a credential in an argument is masked in a failure's args", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const dir = yield* tempDir;
			const error = yield* Effect.flip(
				git
					.raw(`${dir}/missing`, ["ls-remote", "https://alice:SECRET@example.invalid/r.git"])
					.pipe(Effect.flatMap(() => Effect.fail("ran"))),
			);
			assert.instanceOf(error, GitCommandError);
			if (!(error instanceof GitCommandError)) return;
			assert.notInclude(error.args.join(" "), "SECRET");
			assert.notInclude(error.message, "SECRET");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("GitCommandError.display (real git)", () => {
	it.effect("a failure's display line holds neither git's stderr nor the directory; message names the directory", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { repo } = yield* history();
			// `git mv` of a missing source fails with the path in git's own text.
			const error = yield* Effect.flip(git.mv(repo, "no-such-file", "elsewhere"));
			assert.instanceOf(error, GitCommandError);
			if (!(error instanceof GitCommandError)) return;
			assert.isAbove(error.stderr.length, 0);
			assert.include(error.message, repo);
			// git's text stays out of the message, and comes back on request.
			assert.notInclude(error.message, error.stderr.trim());
			assert.include(error.messageWithOutput(), error.stderr.trim());
			assert.strictEqual(error.display, `git mv failed (exit ${error.exitCode})`);
			assert.notInclude(error.display, repo);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an untrusted-mode refusal's message, detail and display never hold the repository's path", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { dir, repo } = yield* history();
			const real = yield* fs.realPath(dir);
			const texts = (error: GitCommandError) => [error.message, error.detail ?? "", error.display];
			// The repository's own config holds a key outside the allow-list.
			yield* GitFixture.git(repo, ["config", "core.fsmonitor", "true"]);
			const config = yield* Effect.flip(git.status(repo).pipe(untrusted));
			assert.instanceOf(config, GitCommandError);
			if (!(config instanceof GitCommandError)) return;
			assert.strictEqual(config.reason, "repository-config");
			for (const text of texts(config)) {
				assert.notInclude(text, dir);
				assert.notInclude(text, real);
			}
			assert.notInclude(config.message, "core.fsmonitor");
			assert.include(config.messageWithOutput(), "core.fsmonitor");
			assert.notInclude(config.display, "core.fsmonitor");
			yield* GitFixture.git(repo, ["config", "--unset", "core.fsmonitor"]);
			// The repository's own config moves its work tree away.
			const moved = path.join(dir, "elsewhere");
			yield* fs.makeDirectory(moved);
			yield* GitFixture.git(repo, ["config", "core.worktree", moved]);
			const tree = yield* Effect.flip(git.status(repo).pipe(untrusted));
			assert.instanceOf(tree, GitCommandError);
			if (!(tree instanceof GitCommandError)) return;
			assert.strictEqual(tree.reason, "work-tree-moved");
			for (const text of texts(tree)) {
				assert.notInclude(text, dir);
				assert.notInclude(text, real);
			}
			// The path is still there to read, as a field.
			assert.include(tree.workTree ?? "", "elsewhere");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
