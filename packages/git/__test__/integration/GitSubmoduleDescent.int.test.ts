// @module-tag int
// What a superproject member runs inside a submodule, against a REAL git. The
// submodule's own config defines a `core.fsmonitor`, a clean filter its
// `.gitattributes` assigns to `f`, and a `post-index-change` hook, each
// appending its name to one marker file. A read that descends runs them; one
// that does not leaves the marker empty. Every "absent" assertion has a
// sibling "present" control on the same fixture.

import { execFileSync } from "node:child_process";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { vi } from "vitest";
import type { GitShape } from "../../src/Git.js";
import { Git } from "../../src/Git.js";

// The second layer on its own: a superproject cloned from local paths names local submodule addresses, which the
// first layer (the allow-list) refuses outright, so this file mocks that layer out (allowListSeam.ts).
vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
	GIT_AUTHOR_NAME: "Descent",
	GIT_AUTHOR_EMAIL: "descent@example.com",
	GIT_COMMITTER_NAME: "Descent",
	GIT_COMMITTER_EMAIL: "descent@example.com",
} as const;

const TestLayer = Layer.mergeAll(Git.layer, Git.layerRunOptions({ env: SUITE_ENV })).pipe(
	Layer.provideMerge(NodeServices.layer),
);

const withGit = <A, E, R>(f: (git: GitShape) => Effect.Effect<A, E, R>) =>
	Effect.flatMap(Git, f).pipe(Effect.provide(TestLayer));

const untrusted = <A, E, R>(f: (git: GitShape) => Effect.Effect<A, E, R>) =>
	withGit((git) => Git.withRunOptions(f(git), { untrusted: true }));

let root: string;
let sup: string;
let sub: string;
let marker: string;
let stamp = 0;

const raw = (cwd: string, args: ReadonlyArray<string>) =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
		stdio: ["pipe", "pipe", "pipe"],
	});

const script = (name: string, body: string) => {
	const file = join(root, `${name}.sh`);
	writeFileSync(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${body}\n`);
	chmodSync(file, 0o755);
	return file;
};

/**
 * Clears the marker and makes the submodule's `f` stat-dirty with unchanged content, so a status inside it must
 * hash `f` through the clean filter. Each call moves the mtime forward: a status in there refreshes its index.
 */
const arm = () => {
	rmSync(marker, { force: true });
	// A fixed base far past any real mtime: no clock read, and every call still moves forward.
	const at = 2_000_000_000 + 60 * ++stamp;
	utimesSync(join(sub, "f"), at, at);
};

/** The programs that ran inside the submodule since `arm`. */
const ran = (): ReadonlyArray<string> =>
	existsSync(marker)
		? [
				...new Set(
					readFileSync(marker, "utf8")
						.split("\n")
						.filter((line) => line !== ""),
				),
			].sort()
		: [];

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-descent-"));
	marker = join(root, "ran.marker");
	const lib = join(root, "lib");
	mkdirSync(lib);
	raw(lib, ["init", "-q"]);
	writeFileSync(join(lib, "f"), "content\n");
	writeFileSync(join(lib, ".gitattributes"), "f filter=probe\n");
	raw(lib, ["add", "-A"]);
	raw(lib, ["commit", "-qm", "lib"]);
	sup = join(root, "sup");
	mkdirSync(sup);
	raw(sup, ["init", "-q"]);
	raw(sup, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "sub"]);
	raw(sup, ["commit", "-qm", "sub"]);
	sub = join(sup, "sub");
	raw(sub, ["config", "core.fsmonitor", script("fsmonitor", "exit 1")]);
	raw(sub, ["config", "filter.probe.clean", script("filter", "cat")]);
	const hooks = raw(sub, ["rev-parse", "--absolute-git-dir"]).trim();
	mkdirSync(join(hooks, "hooks"), { recursive: true });
	const hook = join(hooks, "hooks", "post-index-change");
	writeFileSync(hook, `#!/bin/sh\necho hook >> '${marker}'\n`);
	chmodSync(hook, 0o755);
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("workTreeState and unstagedChanges in a superproject (real git)", () => {
	it.effect("control: with no ignoreSubmodules, each read runs the submodule's fsmonitor, filter and hook", () =>
		Effect.gen(function* () {
			arm();
			yield* withGit((git) => git.workTreeState(sup));
			assert.deepStrictEqual(ran(), ["filter", "fsmonitor", "hook"]);
			arm();
			yield* withGit((git) => git.unstagedChanges(sup));
			assert.deepStrictEqual(ran(), ["filter", "fsmonitor", "hook"]);
			arm();
			yield* withGit((git) => git.workTreeState(sup, { ignoreSubmodules: "none" }));
			assert.deepStrictEqual(ran(), ["filter", "fsmonitor", "hook"]);
		}),
	);

	it.effect('ignoreSubmodules "all" (and "dirty") starts nothing inside the submodule', () =>
		Effect.gen(function* () {
			for (const ignoreSubmodules of ["all", "dirty"] as const) {
				arm();
				yield* withGit((git) => git.workTreeState(sup, { ignoreSubmodules }));
				assert.deepStrictEqual(ran(), [], `workTreeState ${ignoreSubmodules}`);
				arm();
				yield* withGit((git) => git.unstagedChanges(sup, { ignoreSubmodules }));
				assert.deepStrictEqual(ran(), [], `unstagedChanges ${ignoreSubmodules}`);
			}
		}),
	);

	it.effect("operationInProgress runs no status, so nothing inside the submodule", () =>
		Effect.gen(function* () {
			arm();
			yield* withGit((git) => git.operationInProgress(sup));
			assert.deepStrictEqual(ran(), []);
		}),
	);

	it.effect('under untrusted mode a weaker ignoreSubmodules is raised to "dirty", keeping the submodule closed', () =>
		Effect.gen(function* () {
			for (const ignoreSubmodules of [undefined, "none", "untracked"] as const) {
				arm();
				yield* untrusted((git) =>
					git.workTreeState(sup, ignoreSubmodules === undefined ? undefined : { ignoreSubmodules }),
				);
				assert.deepStrictEqual(ran(), [], `workTreeState ${ignoreSubmodules}`);
				arm();
				yield* untrusted((git) =>
					git.unstagedChanges(sup, ignoreSubmodules === undefined ? undefined : { ignoreSubmodules }),
				);
				assert.deepStrictEqual(ran(), [], `unstagedChanges ${ignoreSubmodules}`);
			}
			// Control: the mode's own read pins with the flag git would have been given reopen the descent, and the
			// submodule's filter runs (the fixed pins only stop its fsmonitor and hook). This is what the raise closes.
			arm();
			raw(sup, [
				"-c",
				"core.fsmonitor=false",
				"-c",
				"core.hooksPath=/dev/null",
				"-c",
				"diff.ignoreSubmodules=dirty",
				"-c",
				"submodule.sub.ignore=dirty",
				"status",
				"--porcelain=v2",
				"--ignore-submodules=none",
			]);
			assert.deepStrictEqual(ran(), ["filter"]);
		}),
	);
});

describe("add of a gitlink path (real git)", () => {
	it.effect("runs the submodule's programs; under untrusted mode its own filter still runs", () =>
		Effect.gen(function* () {
			arm();
			yield* withGit((git) => git.add(sup, ["sub"]));
			assert.deepStrictEqual(ran(), ["filter", "fsmonitor", "hook"]);
			arm();
			yield* untrusted((git) => git.add(sup, ["sub"]));
			// The fixed pins reach the nested git (no fsmonitor, no hook); the filter its own config defines does not.
			assert.deepStrictEqual(ran(), ["filter"]);
		}),
	);
});
