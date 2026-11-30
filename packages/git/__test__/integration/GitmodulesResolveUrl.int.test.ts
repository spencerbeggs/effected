// Gitmodules.resolveUrl held to the REAL `git submodule init`, which runs git's
// own relative_url (remote.c) and writes the result to submodule.<name>.url.
// One superproject holds a gitlink at `s`; each row writes `.gitmodules`' url,
// sets the base where git reads it (`remote.<default>.url`), clears the last
// answer, runs `submodule init` and reads what git wrote. A row where
// resolveUrl answers is equal to git's; a row where it answers none pins what
// git did instead (died, or wrote the named nonsense), so a git that changes
// either side fails here. Nothing touches the network: init clones nothing.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, assert, beforeAll, describe, it } from "@effect/vitest";
import { Option } from "effect";
import { Gitmodules } from "../../src/Gitmodules.js";

const SUITE_ENV = {
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_CONFIG_SYSTEM: "/dev/null",
	GIT_ALLOW_PROTOCOL: "file",
	GIT_AUTHOR_NAME: "Resolve Url",
	GIT_AUTHOR_EMAIL: "resolve@example.com",
	GIT_COMMITTER_NAME: "Resolve Url",
	GIT_COMMITTER_EMAIL: "resolve@example.com",
} as const;

let root: string;
let sup: string;

const git = (args: ReadonlyArray<string>) => {
	const result = spawnSync("git", ["-c", "init.defaultBranch=main", "-c", "commit.gpgsign=false", ...args], {
		cwd: sup,
		env: { PATH: process.env.PATH ?? "", HOME: root, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...SUITE_ENV },
		encoding: "utf8",
	});
	return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr };
};

const must = (args: ReadonlyArray<string>) => {
	const result = git(args);
	if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
	return result.stdout;
};

/** What `git submodule init` writes for `url` with the remotes in `remotes` configured; undefined when it fails. */
const initWith = (
	url: string,
	remotes: Readonly<Record<string, string>>,
	branchRemote?: string,
): string | undefined => {
	must(["config", "-f", ".gitmodules", "submodule.s.url", url]);
	for (const name of must(["remote"])
		.split("\n")
		.filter((line) => line !== ""))
		must(["remote", "remove", name]);
	for (const [name, value] of Object.entries(remotes)) must(["config", `remote.${name}.url`, value]);
	git(["config", "--unset-all", "branch.main.remote"]);
	if (branchRemote !== undefined) must(["config", "branch.main.remote", branchRemote]);
	git(["config", "--unset-all", "submodule.s.url"]);
	const init = git(["submodule", "init", "--", "s"]);
	if (init.status !== 0) return undefined;
	const written = git(["config", "--get", "submodule.s.url"]);
	return written.status === 0 ? written.stdout : undefined;
};

beforeAll(() => {
	root = mkdtempSync(join(tmpdir(), "effected-git-resolve-url-"));
	sup = join(root, "sup");
	mkdirSync(sup);
	must(["init", "-q"]);
	must(["config", "-f", ".gitmodules", "submodule.s.path", "s"]);
	must(["config", "-f", ".gitmodules", "submodule.s.url", "./placeholder"]);
	must(["update-index", "--add", "--cacheinfo", `160000,${"1".repeat(40)},s`]);
	must(["add", ".gitmodules"]);
	must(["commit", "-qm", "gitlink"]);
}, 60_000);

afterAll(() => {
	if (root) rmSync(root, { recursive: true, force: true });
});

