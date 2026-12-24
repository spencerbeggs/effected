// @module-tag parity
// CommitMessage held to the REAL git, over generated messages: its cleanup to `git stripspace -s`, and its footers to
// `git interpret-trailers --parse` over the message git itself cleaned. The oracle is the installed git: a disagreement
// is a CommitMessage bug unless it is one of the differences below, which have tests of their own.
//
// Every spawn runs outside any repository and under `GitFixture.env`, so no config of the host's (a comment character,
// a `trailer.*` rule) reaches it. The environment is handed to the spawn, never written to `process.env`.
//
// Left out of the generated messages, because CommitMessage reads them differently from these two commands by design:
//   - a scissors line, which `git commit` cuts at and `git stripspace` does not know;
//   - the `BREAKING CHANGE` token, whose space the Conventional Commits specification allows and git's grammar refuses.
// `interpret-trailers` prints every separator as the first configured one, so `Refs #1` comes back as `Refs: 1` and the
// separator itself is not compared here.
//
// One rule depends on the installed git: since 2.56 a line such as `https://example.com` is no trailer. CommitMessage
// follows that rule, so under an older git a message with such a line has only its cleanup compared, and the footers
// expected of it are asserted in `../CommitMessage.test.ts`, which needs no git.

import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Arbitrary, Schema } from "effect";
import { CommitMessage } from "../../src/CommitMessage.js";
import { GitFixture } from "../../src/testing.js";

let root: string;
let cwd: string;

/** Whether the installed git reads a bare URL as a trailer, as git did before 2.56. */
let gitReadsUrls: boolean;

beforeAll(async () => {
	root = await mkdtemp(join(tmpdir(), "effected-git-commit-message-"));
	cwd = join(root, "outside");
	await mkdir(cwd);
	gitReadsUrls = gitTrailers("feat: x\n\nhttps://example.com\n") !== "";
});

afterAll(async () => {
	if (root) await rm(root, { recursive: true, force: true });
});

const git = (args: ReadonlyArray<string>, input: string): string => {
	const result = spawnSync("git", args, {
		cwd,
		env: { PATH: process.env.PATH, ...GitFixture.env, HOME: root, GIT_CEILING_DIRECTORIES: root },
		input,
		encoding: "utf8",
	});
	if (result.error !== undefined) throw result.error;
	if (result.status !== 0) throw new Error(`git ${args.join(" ")} exited ${result.status}: ${result.stderr}`);
	return result.stdout;
};

/** The message as `git commit` cleans it. */
const gitCleaned = (raw: string): string => git(["stripspace", "-s"], raw);

/**
 * The trailers git reads in a cleaned message, one `token: value` line each. `--no-divider`, because a commit message
 * has no patch after a `---` line.
 */
const gitTrailers = (cleaned: string): string =>
	git(["-c", "trailer.separators=:#", "interpret-trailers", "--parse", "--no-divider"], cleaned);

/** `CommitMessage`'s cleaned text as `git stripspace` prints it: every line ends in a line break. */
const cleanedOf = (message: CommitMessage): string => (message.text === "" ? "" : `${message.text}\n`);

const trailersOf = (message: CommitMessage): string =>
	message.footers.map((footer) => `${footer.token}: ${footer.value}\n`).join("");

const cleanupAgrees = (raw: string): boolean => cleanedOf(CommitMessage.parse(raw)) === gitCleaned(raw);

/** A line git 2.56 refuses as a trailer: its first separator opens `://`, with no white space before it. */
const URL_LINE = /^[A-Za-z0-9-]+:\/\//m;

const agrees = (raw: string): boolean => {
	if (gitReadsUrls && URL_LINE.test(raw)) return cleanupAgrees(raw);
	const message = CommitMessage.parse(raw);
	const cleaned = gitCleaned(raw);
	return cleanedOf(message) === cleaned && trailersOf(message) === gitTrailers(cleaned);
};

