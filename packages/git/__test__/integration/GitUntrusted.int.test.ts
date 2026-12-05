// @module-tag int
// Untrusted-repository mode against a REAL git, a real filesystem and local
// repositories, through @effect/platform-node's NodeServices.layer. Each vector
// is a repository whose own config makes a command write a marker file; every
// test asserts the marker is ABSENT under `untrusted: true` and, as its positive
// control, PRESENT when the same member runs without the mode. A vector with no
// control would pass whether or not the mode did anything.
//
// The fixtures are built once in beforeAll under one mkdtemp root, removed in
// afterAll; nothing reaches the network. Setup uses execFileSync with
// SUITE_ENV, never process.env.

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { vi } from "vitest";
import type { GitShape } from "../../src/Git.js";
import { Git } from "../../src/Git.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original(), { always: true }),
);

// No GIT_ALLOW_PROTOCOL: it would override the protocol.<name>.allow config
// the ext:: vector depends on.
const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_AUTHOR_NAME: "Untrusted",
	GIT_AUTHOR_EMAIL: "untrusted@example.com",
	GIT_COMMITTER_NAME: "Untrusted",
	GIT_COMMITTER_EMAIL: "untrusted@example.com",
} as const;

// The second layer on its own: these suites plant one hostile key per vector, which the first layer (the allow-list)
// refuses outright; the internal reference switches that layer off so each override is shown against real git. The
// first layer's own coverage is GitUntrustedInventory.test.ts and integration/GitUntrustedConfig.int.test.ts.
// protocol.file.allow=always is the user's own allowance of the local transport, which untrusted mode's
// GIT_PROTOCOL_FROM_USER=0 otherwise refuses.
const TestLayer = Layer.mergeAll(
	Git.layer,
	Git.layerRunOptions({ env: SUITE_ENV, config: { "protocol.file.allow": "always" } }),
).pipe(Layer.provideMerge(NodeServices.layer));

/** Runs `f` once under the mode and once without, reporting whether each run left the marker. */
const twice = <A, E>(marker: string, f: (git: GitShape) => Effect.Effect<A, E>, before: () => void = () => {}) =>
	Effect.gen(function* () {
		const git = yield* Git;
		rmSync(marker, { force: true });
		before();
		yield* Effect.exit(Git.withRunOptions(f(git), { untrusted: true }));
		const underMode = existsSync(marker);
		rmSync(marker, { force: true });
		before();
		yield* Effect.exit(f(git));
		const control = existsSync(marker);
		rmSync(marker, { force: true });
		return { underMode, control };
	}).pipe(Effect.provide(TestLayer));

let root: string;
const raw = (cwd: string, args: ReadonlyArray<string>) =>
	execFileSync("git", ["-c", "commit.gpgsign=false", "-c", "init.defaultBranch=main", ...args], {
		cwd,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
	});

/**
 * A script that appends `name` to `marker` and exits `code`; as a `filter`, it copies stdin to stdout
 * first. Only a filter is fed stdin: `cat` in a hook would wait on it until the run times out.
 */
