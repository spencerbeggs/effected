// @module-tag int
// okfit's round-4 asks against a REAL git, a real filesystem and local repositories, through
// @effect/platform-node's NodeServices.layer: the platform resolved by `Git.layer` (no per-call provide under
// untrusted mode), the missing `config.worktree`, index flags and ignored files, `gitDir`, cone-mode canonical
// patterns, `core.alternateRefsCommand` under the mode, and `GitCommandError.refusal`.
//
// Every marker test pairs the mode (marker ABSENT) with a control (marker PRESENT): a vector with no control would
// pass whether or not the mode did anything. Fixtures are built once in beforeAll under one mkdtemp root and removed
// in afterAll; nothing reaches the network. Setup uses execFileSync with SUITE_ENV, never process.env.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { vi } from "vitest";
import type { WorkTreeState } from "../../src/Git.js";
import { Git, GitCommandError, NotARepositoryError } from "../../src/Git.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_AUTHOR_NAME: "Read Surface",
	GIT_AUTHOR_EMAIL: "read-surface@example.com",
	GIT_COMMITTER_NAME: "Read Surface",
	GIT_COMMITTER_EMAIL: "read-surface@example.com",
} as const;

// The shape okfit runs: one app layer at the edge, the run options installed program-wide.
// The second layer on its own: these suites plant one hostile key per vector, which the first layer (the allow-list)
// refuses outright; the internal reference switches that layer off so each override is shown against real git. The
// first layer's own coverage is GitUntrustedInventory.test.ts and integration/GitUntrustedConfig.int.test.ts.
// protocol.file.allow=always is the user's own allowance of the local transport, which untrusted mode's
// GIT_PROTOCOL_FROM_USER=0 otherwise refuses.
const TestLayer = Layer.mergeAll(
	Git.layer,
	Git.layerRunOptions({ env: SUITE_ENV, unset: ["GIT_ALLOW_PROTOCOL"], config: { "protocol.file.allow": "always" } }),
).pipe(Layer.provideMerge(NodeServices.layer));

let root: string;
const raw = (cwd: string, args: ReadonlyArray<string>) =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	});

/** A script that appends `name` to `marker` and exits 0, printing nothing. */
const markerScript = (marker: string, name: string) => {
	const file = join(root, `${name}.sh`);
	writeFileSync(file, `#!/bin/sh\necho ${name} >> '${marker}'\nexit 0\n`);
	chmodSync(file, 0o755);
	return file;
};

const repo = (name: string, files: Readonly<Record<string, string>> = { "f.txt": "f\n" }) => {
	const dir = join(root, name);
	mkdirSync(dir, { recursive: true });
	raw(dir, ["init", "-q"]);
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(dir, path, ".."), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	raw(dir, ["add", "-A"]);
	raw(dir, ["commit", "-qm", "one"]);
	return dir;
};

