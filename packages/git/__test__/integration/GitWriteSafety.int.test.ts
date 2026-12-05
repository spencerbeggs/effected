// @module-tag int
// The write-safe untrusted subset, the transport defaults, the in-progress
// operation and followState against a REAL git, a real filesystem and local
// repositories, through @effect/platform-node's NodeServices.layer.
//
// Every untrusted vector is a checkout whose own config (or hooks) makes a
// mutating member write a marker file: the marker is ABSENT under
// `untrusted: true` and, as the positive control, PRESENT when the same member
// runs without the mode. The filter tests add the other direction: a filter the
// USER's global config defines still applies on `add` under the mode.
//
// Fixtures are built once in beforeAll under one mkdtemp root (each test that
// writes gets its own fresh checkout) and removed in afterAll. Nothing reaches
// the network: the git:// origin is a closed loopback port. Setup uses
// execFileSync with SUITE_ENV, never process.env.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import { vi } from "vitest";
import type { GitShape } from "../../src/Git.js";
import {
	FollowStateFetched,
	FollowStateUnfetched,
	Git,
	GitCommandError,
	OperationInProgressError,
	UnknownRefError,
} from "../../src/Git.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

// No GIT_ALLOW_PROTOCOL: it would override the protocol.<name>.allow config the
// ext:: tests depend on, so it is removed from every spawn's inherited environment.
const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_AUTHOR_NAME: "Write Safety",
	GIT_AUTHOR_EMAIL: "write-safety@example.com",
	GIT_COMMITTER_NAME: "Write Safety",
	GIT_COMMITTER_EMAIL: "write-safety@example.com",
} as const;

// The second layer on its own: these suites plant one hostile key per vector, which the first layer (the allow-list)
// refuses outright; the internal reference switches that layer off so each override is shown against real git. The
// first layer's own coverage is GitUntrustedInventory.test.ts and integration/GitUntrustedConfig.int.test.ts.
// protocol.file.allow=always is the user's own allowance of the local transport, which untrusted mode's
// GIT_PROTOCOL_FROM_USER=0 otherwise refuses.
const TestLayer = Layer.mergeAll(
	Git.layer,
	Git.layerRunOptions({
		env: SUITE_ENV,
		unset: ["GIT_ALLOW_PROTOCOL", "GIT_PROXY_COMMAND"],
		config: { "protocol.file.allow": "always" },
	}),
).pipe(Layer.provideMerge(NodeServices.layer));

let root: string;
const raw = (cwd: string, args: ReadonlyArray<string>, extra: Readonly<Record<string, string>> = {}) =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV, ...extra },
		encoding: "utf8",
		// git's progress (a rebase's "Stopped at") goes to stderr; keep it out of the run's output.
		stdio: ["pipe", "pipe", "pipe"],
	});

