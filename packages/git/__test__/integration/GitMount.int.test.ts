// @module-tag int
// The members okfit's `bundles mount` builds on, against a REAL git binary, a
// real filesystem and local bare repositories, through
// @effect/platform-node's NodeServices.layer. Unit coverage, including the
// access-refusal rows git cannot be made to print offline, lives in
// ../GitMount.test.ts.
//
// One library repository (a bare `lib.git` with two commits on `main`) is
// built once in beforeAll and is read-only to every test; each test clones or
// builds what it writes into its own fresh directory under the suite's
// mkdtemp root, removed in afterAll. The suite passes under
// `--sequence.shuffle`.
//
// Every refusal fixture is local: a missing path over file://, a closed
// loopback port over http and ssh, and a loopback http server answering 401.
// Nothing here reaches the public network.

import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import type { GitShape } from "../../src/Git.js";
import { Git, GitCommandError, UnknownRefError } from "../../src/Git.js";
import { runCollected } from "../../src/internal/run.js";

// Every git spawn in this file runs with SUITE_ENV, handed to the spawn and
// never written to `process.env`. The config scopes point at /dev/null so a
// developer's global config (a credential helper, an `ssh.variant`) cannot
// change an answer. GIT_ALLOW_PROTOCOL admits the file transport, which git
// refuses for a submodule clone by default (see the protocol.file.allow
// gotcha), and the http and ssh transports the refusal fixtures use.
const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file:http:ssh",
	GIT_AUTHOR_NAME: "Git Mount",
	GIT_AUTHOR_EMAIL: "git-mount@example.com",
	GIT_COMMITTER_NAME: "Git Mount",
	GIT_COMMITTER_EMAIL: "git-mount@example.com",
} as const;

const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

const withGit = <A, E>(
	f: (git: GitShape) => Effect.Effect<A, E, Git | NodeServices.NodeServices | ChildProcessSpawner.ChildProcessSpawner>,
) => Effect.flatMap(Git, f).pipe(Effect.provide(TestLayer));

/** One raw fixture `git` run; dies loudly when git fails, so setup never passes as a test. */
const raw = (cwd: string, args: ReadonlyArray<string>) =>
	runCollected(
		ChildProcess.setCwd(
			ChildProcess.make("git", ["-c", "commit.gpgsign=false", ...args], {
				env: { LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
				extendEnv: true,
			}),
			cwd,
		),
	).pipe(
		Effect.orDie,
		Effect.flatMap((result) =>
			result.exitCode === 0
				? Effect.succeed(result.stdout)
				: Effect.die(new Error(`fixture: git ${args.join(" ")} in ${cwd} (exit ${result.exitCode}): ${result.stderr}`)),
		),
		Effect.provide(NodeServices.layer),
	);

const exists = (path: string) =>
	Effect.promise(() =>
		stat(path).then(
			() => true,
			() => false,
		),
	);

/** A loopback port nothing listens on: bound, then released. */
const closedPort = () =>
	new Promise<number>((resolve) => {
		const server = createNetServer();
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			server.close(() => resolve(port));
		});
	});

let root: string;
let bare: string;
let bareUrl: string;
let counter = 0;
/** A fresh, empty directory for one test. */
const fresh = (label: string) =>
	Effect.promise(async () => {
		const dir = join(root, `${label}-${++counter}`);
		await mkdir(dir, { recursive: true });
		return dir;
	});

beforeAll(async () => {
	root = await mkdtemp(join(tmpdir(), "effected-git-mount-"));
	const source = join(root, "source");
	bare = join(root, "lib.git");
	bareUrl = `file://${bare}`;
	await mkdir(join(source, "a"), { recursive: true });
	await mkdir(join(source, "c"), { recursive: true });
	await mkdir(join(source, "d"), { recursive: true });
	await writeFile(join(source, "d", "f"), "d\n");
	await writeFile(join(source, "a", "f"), "a\n");
	await writeFile(join(source, "c", "f"), "c\n");
	await writeFile(join(source, "top"), "top\n");
	await Effect.runPromise(
		Effect.gen(function* () {
			yield* raw(source, ["-c", "init.defaultBranch=main", "init"]);
			yield* raw(source, ["add", "-A"]);
			yield* raw(source, ["commit", "-m", "one"]);
			yield* Effect.promise(() => writeFile(join(source, "a", "g"), "g\n"));
			yield* raw(source, ["add", "-A"]);
			yield* raw(source, ["commit", "-m", "two"]);
			yield* raw(root, ["clone", "--bare", "--", source, bare]);
			// A partial clone over file:// needs the serving side to allow filters.
			yield* raw(bare, ["config", "uploadpack.allowFilter", "true"]);
		}),
	);
}, 60_000);

