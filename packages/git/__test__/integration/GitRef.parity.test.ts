// @module-tag parity
// GitRef held to the REAL `git check-ref-format`, over generated names. The
// oracle is the installed git: a disagreement is a GitRef bug unless git's
// own rules moved, in which case refs.c settles it and GitRef follows.
//
// Every spawn runs outside any repository (a fresh mkdtemp directory with
// GIT_CEILING_DIRECTORIES above it), so `--branch` never interprets a
// shorthand such as `@{-1}` against a repository's reflog; GitRef answers the
// no-repository question by design. The environment is handed to the spawn,
// never written to `process.env`.
//
// A name starting with `-` cannot be passed to the full-refname form: git
// reads it as an option. Those draws are skipped for that form only.

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import { GitRef } from "../../src/GitRef.js";

let root: string;
let cwd: string;

beforeAll(async () => {
	root = await mkdtemp(join(tmpdir(), "effected-git-ref-"));
	cwd = join(root, "outside");
	await mkdir(cwd);
});

afterAll(async () => {
	if (root) await rm(root, { recursive: true, force: true });
});

const gitAccepts = (args: ReadonlyArray<string>): boolean => {
	const result = spawnSync("git", ["check-ref-format", ...args], {
		cwd,
		env: {
			...process.env,
			LC_ALL: "C",
			GIT_CONFIG_GLOBAL: "/dev/null",
			GIT_CONFIG_NOSYSTEM: "1",
			GIT_CEILING_DIRECTORIES: root,
		},
		stdio: "ignore",
	});
	if (result.error !== undefined) throw result.error;
	if (result.status !== 0 && result.status !== 1 && result.status !== 128) {
		throw new Error(`git check-ref-format ${args.join(" ")} exited ${result.status}`);
	}
	return result.status === 0;
};

// Two generators. `dense` draws every piece from an alphabet heavy in what a
// rule branches on, so it mostly exercises refusals. `nearlyValid` builds a
// name of safe pieces with at most one hazard spliced in, so most draws sit
// on a rule's edge: a trailing `.`, one `.lock`, one `//`. Without it, almost
// every dense draw is refused several times over and a dropped rule survives
// (a mutation removing the trailing-dot check passed the dense run alone).
// NUL is left out of both: no argv can carry it.
const HAZARDS = [
	".",
	"/",
	"-",
	"@",
	"{",
	"~",
	"^",
	":",
	"?",
	"*",
	"[",
	"\\",
	" ",
	"\t",
	"\u007f",
	".lock",
	"HEAD",
	"..",
	"@{",
	"//",
];
const SAFE = ["a", "B", "1", "x", "é", "#", "}", "-", "@", ".", "/", "a/b", "v1.0", "lock"];
const dense = Arbitrary.array(Arbitrary.schema(Schema.Literals([...SAFE, ...HAZARDS])), { maxLength: 12 }).pipe(
	Arbitrary.map((pieces) => pieces.join("")),
);
const safe = Arbitrary.array(Arbitrary.schema(Schema.Literals(SAFE)), { maxLength: 6 }).pipe(
	Arbitrary.map((pieces) => pieces.join("")),
);
const nearlyValid = Arbitrary.all([safe, Arbitrary.schema(Schema.Literals(["", ...HAZARDS])), safe]).pipe(
	Arbitrary.map(([head, hazard, tail]) => `${head}${hazard}${tail}`),
);

// Every draw spawns git once or twice, so a run's cost is its spawn count:
// up to 4 000 at full depth, about 35s a property locally, and 300 at sample
// depth, near the 5s default on a slow runner. The timeout scales with depth.
const timeout = Depth.pick({ sample: 30_000, full: 300_000 });

describe("GitRef against git check-ref-format", () => {
	it("the control: git is installed and disagrees on a refused name", () => {
		assert.isTrue(gitAccepts(["--branch", "main"]));
		assert.isFalse(gitAccepts(["--branch", "a..b"]));
	});

	const branchAgrees = (candidate: string): boolean =>
		GitRef.isBranchName(candidate) === gitAccepts(["--branch", candidate]);
	const refAgrees = (candidate: string): boolean =>
		candidate.startsWith("-") ||
		(GitRef.isRefName(candidate) === gitAccepts([candidate]) &&
			GitRef.isRefName(candidate, { allowOneLevel: true }) === gitAccepts(["--allow-onelevel", candidate]));

	for (const [label, generator] of [
		["dense", dense],
		["nearly-valid", nearlyValid],
	] as const) {
		it.prop(
			`isBranchName agrees with \`git check-ref-format --branch\` over ${label} names`,
			[generator],
			([candidate]) => branchAgrees(candidate),
			{ arbitrary: { runs: Depth.pick({ sample: 200, full: 3_000 }) }, timeout },
		);

		it.prop(
			`isRefName agrees with \`git check-ref-format [--allow-onelevel]\` over ${label} names`,
			[generator],
			([candidate]) => refAgrees(candidate),
			{ arbitrary: { runs: Depth.pick({ sample: 150, full: 2_000 }) }, timeout },
		);
	}
});