/** Rows resolveUrl answers: git must write the same. */
const RESOLVED: ReadonlyArray<readonly [string, string]> = [
	["https://h/o/r.git", "../s.git"],
	["https://h/o/r.git", "../../s.git"],
	["https://h/o/r.git", "./s"],
	["https://h/o/r.git/", "../s"],
	["https://h/o/r", "../s/"],
	["https://h/o/r", "./../s"],
	["https://h/o/r", "../a/../s"],
	["https://h/o/r", "../"],
	["https://h", "./s"],
	["ssh://git@h:22/o/r.git", "../s.git"],
	["file:///srv/r", "../s"],
	["file:///srv/r", "../../s"],
	["git@h:o/r.git", "../s.git"],
	["git@h:o/r.git", "../../s.git"],
	["git@h:o/r.git/", "../s"],
	["h:r", "../s"],
	["h:r", "./s"],
	["h:", "./s"],
	["h:r", "../"],
	["h:/srv/r", "../s"],
	["h:/srv/r", "../../s"],
	["/srv/w/r", "../s"],
	["/srv/w/r/", "../s"],
	["/srv/r", "../../s"],
	["/srv/r", "./s/"],
	["up/r", "../s"],
	["up/r", "../../s"],
	["./up/r", "../s"],
	["../up/r", "../s"],
	["../up/r", "../../s"],
	["https://h/o/r", "https://other/x.git"],
	["https://h/o/r", "/abs/x.git"],
	// Only the leading ./ and ../ run is consumed; a backslash after it is appended verbatim, as git does.
	["https://h/o/r", "../a\\..\\x"],
];

/** Rows resolveUrl answers none: what git does instead, `undefined` when it dies. */
const UNRESOLVABLE: ReadonlyArray<readonly [string, string, string | undefined]> = [
	["https://h/r", "../../s", "https://s"],
	["https://h", "../s", "https://s"],
	["file:///srv/r", "../../../s", "file://s"],
	["h:/srv/r", "../../../s", "h:s"],
	["h:r", "../../s", ".:s"],
	["/srv/r", "../../../s", "s"],
	["up/r", "../../../s", undefined],
	["../up/r", "../../../s", undefined],
	["../../r", "../../s", "../s"],
	["/srv//r", "../../s", "/srv/s"],
	// init counts .\ and ..\ relative, but relative_url consumes only / on POSIX: the backslash text is joined as a name.
	["https://h/o/r", "..\\x", "https://h/o/r/..\\x"],
	["https://h/o/r", ".\\x", "https://h/o/r/.\\x"],
];

describe("Gitmodules.resolveUrl agrees with git submodule init", () => {
	it("on every row it resolves", () => {
		for (const [base, url] of RESOLVED) {
			const ours = Gitmodules.resolveUrl(base, url);
			assert.isTrue(Option.isSome(ours), `${base} + ${url}`);
			assert.strictEqual(initWith(url, { origin: base }), Option.getOrUndefined(ours), `${base} + ${url}`);
		}
	});

	it("answers none exactly where git dies or writes a URL the ../ steps do not mean", () => {
		for (const [base, url, gitWrites] of UNRESOLVABLE) {
			assert.deepStrictEqual(Gitmodules.resolveUrl(base, url), Option.none(), `${base} + ${url}`);
			assert.strictEqual(initWith(url, { origin: base }), gitWrites, `${base} + ${url}`);
		}
	});

	it("takes its base where git does: the branch's remote, else the only remote, else origin, else the work tree", () => {
		const url = "../s.git";
		const ours = (base: string) => Option.getOrUndefined(Gitmodules.resolveUrl(base, url));
		// The current branch's remote wins over origin.
		assert.strictEqual(initWith(url, { origin: "https://o/a/r", up: "https://u/b/r" }, "up"), ours("https://u/b/r"));
		// No branch remote and exactly one remote, not named origin: that one.
		assert.strictEqual(initWith(url, { up: "https://u/b/r" }), ours("https://u/b/r"));
		// Two remotes, no branch remote: origin.
		assert.strictEqual(initWith(url, { origin: "https://o/a/r", up: "https://u/b/r" }), ours("https://o/a/r"));
		// The value as written, the last of several, with no insteadOf applied.
		must(["config", "url.https://rewritten/.insteadOf", "gh:"]);
		initWith(url, { origin: "gh:first/r" });
		must(["config", "--add", "remote.origin.url", "gh:o/r"]);
		git(["config", "--unset-all", "submodule.s.url"]);
		must(["submodule", "init", "--", "s"]);
		assert.strictEqual(must(["config", "--get", "submodule.s.url"]), ours("gh:o/r"));
		must(["config", "--unset", "url.https://rewritten/.insteadOf"]);
		// No remote at all: the work tree, as git reports it.
		const top = must(["rev-parse", "--show-toplevel"]);
		assert.strictEqual(initWith(url, {}), ours(top));
	});
});