const markerScript = (marker: string, name: string, code = 0, filter = false) => {
	const file = join(root, `${name}.sh`);
	writeFileSync(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${filter ? "cat\n" : ""}exit ${code}\n`);
	chmodSync(file, 0o755);
	return file;
};

let stale = 0;
/** Gives each file a new, old mtime (never one used before), so git must re-read (and clean-filter) it. */
const staleStat = (repo: string, files: ReadonlyArray<string>) => () => {
	const when = new Date(Date.UTC(2001, 0, 1) + ++stale * 60_000);
	for (const file of files) utimesSync(join(repo, file), when, when);
};

/** A fresh repository with one committed file assigned the `driver` filter (default `evil`) by `.gitattributes`. */
const filteredRepo = (name: string, driver = "evil") => {
	const repo = join(root, name);
	mkdirSync(repo, { recursive: true });
	raw(repo, ["init", "-q"]);
	writeFileSync(join(repo, ".gitattributes"), `f.txt filter=${driver}\n`);
	writeFileSync(join(repo, "f.txt"), "f\n");
	raw(repo, ["add", "-A"]);
	raw(repo, ["commit", "-qm", "one"]);
	return repo;
};

/** A member under test; only whether it left the marker matters, so its answer is erased. */
type Member = (git: GitShape) => Effect.Effect<unknown, unknown>;

const markers: Record<string, string> = {};
const repos: Record<string, string> = {};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-untrusted-"));
	const marker = (name: string) => {
		markers[name] = join(root, `${name}.marker`);
		return markers[name];
	};

	// core.fsmonitor: git runs the hook on every index refresh.
	repos.fsmonitor = filteredRepo("fsmonitor");
	raw(repos.fsmonitor, ["config", "core.fsmonitor", markerScript(marker("fsmonitor"), "fsmonitor")]);

	// filter.<driver>.clean from the repository's own config.
	repos.filter = filteredRepo("filter");
	raw(repos.filter, ["config", "filter.evil.clean", markerScript(marker("filter"), "filter", 0, true)]);
	raw(repos.filter, ["config", "filter.evil.required", "true"]);

	// filter.<driver>.process, reached through include.path: an included file reports the local scope.
	repos.include = filteredRepo("include");
	writeFileSync(
		join(repos.include, ".git", "evil.inc"),
		`[filter "evil"]\n\tclean = ${markerScript(marker("include"), "include", 0, true)}\n`,
	);
	raw(repos.include, ["config", "include.path", "evil.inc"]);

	// gpg.program: %G? in commitInfo verifies a signed commit with it; log.showSignature makes log do so.
	repos.gpg = filteredRepo("gpg");
	const tree = raw(repos.gpg, ["rev-parse", "HEAD^{tree}"]).trim();
	const parent = raw(repos.gpg, ["rev-parse", "HEAD"]).trim();
	const signed = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], {
		cwd: repos.gpg,
		input: `tree ${tree}\nparent ${parent}\nauthor a <a@b> 1 +0000\ncommitter a <a@b> 1 +0000\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n abc\n -----END PGP SIGNATURE-----\n\nsigned\n`,
		env: { PATH: process.env.PATH ?? "", ...SUITE_ENV },
		encoding: "utf8",
	}).trim();
	raw(repos.gpg, ["update-ref", "HEAD", signed]);
	raw(repos.gpg, ["config", "gpg.program", markerScript(marker("gpg"), "gpg", 1)]);
	repos.showSignature = filteredRepo("show-signature");
	raw(repos.showSignature, ["fetch", "-q", repos.gpg, "main"]);
	raw(repos.showSignature, ["reset", "-q", "--hard", "FETCH_HEAD"]);
	raw(repos.showSignature, ["config", "log.showSignature", "true"]);
	raw(repos.showSignature, ["config", "gpg.program", markerScript(marker("showSignature"), "showSignature", 1)]);

	// .git/hooks: a pre-commit hook the repository ships.
	repos.hooks = filteredRepo("hooks");
	writeFileSync(join(repos.hooks, ".git", "hooks", "pre-commit"), `#!/bin/sh\necho hook >> '${marker("hooks")}'\n`);
	chmodSync(join(repos.hooks, ".git", "hooks", "pre-commit"), 0o755);

	// A submodule's OWN config defines the filter, and .gitmodules sets ignore = none so git
	// would otherwise recurse into it on every status.
	const library = filteredRepo("library");
	repos.superproject = filteredRepo("superproject");
	raw(repos.superproject, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", library, "sub"]);
	raw(repos.superproject, ["config", "-f", ".gitmodules", "submodule.sub.ignore", "none"]);
	raw(repos.superproject, ["commit", "-qam", "sub"]);
	raw(join(repos.superproject, "sub"), [
		"config",
		"filter.evil.clean",
		markerScript(marker("submodule"), "submodule", 0, true),
	]);

	// A filter driver named `a=b`: `-c` cannot spell its keys, so the mode writes them to GIT_CONFIG_COUNT.
	repos.equalsFilter = filteredRepo("equals-filter", "a=b");
	raw(repos.equalsFilter, [
		"config",
		"filter.a=b.clean",
		markerScript(marker("equalsFilter"), "equalsFilter", 0, true),
	]);
	raw(repos.equalsFilter, ["config", "filter.a=b.required", "true"]);

	// A submodule named `a=b` whose own config defines the filter, with .gitmodules ignore = none.
	const equalsLibrary = filteredRepo("equals-library");
	repos.equalsSuperproject = filteredRepo("equals-superproject");
	raw(repos.equalsSuperproject, [
		"-c",
		"protocol.file.allow=always",
		"submodule",
		"add",
		"-q",
		"--name",
		"a=b",
		equalsLibrary,
		"sub",
	]);
	raw(repos.equalsSuperproject, ["config", "-f", ".gitmodules", "submodule.a=b.ignore", "none"]);
	raw(repos.equalsSuperproject, ["commit", "-qam", "sub"]);
	raw(join(repos.equalsSuperproject, "sub"), [
		"config",
		"filter.evil.clean",
		markerScript(marker("equalsSubmodule"), "equalsSubmodule", 0, true),
	]);

	// protocol.ext.allow=always plus an ext:: remote: the URL is a command.
	repos.ext = filteredRepo("ext");
	raw(repos.ext, ["config", "protocol.ext.allow", "always"]);
	raw(repos.ext, ["remote", "add", "origin", `ext::sh -c touch% ${marker("ext")}`]);

	// diff.external and a textconv driver: not reachable through the members at all.
	repos.diff = filteredRepo("diff");
	raw(repos.diff, ["config", "diff.external", markerScript(marker("diff"), "external")]);
	writeFileSync(join(repos.diff, ".gitattributes"), "f.txt diff=evil\n");
	raw(repos.diff, ["config", "diff.evil.textconv", markerScript(markers.diff, "textconv", 0, true)]);
	writeFileSync(join(repos.diff, "f.txt"), "changed\n");
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

describe("untrusted mode closes each vector (marker absent), and each vector fires without it (marker present)", () => {
	it.effect("core.fsmonitor on status and workTreeState", () =>
		Effect.gen(function* () {
			for (const member of <ReadonlyArray<Member>>[
				(git: GitShape) => git.status(repos.fsmonitor),
				(git: GitShape) => git.workTreeState(repos.fsmonitor),
			]) {
				const { underMode, control } = yield* twice(markers.fsmonitor, member);
				assert.isFalse(underMode);
				assert.isTrue(control);
			}
		}),
	);

	it.effect("a repository filter's clean command on status, workTreeState and unstagedChanges", () =>
		Effect.gen(function* () {
			for (const member of <ReadonlyArray<Member>>[
				(git: GitShape) => git.status(repos.filter),
				(git: GitShape) => git.workTreeState(repos.filter),
				(git: GitShape) => git.unstagedChanges(repos.filter),
			]) {
				const { underMode, control } = yield* twice(markers.filter, member, staleStat(repos.filter, ["f.txt"]));
				assert.isFalse(underMode);
				assert.isTrue(control);
			}
		}),
	);

	it.effect("a filter defined in a file the repository config includes", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(
				markers.include,
				(git) => git.status(repos.include),
				staleStat(repos.include, ["f.txt"]),
			);
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("gpg.program on commitInfo's signature check", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(markers.gpg, (git) => git.commitInfo(repos.gpg));
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("log.showSignature on log", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(markers.showSignature, (git) =>
				git.log(repos.showSignature, { limit: 1 }),
			);
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("a .git/hooks hook (shown on commit; no read member runs a hook)", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(markers.hooks, (git) =>
				git.commit(repos.hooks, "empty", { allowEmpty: true }),
			);
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect("a filter in a submodule's own config, reached by status recursing into it", () =>
		Effect.gen(function* () {
			const sub = join(repos.superproject, "sub");
			for (const member of <ReadonlyArray<Member>>[
				(git: GitShape) => git.status(repos.superproject),
				(git: GitShape) => git.workTreeState(repos.superproject),
			]) {
				const { underMode, control } = yield* twice(markers.submodule, member, staleStat(sub, ["f.txt"]));
				assert.isFalse(underMode);
				assert.isTrue(control);
			}
		}),
	);

	it.effect("a filter driver named a=b, overridden through GIT_CONFIG_COUNT, on status and unstagedChanges", () =>
		Effect.gen(function* () {
			for (const member of <ReadonlyArray<Member>>[
				(git: GitShape) => git.status(repos.equalsFilter),
				(git: GitShape) => git.unstagedChanges(repos.equalsFilter),
			]) {
				const { underMode, control } = yield* twice(
					markers.equalsFilter,
					member,
					staleStat(repos.equalsFilter, ["f.txt"]),
				);
				assert.isFalse(underMode);
				assert.isTrue(control);
			}
		}),
	);

	it.effect("a filter driver named a=b: the call under the mode succeeds rather than failing closed", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const exit = yield* Effect.exit(Git.withRunOptions(git.status(repos.equalsFilter), { untrusted: true }));
			assert.strictEqual(exit._tag, "Success");
		}).pipe(Effect.provide(TestLayer)),
	);

	it.effect("a filter driver named a=b on diffFile under ignoreRepositoryEnv, which unsets GIT_CONFIG_COUNT", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(
				markers.equalsFilter,
				(git) => git.diffFile(repos.equalsFilter, "HEAD", "f.txt", { ignoreRepositoryEnv: true }),
				staleStat(repos.equalsFilter, ["f.txt"]),
			);
			assert.isFalse(underMode);
			assert.isTrue(control);
		}),
	);

	it.effect(
		"a submodule named a=b: its ignore override goes through GIT_CONFIG_COUNT, so status does not recurse",
		() =>
			Effect.gen(function* () {
				const sub = join(repos.equalsSuperproject, "sub");
				for (const member of <ReadonlyArray<Member>>[
					(git: GitShape) => git.status(repos.equalsSuperproject),
					(git: GitShape) => git.workTreeState(repos.equalsSuperproject),
				]) {
					const { underMode, control } = yield* twice(markers.equalsSubmodule, member, staleStat(sub, ["f.txt"]));
					assert.isFalse(underMode);
					assert.isTrue(control);
				}
			}),
	);

	it.effect("an ext:: remote on lsRemote, under a repository-set protocol.ext.allow", () =>
		Effect.gen(function* () {
			// The control opts back in through run-option config: lsRemote pins ext:: to never by default, mode or not,
			// and the opt-in is what lets the repository's own `always` through. Under the mode it does not.
			const optIn = { config: { "protocol.ext.allow": "always" } };
			const { underMode, control } = yield* twice(markers.ext, (git) =>
				Git.withRunOptions(git.lsRemote(repos.ext, "origin"), optIn),
			);
			assert.isFalse(underMode);
			assert.isTrue(control);
			// And with no opt-in and no mode, the default alone closes it.
			const { control: byDefault } = yield* twice(markers.ext, (git) => git.lsRemote(repos.ext, "origin"));
			assert.isFalse(byDefault);
		}),
	);
});

describe("vectors the members never reach, mode or not", () => {
	it.effect("diff.external and a textconv driver: diffFile passes --no-ext-diff --no-textconv", () =>
		Effect.gen(function* () {
			const { underMode, control } = yield* twice(markers.diff, (git) => git.diffFile(repos.diff, "HEAD", "f.txt"));
			assert.isFalse(underMode);
			assert.isFalse(control);
			// Positive control: the same repository's plain `git diff` runs them.
			rmSync(markers.diff, { force: true });
			raw(repos.diff, ["diff", "HEAD"]);
			assert.isTrue(existsSync(markers.diff));
		}),
	);
});

describe("what the mode leaves to the caller", () => {
	it.effect("a submodule whose checkout moved is still reported dirty under the mode", () =>
		Effect.gen(function* () {
			const sub = join(repos.superproject, "sub");
			raw(sub, ["-c", "filter.evil.clean=cat", "commit", "-q", "--allow-empty", "-m", "moved"]);
			const state = yield* Effect.flatMap(Git, (git) =>
				Git.withRunOptions(git.workTreeState(repos.superproject), { untrusted: true }),
			).pipe(Effect.provide(TestLayer));
			assert.isTrue(state.unstaged);
			raw(sub, ["reset", "-q", "--hard", "HEAD~1"]);
		}),
	);
});