// Two generators. `dense` joins pieces at random, line breaks among them, so it is mostly about cleanup and lines that
// are nearly trailers. `block` writes a title, a body and a last paragraph of whole lines, so most draws have a trailer
// block, on either side of git's quarter rule. A dense draw alone almost never has one.
const DENSE = [
	"\n",
	"\n",
	"\n",
	"\r\n",
	"\r",
	" ",
	"\t",
	"#",
	"# c\n",
	"feat: x",
	":",
	"a",
	"-",
	"_",
	"1",
	"Token",
	"Signed-off-by: A <a@b>",
	"Refs #1",
	"  cont",
	"é",
	"😀",
	"//",
	"https://example.com",
	// White space to JavaScript and not to git: neither the cleanup nor a footer's trim may remove it.
	"\v",
	"\f",
	"\u00a0",
];
const LINES = [
	"Signed-off-by: A <a@b>",
	"Signed-off-by:",
	"signed-off-by: lower",
	"Reviewed-by: B",
	"Reviewed-by : spaced",
	"Reviewed-by\t:\ttabbed  ",
	"Refs #1",
	"Fixes: #2",
	"Empty:",
	": no token",
	"a:b:c",
	"-: dash",
	"two words: x",
	"under_score: x",
	"é: x",
	"See: https://example.com",
	"https://example.com",
	"https ://spaced.example",
	"https\t://tabbed.example",
	"https: //trailer.example",
	"BREAKING-CHANGE://x",
	"://no-scheme",
	"Token: \va\f",
	"Token:\u00a0a\u00a0",
	"Token: \u00a0",
	"  \u00a0continued\v",
	"  continued  text",
	"\tcontinued",
	" Token: indented",
	"(cherry picked from commit 1)",
	"(cherry picked from commit",
	"prose",
	"# comment",
	"---",
	"",
	"  ",
];
const joined = (pieces: ReadonlyArray<string>) =>
	Arbitrary.array(Arbitrary.schema(Schema.Literals(pieces)), { maxLength: 40 }).pipe(
		Arbitrary.map((drawn) => drawn.join("")),
	);
const dense = joined(DENSE);
const block = Arbitrary.all([
	Arbitrary.schema(Schema.Literals(["feat: x\n\n", "feat: x\n\nbody\n\n", "feat: x\n", "\n# c\nfeat: x\n\n"])),
	Arbitrary.array(Arbitrary.schema(Schema.Literals(LINES)), { maxLength: 8 }),
	Arbitrary.schema(Schema.Literals(["", "\n", "\r\n", "\n\n# c\n"])),
]).pipe(Arbitrary.map(([head, lines, end]) => `${head}${lines.join("\n")}${end}`));

// A draw spawns git up to twice, as GitRef's parity does, so the timeout scales with the depth in the same way.
const timeout = Depth.pick({ sample: 30_000, full: 300_000 });
const runs = Depth.pick({ sample: 150, full: 2_000 });

describe("CommitMessage against git stripspace and git interpret-trailers", () => {
	it("the control: git is installed, cleans a message and reads its trailers", () => {
		const cleaned = gitCleaned("\nfeat: x  \n# c\n\n\nRefs #1\nSigned-off-by: A\n  B\n");
		assert.strictEqual(cleaned, "feat: x\n\nRefs #1\nSigned-off-by: A\n  B\n");
		assert.strictEqual(gitTrailers(cleaned), "Refs: 1\nSigned-off-by: A B\n");
		assert.strictEqual(gitTrailers("feat: x\n\nprose\nRefs #1\n"), "");
	});

	it.prop("its cleanup is `git stripspace -s`'s over dense messages", [dense], ([raw]) => cleanupAgrees(raw), {
		arbitrary: { runs, size: 40 },
		timeout,
	});

	it.prop("its footers are `git interpret-trailers --parse`'s over dense messages", [dense], ([raw]) => agrees(raw), {
		arbitrary: { runs, size: 40 },
		timeout,
	});

	it.prop(
		"its footers are `git interpret-trailers --parse`'s over last paragraphs of nearly trailers",
		[block],
		([raw]) => agrees(raw),
		{ arbitrary: { runs }, timeout },
	);

	// A block with a line git writes itself may hold three other lines for each trailer, and random draws rarely land on
	// that edge. A continuation counts as another line when the line it continues is no trailer.
	it("agrees on both sides of the quarter rule", () => {
		const read = (lines: ReadonlyArray<string>) => {
			const raw = `feat: x\n\n${lines.join("\n")}\n`;
			assert.isTrue(agrees(raw), JSON.stringify(raw));
			return CommitMessage.parse(raw).footers.length;
		};
		assert.strictEqual(read(["a", "b", "c", "Signed-off-by: A"]), 1);
		assert.strictEqual(read(["a", "b", "c", "d", "Signed-off-by: A"]), 0);
		assert.strictEqual(read(["a", " b", " c", "Signed-off-by: A"]), 1);
		assert.strictEqual(read(["a", " b", " c", " d", "Signed-off-by: A"]), 0);
		assert.strictEqual(read(["a", "Signed-off-by: A", " b", " c", " d"]), 1);
		assert.strictEqual(read(["a", "Refs #1"]), 0);
	});

	// What the generators leave out, held to the difference that CommitMessage documents.
	it("differs by design on BREAKING CHANGE, which git's grammar refuses", () => {
		const raw = "feat: x\n\nBREAKING CHANGE: y\n";
		assert.strictEqual(gitTrailers(gitCleaned(raw)), "");
		assert.strictEqual(trailersOf(CommitMessage.parse(raw)), "BREAKING CHANGE: y\n");
	});
});