const markers: Record<string, string> = {};
const repos: Record<string, string> = {};

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "effected-git-read-surface-")));
	markers.fsmonitor = join(root, "fsmonitor.marker");
	repos.fsmonitor = repo("fsmonitor");
	raw(repos.fsmonitor, ["config", "core.fsmonitor", markerScript(markers.fsmonitor, "fsmonitor")]);

	repos.index = repo("index", { ".gitignore": "*.log\nbuild/\n", "a.txt": "a\n", "b.txt": "b\n", "c.txt": "c\n" });
	raw(repos.index, ["update-index", "--skip-worktree", "a.txt"]);
	raw(repos.index, ["update-index", "--assume-unchanged", "b.txt"]);
	writeFileSync(join(repos.index, "x.log"), "x\n");
	mkdirSync(join(repos.index, "build"));
	writeFileSync(join(repos.index, "build", "out.js"), "o\n");
	writeFileSync(join(repos.index, "untracked.txt"), "u\n");

	repos.worktreeConfig = repo("worktree-config");
	raw(repos.worktreeConfig, ["config", "extensions.worktreeConfig", "true"]);

	repos.main = repo("main");
	raw(repos.main, ["worktree", "add", "-q", join(root, "linked")]);

	repos.sparse = repo("sparse", { "docs/a.md": "a\n", "src/b.ts": "b\n", "zed/c": "c\n", "top.txt": "t\n" });
	raw(repos.sparse, ["sparse-checkout", "set", "--cone", "zed/", "docs", "src"]);

	// core.alternateRefsCommand: a fetch into a repository with an alternates file runs it.
	markers.alternate = join(root, "alternate.marker");
	repos.upstream = repo("upstream");
	raw(root, ["clone", "-q", repos.upstream, join(root, "alternate-source")]);
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("untrusted mode with the platform resolved by Git.layer", () => {
	it.effect("workTreeState needs no per-call provide, and the planted fsmonitor does not run", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			// The member's R is never: this line does not compile if workTreeState needs FileSystem or Path again.
			const read: Effect.Effect<WorkTreeState, unknown, never> = git.workTreeState(repos.fsmonitor);
			rmSync(markers.fsmonitor, { force: true });
			const state = yield* Git.withRunOptions(read, { untrusted: true });
			assert.isFalse(existsSync(markers.fsmonitor), "the mode let the fsmonitor run");
			assert.strictEqual(state.branch, "main");
			// Control: off the mode the same read runs the repository's fsmonitor.
			yield* read;
			assert.isTrue(existsSync(markers.fsmonitor), "the fixture's fsmonitor never fires");
			rmSync(markers.fsmonitor, { force: true });
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect(
		"the hazard the remarks warn of: a context captured outside the scope, re-provided, turns the mode off",
		() =>
			Effect.gen(function* () {
				const git = yield* Git;
				// okfit's spelling: captured at startup (it carries the layer's run options), provided per call.
				const captured = yield* Effect.context<never>();
				rmSync(markers.fsmonitor, { force: true });
				yield* Git.withRunOptions(git.workTreeState(repos.fsmonitor).pipe(Effect.provide(captured)), {
					untrusted: true,
				});
				assert.isTrue(existsSync(markers.fsmonitor), "re-providing the captured context should replace the scope");
				rmSync(markers.fsmonitor, { force: true });
			}).pipe(Effect.provide(TestLayer)),
	);
});

describe("configList", () => {
	it.effect("worktree scope with extensions.worktreeConfig and no config.worktree is the empty list", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			assert.deepStrictEqual(yield* git.configList(repos.worktreeConfig, { scope: "worktree" }), []);
			// Control: raw git refuses the same read, so the empty answer is the degrade, not a quiet git.
			assert.throws(() => raw(repos.worktreeConfig, ["config", "--worktree", "--list", "-z"]));
			// Once the file exists, the scope reads normally.
			raw(repos.worktreeConfig, ["config", "--worktree", "core.sparseCheckout", "false"]);
			const entries = yield* git.configList(repos.worktreeConfig, { scope: "worktree" });
			assert.deepStrictEqual(
				entries.map((entry) => entry.key),
				["core.sparsecheckout"],
			);
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("index flags and ignored files", () => {
	it.effect("lsFiles reports skip-worktree and assume-unchanged per entry", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const entries = yield* git.lsFiles(repos.index);
			assert.deepStrictEqual(
				entries.map((entry) => [entry.path, entry.skipWorktree, entry.assumeUnchanged]),
				[
					[".gitignore", false, false],
					["a.txt", true, false],
					["b.txt", false, true],
					["c.txt", false, false],
				],
			);
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("ignoredFiles lists what untrackedFiles leaves out, a wholly ignored directory once on request", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			assert.sameMembers([...(yield* git.ignoredFiles(repos.index))], ["build/out.js", "x.log"]);
			assert.sameMembers([...(yield* git.ignoredFiles(repos.index, { directory: true }))], ["build/", "x.log"]);
			assert.deepStrictEqual(yield* git.untrackedFiles(repos.index), ["untracked.txt"]);
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("gitDir", () => {
	it.effect("equals commonDir in the main worktree and names the worktree's own directory in a linked one", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const main = yield* git.gitDir(join(repos.main, "."));
			assert.strictEqual(main, join(repos.main, ".git"));
			assert.strictEqual(main, yield* git.commonDir(repos.main));
			const linked = yield* git.gitDir(join(root, "linked"));
			assert.strictEqual(linked, join(repos.main, ".git", "worktrees", "linked"));
			assert.notStrictEqual(linked, yield* git.commonDir(join(root, "linked")));
			const outside = yield* Effect.flip(git.gitDir(root));
			assert.instanceOf(outside, NotARepositoryError);
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("remoteUrl", () => {
	it.effect("applies insteadOf by default, and asWritten answers the first configured value with no rewrite", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const dir = repo("remote-url");
			raw(dir, ["config", "url.https://rewritten.example/.insteadOf", "gh:"]);
			raw(dir, ["config", "remote.origin.url", "gh:o/first"]);
			raw(dir, ["config", "--add", "remote.origin.url", "gh:o/second"]);
			// Control: git's own get-url rewrites and answers the first value.
			assert.strictEqual(raw(dir, ["remote", "get-url", "origin"]).trim(), "https://rewritten.example/o/first");
			assert.deepStrictEqual(yield* git.remoteUrl(dir), Option.some("https://rewritten.example/o/first"));
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { asWritten: true }), Option.some("gh:o/first"));
			raw(dir, ["config", "remote.Up.Per.url", "gh:o/up"]);
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { remote: "Up.Per", asWritten: true }), Option.some("gh:o/up"));
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { remote: "missing", asWritten: true }), Option.none());
			// An empty value clears every URL before it: get-url answers the first one after the last reset.
			raw(dir, ["config", "--add", "remote.origin.url", ""]);
			raw(dir, ["config", "--add", "remote.origin.url", "gh:o/third"]);
			assert.strictEqual(raw(dir, ["remote", "get-url", "origin"]).trim(), "https://rewritten.example/o/third");
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { asWritten: true }), Option.some("gh:o/third"));
			// A trailing reset, or a sole empty value, leaves no URL: get-url falls back to the remote's own name.
			raw(dir, ["config", "--add", "remote.origin.url", ""]);
			assert.strictEqual(raw(dir, ["remote", "get-url", "origin"]).trim(), "origin");
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { asWritten: true }), Option.none());
			raw(dir, ["config", "--unset-all", "remote.origin.url"]);
			raw(dir, ["config", "remote.origin.url", ""]);
			assert.strictEqual(raw(dir, ["remote", "get-url", "origin"]).trim(), "origin");
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { asWritten: true }), Option.none());
			assert.deepStrictEqual(yield* git.remoteUrl(dir, { remote: "missing" }), Option.none());
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("sparseCheckoutList", () => {
	it.effect("cone mode answers the canonical directory list", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const state = yield* git.sparseCheckoutList(repos.sparse);
			assert.isTrue(state.cone);
			assert.deepStrictEqual(state.patterns, ["docs", "src", "zed"]);
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("core.alternateRefsCommand", () => {
	const alternated = (label: string) => {
		const dir = join(root, `alternated-${label}`);
		raw(root, ["clone", "-q", repos.upstream, dir]);
		writeFileSync(
			join(dir, ".git", "objects", "info", "alternates"),
			`${join(root, "alternate-source", ".git", "objects")}\n`,
		);
		raw(dir, ["config", "core.alternateRefsCommand", markerScript(markers.alternate, `alternate-${label}`)]);
		raw(repos.upstream, ["commit", "-q", "--allow-empty", "-m", `next ${label}`]);
		return dir;
	};

	it.effect("a fetch under the mode does not run the repository's program; without it, it does", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			rmSync(markers.alternate, { force: true });
			yield* Git.withRunOptions(git.fetch(alternated("mode"), { ref: "main" }), { untrusted: true });
			assert.isFalse(existsSync(markers.alternate), "the mode let core.alternateRefsCommand run");
			yield* git.fetch(alternated("control"), { ref: "main" });
			assert.isTrue(existsSync(markers.alternate), "the fixture's alternateRefsCommand never fires");
			rmSync(markers.alternate, { force: true });
		}).pipe(Effect.provide(TestLayer)),
	);
});

describe("GitCommandError.refusal", () => {
	it.effect("names git's reason, not the transport trailer, for a remote that is not a repository", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const missing = join(root, "no-such-remote");
			const error = yield* Effect.flip(git.fetch(repos.main, { ref: "main", remote: missing }));
			assert.instanceOf(error, GitCommandError);
			assert.strictEqual(error.refusal, `fatal: '${missing}' does not appear to be a git repository`);
			assert.include(error.stderr, "fatal: Could not read from remote repository.");
		}).pipe(Effect.provide(TestLayer)),
	);
});