afterAll(async () => {
	if (root) await rm(root, { recursive: true, force: true });
});

describe("clone", () => {
	it.effect("a shallow, sparse, filtered clone of one branch", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("clone");
			yield* withGit((git) =>
				git.clone(dir, { url: bareUrl, directory: "r", depth: 1, branch: "main", sparse: true, filter: "blob:none" }),
			);
			const checkout = join(dir, "r");
			assert.isTrue(yield* withGit((git) => git.isShallow(checkout)));
			// --sparse checks out the top level only.
			assert.isTrue(yield* exists(join(checkout, "top")));
			assert.isFalse(yield* exists(join(checkout, "a", "f")));
			const state = yield* withGit((git) => git.sparseCheckoutList(checkout));
			assert.isTrue(state.enabled);
			assert.isTrue(state.cone);
			assert.deepStrictEqual(state.patterns, []);
		}),
	);

	it.effect("noCheckout leaves the working tree empty", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("nocheckout");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r", noCheckout: true }));
			assert.isTrue(yield* exists(join(dir, "r", ".git")));
			assert.isFalse(yield* exists(join(dir, "r", "top")));
		}),
	);

	it.effect("a branch the remote lacks is an UnknownRefError", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("nobranch");
			const error = yield* Effect.flip(withGit((git) => git.clone(dir, { url: bare, directory: "r", branch: "nob" })));
			assert.instanceOf(error, UnknownRefError);
			assert.strictEqual(error.ref, "nob");
		}),
	);

	it.effect("a non-empty destination is a failure with no access refusal", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("occupied");
			yield* Effect.promise(async () => {
				await mkdir(join(dir, "r"));
				await writeFile(join(dir, "r", "x"), "x\n");
			});
			const error = yield* Effect.flip(withGit((git) => git.clone(dir, { url: bare, directory: "r" })));
			assert.instanceOf(error, GitCommandError);
			assert.isUndefined(error.access);
		}),
	);
});

describe("access refusal (offline fixtures)", () => {
	it.effect("a missing repository over file:// is not-found, on clone, fetch, lsRemote and submoduleAdd", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("missing");
			const missing = `file://${join(root, "nope.git")}`;
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const checkout = join(dir, "r");
			const failures = [
				yield* Effect.flip(withGit((git) => git.clone(dir, { url: missing, directory: "m" }))),
				yield* Effect.flip(withGit((git) => git.fetch(checkout, { remote: missing, ref: "main" }))),
				yield* Effect.flip(withGit((git) => git.lsRemote(checkout, missing))),
				yield* Effect.flip(withGit((git) => git.submoduleAdd(checkout, { url: missing, path: "m" }))),
			];
			for (const error of failures) {
				assert.instanceOf(error, GitCommandError);
				assert.strictEqual(error.access, "not-found", error.message);
			}
		}),
	);

	it.effect("a closed port over http is unreachable", () =>
		Effect.gen(function* () {
			const port = yield* Effect.promise(closedPort);
			const dir = yield* fresh("http-closed");
			const error = yield* Effect.flip(withGit((git) => git.lsRemote(dir, `http://127.0.0.1:${port}/x.git`)));
			assert.instanceOf(error, GitCommandError);
			assert.strictEqual(error.access, "unreachable", error.message);
		}),
	);

	it.effect("a closed port over ssh is unreachable, under the pinned BatchMode", () =>
		Effect.gen(function* () {
			const port = yield* Effect.promise(closedPort);
			const dir = yield* fresh("ssh-closed");
			const error = yield* Effect.flip(
				withGit((git) => git.clone(dir, { url: `ssh://git@127.0.0.1:${port}/x.git`, directory: "r" })),
			);
			assert.instanceOf(error, GitCommandError);
			assert.strictEqual(error.access, "unreachable", error.message);
		}),
	);

	/** A loopback http server answering every request with `status`, for the length of `use`. */
	const withLoopback = <A, E>(status: number, use: (port: number) => Effect.Effect<A, E>) =>
		Effect.acquireUseRelease(
			Effect.promise(
				() =>
					new Promise<{ readonly close: () => Promise<void>; readonly port: number }>((resolve) => {
						const server = createHttpServer((_request, response) => {
							response.writeHead(status, status === 401 ? { "WWW-Authenticate": 'Basic realm="mount"' } : {});
							response.end();
						});
						server.listen(0, "127.0.0.1", () => {
							const address = server.address();
							resolve({
								port: typeof address === "object" && address !== null ? address.port : 0,
								close: () => new Promise((done) => server.close(() => done())),
							});
						});
					}),
			),
			({ port }) => use(port),
			({ close }) => Effect.promise(close),
		);

	it.live("a loopback 401 is authentication, answered at once because the prompt is off", () =>
		withLoopback(401, (port) =>
			Effect.gen(function* () {
				const dir = yield* fresh("http-401");
				const error = yield* Effect.flip(
					withGit((git) => git.clone(dir, { url: `http://127.0.0.1:${port}/x.git`, directory: "r" })),
				);
				assert.instanceOf(error, GitCommandError);
				assert.include(error.stderr, "terminal prompts disabled");
				assert.strictEqual(error.access, "authentication");
			}),
		),
	);

	it.live("a loopback 403 is authentication too, and a 500 carries no access", () =>
		Effect.gen(function* () {
			const forbidden = yield* withLoopback(403, (port) =>
				Effect.gen(function* () {
					const dir = yield* fresh("http-403");
					return yield* Effect.flip(
						withGit((git) => git.clone(dir, { url: `http://127.0.0.1:${port}/x.git`, directory: "r" })),
					);
				}),
			);
			assert.instanceOf(forbidden, GitCommandError);
			assert.include(forbidden.stderr, "The requested URL returned error: 403");
			assert.strictEqual(forbidden.access, "authentication");
			// Control: the same server answering 500 is a plain failure.
			const broken = yield* withLoopback(500, (port) =>
				Effect.gen(function* () {
					const dir = yield* fresh("http-500");
					return yield* Effect.flip(
						withGit((git) => git.clone(dir, { url: `http://127.0.0.1:${port}/x.git`, directory: "r" })),
					);
				}),
			);
			assert.instanceOf(broken, GitCommandError);
			assert.include(broken.stderr, "returned error: 500");
			assert.isUndefined(broken.access);
		}),
	);
});