/** A script that appends `name` to `marker`, then runs `then` (default: exit 0). As a filter it copies stdin first. */
const markerScript = (marker: string, name: string, then = "exit 0", filter = false) => {
	const file = join(root, `${name}.sh`);
	writeFileSync(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${filter ? "cat\n" : ""}${then}\n`);
	chmodSync(file, 0o755);
	return file;
};

/** What `TestLayer` provides beside `Git`: the platform, which the state-file reads need. */
type Provided = NodeServices.NodeServices;

const run = <A, E, R extends Provided>(f: (git: GitShape) => Effect.Effect<A, E, R>) =>
	Effect.flatMap(Git, f).pipe(Effect.provide(TestLayer));

/**
 * Runs `f` on a fresh checkout under the mode and on another without it, reporting whether each left the marker.
 * `prepare` builds the checkout (both get the same one) and answers its path.
 */
const twice = <A, E, R extends Provided>(
	marker: string,
	prepare: (label: string) => string,
	f: (git: GitShape, cwd: string) => Effect.Effect<A, E, R>,
) =>
	Effect.gen(function* () {
		const underModeCwd = prepare("mode");
		rmSync(marker, { force: true });
		const underModeExit = yield* Effect.exit(
			run((git) => Git.withRunOptions(f(git, underModeCwd), { untrusted: true })),
		);
		const underMode = existsSync(marker);
		const controlCwd = prepare("control");
		rmSync(marker, { force: true });
		const controlExit = yield* Effect.exit(run((git) => f(git, controlCwd)));
		const control = existsSync(marker);
		rmSync(marker, { force: true });
		return { underMode, control, underModeExit, controlExit };
	});

let counter = 0;
const markers: Record<string, string> = {};
const marker = (name: string) => {
	markers[name] = join(root, `${name}.marker`);
	return markers[name];
};

let lib: string;
let smudgeLib: string;
let tip: string;

/** A clone of `source` reset one commit back, so `origin/main` is a fast-forward away. */
const behindClone = (source: string, label: string) => {
	const dir = join(root, `${label}-${++counter}`);
	raw(root, ["clone", "-q", source, dir]);
	raw(dir, ["reset", "-q", "--hard", "HEAD~1"]);
	return dir;
};

/** A local bare repository whose `main` has two commits; the second adds what `second` holds. */
const twoCommitBare = (name: string, second: Readonly<Record<string, string>>) => {
	const work = join(root, `${name}-work`);
	mkdirSync(work, { recursive: true });
	raw(work, ["init", "-q"]);
	writeFileSync(join(work, "f.txt"), "one\n");
	raw(work, ["add", "-A"]);
	raw(work, ["commit", "-qm", "one"]);
	for (const [file, content] of Object.entries(second)) writeFileSync(join(work, file), content);
	raw(work, ["add", "-A"]);
	raw(work, ["commit", "-qm", "two"]);
	const bare = join(root, `${name}.git`);
	raw(root, ["clone", "-q", "--bare", work, bare]);
	return bare;
};

const closedPort = () =>
	new Promise<number>((resolve) => {
		const server = createNetServer();
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			server.close(() => resolve(port));
		});
	});

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-write-safety-"));
	lib = twoCommitBare("lib", { "f.txt": "two\n" });
	tip = raw(lib, ["rev-parse", "main"]).trim();
	// The second commit names a filter for g.txt in its own .gitattributes: the fast-forward's checkout smudges it.
	smudgeLib = twoCommitBare("smudge-lib", { ".gitattributes": "g.txt filter=evil\n", "g.txt": "g\n" });
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("untrusted mode on mutating members: each vector closed (marker absent), and firing without it", () => {
	it.effect("core.fsmonitor on fetch and mergeFastForward", () =>
		Effect.gen(function* () {
			const prepare = (label: string) => {
				const dir = behindClone(lib, `fsmonitor-${label}`);
				raw(dir, ["config", "core.fsmonitor", markerScript(marker("fsmonitor"), "fsmonitor")]);
				return dir;
			};
			for (const member of [
				(git: GitShape, cwd: string) => git.fetch(cwd, { ref: "main" }),
				(git: GitShape, cwd: string) => git.mergeFastForward(cwd, "origin/main"),
			]) {
				const { underMode, control, underModeExit } = yield* twice(
					markers.fsmonitor ?? marker("fsmonitor"),
					prepare,
					member,
				);
				assert.strictEqual(underModeExit._tag, "Success");
				assert.isFalse(underMode);
				assert.isTrue(control);
			}
		}),
	);

	it.effect("hooks: post-merge on mergeFastForward, reference-transaction on fetch and mergeFastForward", () =>
		Effect.gen(function* () {
			for (const [hook, member] of [
				["post-merge", (git: GitShape, cwd: string) => git.mergeFastForward(cwd, "origin/main")],
				["reference-transaction", (git: GitShape, cwd: string) => git.mergeFastForward(cwd, "origin/main")],
				["reference-transaction", (git: GitShape, cwd: string) => git.fetch(cwd, { ref: "main" })],
			] as const) {
				const file = marker(`hook-${hook}`);
				const prepare = (label: string) => {
					const dir = behindClone(lib, `hook-${label}`);
					writeFileSync(join(dir, ".git", "hooks", hook), `#!/bin/sh\necho ${hook} >> '${file}'\n`);
					chmodSync(join(dir, ".git", "hooks", hook), 0o755);
					return dir;
				};
				const { underMode, control, underModeExit } = yield* twice(file, prepare, member);
				assert.strictEqual(underModeExit._tag, "Success", hook);
				assert.isFalse(underMode, hook);
				assert.isTrue(control, hook);
			}
		}),
	);

	it.effect("remote.origin.uploadpack on fetch over the local transport", () =>
		Effect.gen(function* () {
			const file = marker("uploadpack");
			const prepare = (label: string) => {
				const dir = behindClone(lib, `uploadpack-${label}`);
				raw(dir, ["config", "remote.origin.uploadpack", markerScript(file, "uploadpack", 'exec git-upload-pack "$@"')]);
				return dir;
			};
			const { underMode, control, underModeExit, controlExit } = yield* twice(file, prepare, (git, cwd) =>
				git.fetch(cwd, { ref: "main" }),
			);
			// Pinned back to git's default, the fetch still works under the mode.
			assert.strictEqual(underModeExit._tag, "Success");
			assert.strictEqual(controlExit._tag, "Success");
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("core.gitProxy on fetch from a git:// origin", () =>
		Effect.gen(function* () {
			const port = yield* Effect.promise(closedPort);
			const file = marker("gitproxy");
			const prepare = (label: string) => {
				const dir = behindClone(lib, `gitproxy-${label}`);
				raw(dir, ["remote", "set-url", "origin", `git://127.0.0.1:${port}/x.git`]);
				raw(dir, ["config", "core.gitProxy", markerScript(file, "gitproxy", "exit 1")]);
				return dir;
			};
			const { underMode, control } = yield* twice(file, prepare, (git, cwd) => git.fetch(cwd, { ref: "main" }));
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("a repository-defined smudge filter, named by the incoming .gitattributes, on the fast-forward", () =>
		Effect.gen(function* () {
			const file = marker("smudge");
			const prepare = (label: string) => {
				const dir = behindClone(smudgeLib, `smudge-${label}`);
				raw(dir, ["config", "filter.evil.smudge", markerScript(file, "smudge", "exit 0", true)]);
				return dir;
			};
			const { underMode, control, underModeExit } = yield* twice(file, prepare, (git, cwd) =>
				git.mergeFastForward(cwd, "origin/main"),
			);
			assert.strictEqual(underModeExit._tag, "Success");
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("a repository-defined clean filter named a=b on add: the GIT_CONFIG_COUNT route reaches writes", () =>
		Effect.gen(function* () {
			const file = marker("equals-clean");
			const prepare = (label: string) => {
				const dir = behindClone(lib, `equals-${label}`);
				writeFileSync(join(dir, ".gitattributes"), "e.txt filter=a=b\n");
				writeFileSync(join(dir, "e.txt"), "e\n");
				raw(dir, ["config", "filter.a=b.clean", markerScript(file, "equals-clean", "exit 0", true)]);
				return dir;
			};
			const { underMode, control, underModeExit } = yield* twice(file, prepare, (git, cwd) => git.add(cwd, ["e.txt"]));
			assert.strictEqual(underModeExit._tag, "Success");
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);
});

describe("untrusted mode on submodules and a redirected work tree", () => {
	/**
	 * A superproject at commit A (submodule `sub` of `source` one commit behind its tip) whose `pinned` ref names
	 * commit B, the same superproject with `sub` at the tip. `sub`'s checkout sits at A's pin.
	 */
	const superproject = (source: string, label: string) => {
		const dir = join(root, `super-${label}-${++counter}`);
		mkdirSync(dir);
		raw(dir, ["init", "-q"]);
		raw(dir, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", source, "sub"]);
		raw(dir, ["commit", "-qm", "at the tip"]);
		raw(dir, ["tag", "pinned"]);
		const sub = join(dir, "sub");
		raw(sub, ["checkout", "-q", "--detach", "HEAD~1"]);
		raw(dir, ["add", "sub"]);
		raw(dir, ["commit", "-qm", "one behind"]);
		return { dir, sub };
	};

	it.effect("submodule.<name>.update = !cmd from the repository's config on submoduleUpdate", () =>
		Effect.gen(function* () {
			const file = marker("submodule-update");
			const prepare = (label: string) => {
				const { dir, sub } = superproject(lib, `update-${label}`);
				// The superproject records the tip again, so the update has a commit to move sub to.
				raw(sub, ["checkout", "-q", "--detach", tip]);
				raw(dir, ["add", "sub"]);
				raw(dir, ["commit", "-qm", "back to the tip"]);
				raw(sub, ["checkout", "-q", "--detach", "HEAD~1"]);
				raw(dir, ["config", "submodule.sub.update", `!${markerScript(file, "submodule-update")}`]);
				return dir;
			};
			const { underMode, control, underModeExit } = yield* twice(file, prepare, (git, cwd) => git.submoduleUpdate(cwd));
			assert.strictEqual(underModeExit._tag, "Success");
			assert.isFalse(underMode, "the mode let submodule.sub.update run its command");
			assert.isTrue(control, "the fixture's update command never fires");
		}),
	);

	it.effect("submodule.<name>.update pins keep a non-command value: none still skips the submodule", () =>
		Effect.gen(function* () {
			const { dir, sub } = superproject(lib, "update-none");
			raw(sub, ["checkout", "-q", "--detach", tip]);
			raw(dir, ["add", "sub"]);
			raw(dir, ["commit", "-qm", "back to the tip"]);
			raw(sub, ["checkout", "-q", "--detach", "HEAD~1"]);
			const behind = raw(sub, ["rev-parse", "HEAD"]).trim();
			raw(dir, ["config", "submodule.sub.update", "none"]);
			yield* run((git) => Git.withRunOptions(git.submoduleUpdate(dir), { untrusted: true }));
			assert.strictEqual(raw(sub, ["rev-parse", "HEAD"]).trim(), behind);
		}),
	);

	it.effect("submodule.recurse = true makes checkout run the submodule's own smudge filter", () =>
		Effect.gen(function* () {
			const file = marker("recurse-smudge");
			const prepare = (label: string) => {
				const { dir } = superproject(smudgeLib, `recurse-${label}`);
				raw(dir, ["config", "submodule.recurse", "true"]);
				// The submodule's own config, which the mode never reads, defines the filter its .gitattributes names.
				raw(join(dir, "sub"), ["config", "filter.evil.smudge", markerScript(file, "recurse-smudge", "exit 0", true)]);
				return dir;
			};
			const { underMode, control, underModeExit } = yield* twice(file, prepare, (git, cwd) =>
				git.checkout(cwd, "pinned", { detach: true }),
			);
			assert.strictEqual(underModeExit._tag, "Success");
			assert.isFalse(underMode, "the mode let checkout recurse into the submodule");
			assert.isTrue(control, "the fixture's recursion never smudges");
		}),
	);

	it.effect("core.worktree in the repository's config pointing elsewhere: refused, writing nothing there", () =>
		Effect.gen(function* () {
			const elsewhere = (label: string) => join(root, `elsewhere-${label}-${counter}`);
			const prepare = (label: string) => {
				const dir = behindClone(lib, `worktree-${label}`);
				const target = elsewhere(label);
				mkdirSync(target);
				// git reads core.worktree while it sets the repository up, before any -c pin could apply.
				writeFileSync(
					join(dir, ".git", "config"),
					`${readFileSync(join(dir, ".git", "config"), "utf8")}[core]\n\tworktree = ${target}\n`,
				);
				return { dir, target };
			};
			const underMode = prepare("mode");
			const refused = yield* Effect.flip(
				run((git) => Git.withRunOptions(git.checkout(underMode.dir, "HEAD", { force: true }), { untrusted: true })),
			);
			assert.instanceOf(refused, GitCommandError);
			assert.strictEqual(refused._tag === "GitCommandError" ? refused.kind : undefined, "refused");
			assert.strictEqual(refused._tag === "GitCommandError" ? refused.reason : undefined, "work-tree-moved");
			assert.isFalse(existsSync(join(underMode.target, "f.txt")), "the mode wrote outside the checkout");
			const control = prepare("control");
			yield* run((git) => git.checkout(control.dir, "HEAD", { force: true }));
			assert.isTrue(existsSync(join(control.target, "f.txt")), "the fixture's redirect never writes elsewhere");
		}),
	);

	it.effect(
		"core.worktree = ../.. moving the work tree to an ancestor of the directory: refused, writing nothing",
		() =>
			Effect.gen(function* () {
				const prepare = (label: string) => {
					const parent = join(root, `ancestor-${label}-${++counter}`);
					mkdirSync(parent);
					const dir = join(parent, "repo");
					raw(root, ["clone", "-q", lib, dir]);
					// Relative to the gitdir (parent/repo/.git), so the work tree becomes parent, which holds the directory.
					raw(dir, ["config", "core.worktree", "../.."]);
					return { dir, parent };
				};
				const underMode = prepare("mode");
				const refused = yield* Effect.flip(
					run((git) => Git.withRunOptions(git.checkout(underMode.dir, "HEAD", { force: true }), { untrusted: true })),
				);
				assert.instanceOf(refused, GitCommandError);
				assert.strictEqual(refused._tag === "GitCommandError" ? refused.kind : undefined, "refused");
				assert.strictEqual(refused._tag === "GitCommandError" ? refused.reason : undefined, "work-tree-moved");
				assert.isFalse(existsSync(join(underMode.parent, "f.txt")), "the mode wrote into the parent");
				// Reads are refused the same way: the read set would otherwise run in the parent's work tree.
				const read = yield* Effect.flip(
					run((git) => Git.withRunOptions(git.status(underMode.dir), { untrusted: true })),
				);
				assert.strictEqual(read._tag === "GitCommandError" ? read.kind : undefined, "refused");
				assert.strictEqual(read._tag === "GitCommandError" ? read.reason : undefined, "work-tree-moved");
				const control = prepare("control");
				yield* run((git) => git.checkout(control.dir, "HEAD", { force: true }));
				assert.isTrue(existsSync(join(control.parent, "f.txt")), "the fixture's redirect never writes into the parent");
			}),
	);

	it.effect("the work-tree check admits a subdirectory and a submodule checkout, whose gitdir sets core.worktree", () =>
		Effect.gen(function* () {
			const { dir, sub } = superproject(lib, "worktree-sub");
			assert.include(readFileSync(join(dir, ".git", "modules", "sub", "config"), "utf8"), "worktree =");
			mkdirSync(join(dir, "nested"));
			for (const cwd of [dir, join(dir, "nested"), sub]) {
				yield* run((git) => Git.withRunOptions(git.status(cwd), { untrusted: true }));
				yield* run((git) => Git.withRunOptions(git.add(cwd, ["."]), { untrusted: true }));
			}
		}),
	);

	it.effect("the work-tree check admits a linked worktree, whose .git is a gitfile into .git/worktrees/<name>", () =>
		Effect.gen(function* () {
			const dir = behindClone(lib, "linked");
			const linked = join(root, `linked-tree-${++counter}`);
			raw(dir, ["worktree", "add", "-q", "--detach", linked]);
			assert.include(readFileSync(join(linked, ".git"), "utf8"), "gitdir:");
			mkdirSync(join(linked, "nested"));
			writeFileSync(join(linked, "nested", "n.txt"), "n\n");
			for (const cwd of [linked, join(linked, "nested")]) {
				yield* run((git) => Git.withRunOptions(git.status(cwd), { untrusted: true }));
				yield* run((git) => Git.withRunOptions(git.add(cwd, ["."]), { untrusted: true }));
			}
			assert.include(raw(linked, ["diff", "--cached", "--name-only"]), "nested/n.txt");
		}),
	);
});

describe("untrusted mode keeps what a write needs", () => {
	it.effect(
		"a clean filter the user's global config defines still applies on add; a repository-only one does not",
		() =>
			Effect.gen(function* () {
				const global = join(root, "global-filters.gitconfig");
				writeFileSync(global, '[filter "up"]\n\tclean = tr a-z A-Z\n');
				const dir = behindClone(lib, "user-filter");
				writeFileSync(join(dir, ".gitattributes"), "u.txt filter=up\nd.txt filter=down\n");
				writeFileSync(join(dir, "u.txt"), "lower\n");
				writeFileSync(join(dir, "d.txt"), "lower\n");
				raw(dir, ["config", "filter.down.clean", "tr a-z A-Z"]);
				yield* run((git) =>
					Git.withRunOptions(git.add(dir, ["u.txt", "d.txt"]), { untrusted: true, env: { GIT_CONFIG_GLOBAL: global } }),
				);
				// The user's filter ran: the staged blob is the clean output.
				assert.strictEqual(raw(dir, ["show", ":u.txt"], { GIT_CONFIG_GLOBAL: global }), "LOWER\n");
				// The repository's own filter was emptied: the staged blob is the raw content.
				assert.strictEqual(raw(dir, ["show", ":d.txt"]), "lower\n");
				// Control: without the mode the repository's filter runs too.
				const control = behindClone(lib, "user-filter-control");
				writeFileSync(join(control, ".gitattributes"), "d.txt filter=down\n");
				writeFileSync(join(control, "d.txt"), "lower\n");
				raw(control, ["config", "filter.down.clean", "tr a-z A-Z"]);
				yield* run((git) => git.add(control, ["d.txt"]));
				assert.strictEqual(raw(control, ["show", ":d.txt"]), "LOWER\n");
			}),
	);
});

describe("ext:: and fd:: are never by default on the members that take a remote address", () => {
	/** A global config that admits ext::, as a user's own might. */
	const extAllowed = () => {
		const global = join(root, "ext-allowed.gitconfig");
		writeFileSync(global, '[protocol "ext"]\n\tallow = always\n');
		return global;
	};

	it.effect("clone with an ext:: URL is refused under a user config that allows it; a run-option opt-in runs it", () =>
		Effect.gen(function* () {
			const global = extAllowed();
			const file = marker("ext-clone");
			const url = `ext::sh -c touch% ${file}`;
			const dir = join(root, `ext-${++counter}`);
			mkdirSync(dir);
			const refused = yield* Effect.flip(
				run((git) =>
					Git.withRunOptions(git.clone(dir, { url, directory: "r" }), { env: { GIT_CONFIG_GLOBAL: global } }),
				),
			);
			assert.instanceOf(refused, GitCommandError);
			assert.include(refused.stderr, "transport 'ext' not allowed");
			assert.isFalse(existsSync(file));
			// Control: the caller's own config entry lands after the kit's pin, so it wins and the command runs.
			yield* Effect.exit(
				run((git) =>
					Git.withRunOptions(git.clone(dir, { url, directory: "r2" }), {
						env: { GIT_CONFIG_GLOBAL: global },
						config: { "protocol.ext.allow": "always" },
					}),
				),
			);
			assert.isTrue(existsSync(file));
		}),
	);

	it.effect("lsRemote with an ext:: URL: refused by default, run with the opt-in", () =>
		Effect.gen(function* () {
			const global = extAllowed();
			const file = marker("ext-ls-remote");
			const url = `ext::sh -c touch% ${file}`;
			const refused = yield* Effect.flip(
				run((git) => Git.withRunOptions(git.lsRemote(root, url), { env: { GIT_CONFIG_GLOBAL: global } })),
			);
			assert.instanceOf(refused, GitCommandError);
			assert.isFalse(existsSync(file));
			yield* Effect.exit(
				run((git) =>
					Git.withRunOptions(git.lsRemote(root, url), {
						env: { GIT_CONFIG_GLOBAL: global },
						config: { "protocol.ext.allow": "always" },
					}),
				),
			);
			assert.isTrue(existsSync(file));
		}),
	);

	it.effect("under untrusted mode the opt-in does not reopen it: the mode's own pin wins", () =>
		Effect.gen(function* () {
			const global = extAllowed();
			const file = marker("ext-untrusted");
			yield* Effect.exit(
				run((git) =>
					Git.withRunOptions(git.lsRemote(root, `ext::sh -c touch% ${file}`), {
						untrusted: true,
						env: { GIT_CONFIG_GLOBAL: global },
						config: { "protocol.ext.allow": "always" },
					}),
				),
			);
			assert.isFalse(existsSync(file));
		}),
	);
});

describe("an in-progress operation", () => {
	/** A superproject with `lib` as submodule `sub`, pinned one commit behind lib's tip. */
	const superproject = (label: string) => {
		const dir = join(root, `super-${label}-${++counter}`);
		mkdirSync(dir);
		raw(dir, ["init", "-q"]);
		raw(dir, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"]);
		const sub = join(dir, "sub");
		raw(sub, ["checkout", "-q", "--detach", "HEAD~1"]);
		raw(dir, ["add", "sub"]);
		raw(dir, ["commit", "-qm", "pin"]);
		return { dir, sub };
	};

	/** Stops `sub` in an interactive rebase at a `break` step: detached, clean, HEAD unchanged. */
	const stopInRebase = (sub: string) => {
		const editor = join(root, "break-editor.sh");
		writeFileSync(editor, '#!/bin/sh\necho break > "$1"\n');
		chmodSync(editor, 0o755);
		raw(sub, ["rebase", "-i", "HEAD"], { GIT_SEQUENCE_EDITOR: editor });
	};

	it.effect(
		"a submodule stopped in rebase -i reads operation rebase, and mergeFastForward refuses without moving HEAD",
		() =>
			Effect.gen(function* () {
				const { sub } = superproject("rebase");
				const before = raw(sub, ["rev-parse", "HEAD"]).trim();
				stopInRebase(sub);
				const state = yield* run((git) => git.workTreeState(sub));
				assert.strictEqual(state.operation, "rebase");
				assert.isUndefined(state.branch);
				assert.isFalse(state.staged || state.unstaged || state.untracked || state.conflicted);
				const refused = yield* Effect.flip(run((git) => git.mergeFastForward(sub, "origin/main")));
				assert.instanceOf(refused, OperationInProgressError);
				assert.strictEqual(refused.operation, "rebase");
				assert.strictEqual(raw(sub, ["rev-parse", "HEAD"]).trim(), before);
				// Control: git itself moves the same checkout mid-rebase, which is what the refusal exists to stop.
				raw(sub, ["merge", "-q", "--ff-only", "origin/main"]);
				assert.strictEqual(raw(sub, ["rev-parse", "HEAD"]).trim(), tip);
			}),
	);

	it.effect("control: the same submodule at its pin reads no operation and fast-forwards", () =>
		Effect.gen(function* () {
			const { sub } = superproject("clean");
			const state = yield* run((git) => git.workTreeState(sub));
			assert.isUndefined(state.operation);
			yield* run((git) => git.mergeFastForward(sub, "origin/main"));
			assert.strictEqual(raw(sub, ["rev-parse", "HEAD"]).trim(), tip);
		}),
	);
});

describe("followState", () => {
	const pinnedSubmodule = (label: string) => {
		const dir = join(root, `follow-${label}-${++counter}`);
		mkdirSync(dir);
		raw(dir, ["init", "-q"]);
		raw(dir, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"]);
		const sub = join(dir, "sub");
		raw(sub, ["checkout", "-q", "--detach", "HEAD~1"]);
		return sub;
	};

	it.effect("a detached submodule at its pin follows origin/HEAD, one commit behind", () =>
		Effect.gen(function* () {
			const sub = pinnedSubmodule("default");
			const state = yield* run((git) => git.followState(sub));
			assert.deepStrictEqual(
				Option.map(state, (s) => (s.fetched ? [s.following, s.ahead, s.behind] : [s.following])),
				Option.some(["main", 0, 1]),
			);
		}),
	);

	it.effect(
		"with origin/HEAD unset, a detached checkout falls back to the remote's HEAD; offline, nothing to follow",
		() =>
			Effect.gen(function* () {
				const sub = pinnedSubmodule("remote-head");
				raw(sub, ["remote", "set-head", "origin", "-d"]);
				const online = yield* run((git) => git.followState(sub));
				assert.deepStrictEqual(
					Option.map(online, (s) => (s.fetched ? [s.following, s.behind] : [s.following])),
					Option.some(["main", 1]),
				);
				const offline = yield* run((git) => git.followState(sub, { offline: true }));
				assert.isTrue(Option.isNone(offline));
			}),
	);

	it.effect("with origin/HEAD unset, a checkout on a branch follows that branch offline", () =>
		Effect.gen(function* () {
			const sub = pinnedSubmodule("current");
			raw(sub, ["remote", "set-head", "origin", "-d"]);
			raw(sub, ["checkout", "-q", "-B", "main", "HEAD"]);
			const state = yield* run((git) => git.followState(sub, { offline: true }));
			assert.deepStrictEqual(
				Option.map(state, (s) => s.following),
				Option.some("main"),
			);
		}),
	);

	it.effect("an explicit branch never fetched is fetched: false, naming the branch, with no counts", () =>
		Effect.gen(function* () {
			const sub = pinnedSubmodule("branch");
			const state = yield* run((git) => git.followState(sub, { branch: "feature" }));
			assert.deepStrictEqual(state, Option.some(FollowStateUnfetched.make({ following: "feature" })));
			assert.isTrue(Option.isSome(state) && !("ahead" in state.value));
		}),
	);

	it.effect("once the branch's tracking ref exists, the same call answers fetched: true with counts", () =>
		Effect.gen(function* () {
			const sub = pinnedSubmodule("branch-fetched");
			raw(sub, ["update-ref", "refs/remotes/origin/feature", "HEAD"]);
			const state = yield* run((git) => git.followState(sub, { branch: "feature" }));
			assert.deepStrictEqual(
				state,
				Option.some(FollowStateFetched.make({ following: "feature", ahead: 0, behind: 0 })),
			);
		}),
	);

	it.effect("an unborn HEAD beside an existing tracking ref is still an UnknownRefError", () =>
		Effect.gen(function* () {
			const dir = join(root, `follow-unborn-${++counter}`);
			mkdirSync(dir);
			raw(dir, ["init", "-q"]);
			raw(dir, ["fetch", "-q", lib, "main:refs/remotes/origin/main"]);
			const error = yield* Effect.flip(run((git) => git.followState(dir, { branch: "main" })));
			assert.instanceOf(error, UnknownRefError);
		}),
	);
});

// Read back, so a fixture file the suite never wrote fails here rather than passing a test vacuously.
describe("fixtures", () => {
	it("the two libraries hold two commits each", () => {
		assert.strictEqual(raw(lib, ["rev-list", "--count", "main"]).trim(), "2");
		assert.include(readFileSync(join(root, "smudge-lib-work", ".gitattributes"), "utf8"), "filter=evil");
	});
});