describe("aheadBehind", () => {
	it.effect("counts a local commit against the remote branch, in a shallow clone too", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("ahead");
			yield* withGit((git) => git.clone(dir, { url: bareUrl, directory: "r", depth: 1 }));
			const checkout = join(dir, "r");
			yield* raw(checkout, ["commit", "--allow-empty", "-m", "local"]);
			const counts = yield* withGit((git) => git.aheadBehind(checkout, "HEAD", "origin/main"));
			assert.deepStrictEqual([counts.ahead, counts.behind], [1, 0]);
			const reversed = yield* withGit((git) => git.aheadBehind(checkout, "origin/main", "HEAD"));
			assert.deepStrictEqual([reversed.ahead, reversed.behind], [0, 1]);
		}),
	);

	it.effect("an unknown ref is an UnknownRefError with the range label", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("unknown");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const error = yield* Effect.flip(withGit((git) => git.aheadBehind(join(dir, "r"), "HEAD", "nope")));
			assert.instanceOf(error, UnknownRefError);
			assert.strictEqual(error.ref, "HEAD...nope");
		}),
	);
});

describe("info/exclude", () => {
	it.effect("adds once in a plain clone, and git honours the pattern", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("exclude");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const checkout = join(dir, "r");
			yield* Effect.promise(() => writeFile(join(checkout, "scratch.log"), "x\n"));
			assert.isTrue(yield* withGit((git) => git.infoExcludeAdd(checkout, "*.log")));
			assert.isFalse(yield* withGit((git) => git.infoExcludeAdd(checkout, "*.log")));
			assert.deepStrictEqual(yield* withGit((git) => git.infoExcludeList(checkout)), ["*.log"]);
			const status = yield* withGit((git) => git.status(checkout));
			assert.isFalse(status.some((entry) => entry.path === "scratch.log"));
		}),
	);

	it.effect("in a linked worktree, writes the common directory's file", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("worktree");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "main" }));
			const main = join(dir, "main");
			const linked = join(dir, "linked");
			yield* raw(main, ["worktree", "add", "--detach", linked]);
			assert.isTrue(yield* withGit((git) => git.infoExcludeAdd(linked, "wt-only/")));
			const shared = yield* Effect.promise(() => readFile(join(main, ".git", "info", "exclude"), "utf8"));
			assert.isTrue(shared.endsWith("wt-only/\n"));
			assert.deepStrictEqual(yield* withGit((git) => git.infoExcludeList(main)), ["wt-only/"]);
		}),
	);

	it.effect("in a submodule, writes under the superproject's .git/modules", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("submodule");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "super" }));
			const superproject = join(dir, "super");
			yield* withGit((git) => git.submoduleAdd(superproject, { url: bareUrl, path: "vendor/lib", name: "lib" }));
			assert.isTrue(yield* withGit((git) => git.infoExcludeAdd(join(superproject, "vendor", "lib"), "sub-only/")));
			const file = yield* Effect.promise(() =>
				readFile(join(superproject, ".git", "modules", "lib", "info", "exclude"), "utf8"),
			);
			assert.isTrue(file.endsWith("sub-only/\n"));
			// The superproject's own file is untouched.
			assert.notInclude(yield* withGit((git) => git.infoExcludeList(superproject)), "sub-only/");
		}),
	);
});

describe("submoduleAdd options", () => {
	it.effect("records the branch under the given name", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("subadd");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "super" }));
			const superproject = join(dir, "super");
			yield* withGit((git) =>
				git.submoduleAdd(superproject, { url: bareUrl, path: "vendor/docs", branch: "main", name: "docs" }),
			);
			const gitmodules = yield* Effect.promise(() => readFile(join(superproject, ".gitmodules"), "utf8"));
			assert.include(gitmodules, '[submodule "docs"]');
			assert.include(gitmodules, "branch = main");
			assert.isTrue(yield* exists(join(superproject, ".git", "modules", "docs")));
		}),
	);
});

describe("sparse checkout", () => {
	it.effect("reads core.sparseCheckoutCone as git does: a bare key and yes are cone mode, an empty value is not", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("conebool");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const checkout = join(dir, "r");
			yield* withGit((git) => git.sparseCheckoutSet(checkout, ["a"], { cone: true }));
			// `sparse-checkout set` writes the key into the worktree config (probed, git 2.56).
			const file = join(checkout, ".git", "config.worktree");
			const written = yield* Effect.promise(() => readFile(file, "utf8"));
			assert.match(written, /^\s*sparseCheckoutCone = true$/m);
			for (const [line, cone] of [
				["sparseCheckoutCone", true],
				["sparseCheckoutCone = yes", true],
				["sparseCheckoutCone =", false],
			] as const) {
				yield* Effect.promise(() => writeFile(file, written.replace(/^\s*sparseCheckoutCone = true$/m, `\t${line}`)));
				const state = yield* withGit((git) => git.sparseCheckoutList(checkout));
				assert.strictEqual(state.cone, cone, line);
			}
		}),
	);

	it.effect("off is the disabled state", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("notsparse");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const state = yield* withGit((git) => git.sparseCheckoutList(join(dir, "r")));
			assert.deepStrictEqual([state.enabled, state.cone, state.patterns], [false, false, []]);
		}),
	);

	it.effect("set reports a modified file and an untracked directory it left behind; list reads both modes", () =>
		Effect.gen(function* () {
			const dir = yield* fresh("leftbehind");
			yield* withGit((git) => git.clone(dir, { url: bare, directory: "r" }));
			const checkout = join(dir, "r");
			const clean = yield* withGit((git) => git.sparseCheckoutSet(checkout, ["a", "c", "d"], { cone: true }));
			assert.deepStrictEqual([clean.leftBehind, clean.untrackedDirectories], [[], []]);
			yield* Effect.promise(async () => {
				await writeFile(join(checkout, "c", "f"), "edited\n");
				// git warns only for a directory LEAVING the cone that it would otherwise remove,
				// so the untracked file sits in d/, which holds no left-behind file.
				await writeFile(join(checkout, "d", "new"), "new\n");
			});
			const narrowed = yield* withGit((git) => git.sparseCheckoutSet(checkout, ["a"], { cone: true }));
			assert.deepStrictEqual(narrowed.leftBehind, ["c/f"]);
			assert.deepStrictEqual(narrowed.untrackedDirectories, ["d/"]);
			const cone = yield* withGit((git) => git.sparseCheckoutList(checkout));
			assert.deepStrictEqual([cone.enabled, cone.cone, cone.patterns], [true, true, ["a"]]);
			yield* withGit((git) => git.sparseCheckoutSet(checkout, ["/a/"], { cone: false }));
			const patterns = yield* withGit((git) => git.sparseCheckoutList(checkout));
			assert.deepStrictEqual([patterns.enabled, patterns.cone, patterns.patterns], [true, false, ["/a/"]]);
		}),
	);
});
