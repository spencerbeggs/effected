import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Stream } from "effect";
import { ChildProcess } from "effect/process";

import type { GitInvocation } from "../src/GitCommand.js";
import { GitCommand } from "../src/GitCommand.js";
import { MISTYPED_PREFIXES } from "./mistypedSchemes.js";

/**
 * Asserts the argv/env/extendEnv/no-cwd shape shared by every `GitCommand`
 * constructor. `expectedRedacted` defaults to the raw argv — a constructor
 * with no sensitive positional must produce an element-wise identical
 * `redactedArgs`.
 *
 * A constructor carries NO environment and NO cwd: both are run-time context
 * the `Git` service applies at its single spawn choke point (#670). The
 * `env` assertion here is therefore a purity guard — a pin that leaks back
 * onto a pure constructor fails every one of these cases at once.
 */
const assertGitCommand = (
	invocation: GitInvocation,
	expectedArgs: ReadonlyArray<string>,
	expectedRedacted: ReadonlyArray<string> = expectedArgs,
): void => {
	const command = invocation.command;
	assert.isTrue(ChildProcess.isStandardCommand(command));
	if (!ChildProcess.isStandardCommand(command)) return;
	assert.strictEqual(command.command, "git");
	assert.deepStrictEqual(command.args, expectedArgs);
	assert.deepStrictEqual(invocation.redactedArgs, expectedRedacted);
	assert.isUndefined(command.options.env);
	assert.strictEqual(command.options.extendEnv, true);
	assert.isUndefined(command.options.cwd);
};

describe("GitCommand", () => {
	it("show builds `git show <ref>:<path>`", () => {
		assertGitCommand(GitCommand.show("HEAD", "package.json"), ["show", "HEAD:package.json"]);
	});

	it("diffFile pins the output-shaping flags", () => {
		assertGitCommand(GitCommand.diffFile("HEAD", "a.txt"), [
			"diff",
			"--no-color",
			"--no-ext-diff",
			"--no-textconv",
			"--src-prefix=a/",
			"--dst-prefix=b/",
			"--no-relative",
			"-U3",
			"--inter-hunk-context=0",
			"--indent-heuristic",
			"--submodule=short",
			"--diff-algorithm=myers",
			"HEAD",
			"--",
			"a.txt",
		]);
	});

	it("lsTree builds `git ls-tree -r -z <ref>`", () => {
		assertGitCommand(GitCommand.lsTree("HEAD"), ["ls-tree", "-r", "-z", "HEAD"]);
	});

	it("refExists builds `git cat-file -e <ref>`", () => {
		assertGitCommand(GitCommand.refExists("HEAD"), ["cat-file", "-e", "HEAD"]);
	});

	it("mergeBase builds `git merge-base <a> <b>`", () => {
		assertGitCommand(GitCommand.mergeBase("main", "feat/git"), ["merge-base", "main", "feat/git"]);
	});

	it("changedFiles builds `git diff --name-only -z --no-relative <base>...<head>`", () => {
		// --no-relative is explicit on the default branch so an inherited
		// diff.relative=true config cannot silently make the output cwd-relative.
		assertGitCommand(GitCommand.changedFiles("main", "feat/git"), [
			"diff",
			"--name-only",
			"-z",
			"--no-relative",
			"main...feat/git",
		]);
	});

	it("changedFiles with relative passes --relative before the range", () => {
		assertGitCommand(GitCommand.changedFiles("main", "feat/git", true), [
			"diff",
			"--name-only",
			"-z",
			"--relative",
			"main...feat/git",
		]);
	});

	it("unstagedChanges builds `git diff --name-only -z`, with an explicit --no-relative/--relative", () => {
		assertGitCommand(GitCommand.unstagedChanges(), ["diff", "--name-only", "-z", "--no-relative"]);
		assertGitCommand(GitCommand.unstagedChanges(true), ["diff", "--name-only", "-z", "--relative"]);
		assertGitCommand(GitCommand.unstagedChanges(false, "all"), [
			"diff",
			"--name-only",
			"-z",
			"--no-relative",
			"--ignore-submodules=all",
		]);
		assertGitCommand(GitCommand.unstagedChanges(true, "untracked"), [
			"diff",
			"--name-only",
			"-z",
			"--relative",
			"--ignore-submodules=untracked",
		]);
	});

	it("stagedChanges builds `git diff --name-only -z --cached`, with an explicit --no-relative/--relative", () => {
		assertGitCommand(GitCommand.stagedChanges(), ["diff", "--name-only", "-z", "--no-relative", "--cached"]);
		assertGitCommand(GitCommand.stagedChanges(true), ["diff", "--name-only", "-z", "--relative", "--cached"]);
	});

	it("untrackedFiles builds `git ls-files --others --exclude-standard -z`, adding --full-name when NOT relative", () => {
		// Default (repo-root-relative, matching the un-`--relative` diffs) carries
		// --full-name; the cwd-relative form (matching the --relative diffs) omits it.
		assertGitCommand(GitCommand.untrackedFiles(), ["ls-files", "--others", "--exclude-standard", "-z", "--full-name"]);
		assertGitCommand(GitCommand.untrackedFiles(true), ["ls-files", "--others", "--exclude-standard", "-z"]);
	});

	it("revParse builds `git rev-parse --verify <ref>`", () => {
		assertGitCommand(GitCommand.revParse("HEAD"), ["rev-parse", "--verify", "HEAD"]);
	});

	it("checkout without options is unchanged", () => {
		assertGitCommand(GitCommand.checkout("main"), ["checkout", "main"]);
	});

	it("checkout --detach places the flag before the ref", () => {
		assertGitCommand(GitCommand.checkout("FETCH_HEAD", true), ["checkout", "--detach", "FETCH_HEAD"]);
	});

	it("checkout --force and -B compose in checkout's order", () => {
		assertGitCommand(GitCommand.checkout("refs/remotes/origin/main", false, { force: true, branch: "main" }), [
			"checkout",
			"--force",
			"-B",
			"main",
			"refs/remotes/origin/main",
		]);
		assertGitCommand(GitCommand.checkout("abc", true, { force: true }), ["checkout", "--force", "--detach", "abc"]);
	});

	it("fetchRefspecs matches actions/checkout's fetch argv byte for byte", () => {
		assertGitCommand(
			GitCommand.fetchRefspecs("origin", ["+refs/heads/main:refs/remotes/origin/main"], {
				depth: 1,
				noTags: true,
				prune: true,
				noRecurseSubmodules: true,
				protocolVersion: 2,
				filter: "blob:none",
			}),
			[
				"-c",
				"protocol.version=2",
				"fetch",
				"--no-tags",
				"--prune",
				"--no-recurse-submodules",
				"--filter=blob:none",
				"--depth=1",
				"origin",
				"+refs/heads/main:refs/remotes/origin/main",
			],
		);
		assertGitCommand(GitCommand.fetchRefspecs("origin", ["a", "b"], { unshallow: true }), [
			"fetch",
			"--unshallow",
			"origin",
			"a",
			"b",
		]);
		assertGitCommand(GitCommand.fetchRefspecs("origin", ["a"]), ["fetch", "origin", "a"]);
	});

	it("fetchRefspecs masks a userinfo credential in the remote URL", () => {
		const invocation = GitCommand.fetchRefspecs("https://u:tok@h/r.git", ["+refs/heads/a:refs/remotes/origin/a"]);
		assert.isFalse(invocation.redactedArgs.join(" ").includes("tok"));
		assert.isFalse(invocation.scrub("fatal: https://u:tok@h/r.git failed").includes("tok"));
	});

	it("fetch builds remote-then-ref, with optional depth and tag keyword", () => {
		assertGitCommand(GitCommand.fetch("origin", "main"), ["fetch", "origin", "main"]);
		assertGitCommand(GitCommand.fetch("origin", "v1.0.0", 1, true), [
			"fetch",
			"--depth",
			"1",
			"origin",
			"tag",
			"v1.0.0",
		]);
	});

	it("fetch passes a full refspec through verbatim and places --unshallow before the remote", () => {
		// The refspec is never transformed: under a single-branch clone it is the
		// only spelling that creates the remote-tracking ref.
		assertGitCommand(GitCommand.fetch("origin", "+refs/heads/b:refs/remotes/origin/b"), [
			"fetch",
			"origin",
			"+refs/heads/b:refs/remotes/origin/b",
		]);
		assertGitCommand(GitCommand.fetch("origin", "main", undefined, false, true), [
			"fetch",
			"--unshallow",
			"origin",
			"main",
		]);
	});

	it("submoduleUpdate protocolVersion prefixes -c protocol.version=2", () => {
		assertGitCommand(GitCommand.submoduleUpdate(true, 1, [], { protocolVersion: 2 }), [
			"-c",
			"protocol.version=2",
			"submodule",
			"update",
			"--init",
			"--depth",
			"1",
		]);
	});

	it("submoduleUpdate composes --init, --depth and a -- pathspec", () => {
		assertGitCommand(GitCommand.submoduleUpdate(), ["submodule", "update"]);
		assertGitCommand(GitCommand.submoduleUpdate(true, 1, [".repos/effect"]), [
			"submodule",
			"update",
			"--init",
			"--depth",
			"1",
			"--",
			".repos/effect",
		]);
	});

	it("submoduleUpdate emits the full flag family in a pinned order, --no-fetch only on fetch: false", () => {
		// --checkout is the documented override for submodule.<name>.update=none;
		// each flag is independent and the emission order is stable.
		assertGitCommand(GitCommand.submoduleUpdate(false, undefined, [], { checkout: true }), [
			"submodule",
			"update",
			"--checkout",
		]);
		assertGitCommand(GitCommand.submoduleUpdate(false, undefined, [], { fetch: false }), [
			"submodule",
			"update",
			"--no-fetch",
		]);
		assertGitCommand(
			GitCommand.submoduleUpdate(true, 1, [".repos/effect"], {
				checkout: true,
				remote: true,
				fetch: false,
				recursive: true,
				force: true,
			}),
			[
				"submodule",
				"update",
				"--init",
				"--checkout",
				"--remote",
				"--no-fetch",
				"--recursive",
				"--force",
				"--depth",
				"1",
				"--",
				".repos/effect",
			],
		);
	});

	it("submoduleAdd puts url and path behind a literal --", () => {
		assertGitCommand(GitCommand.submoduleAdd("https://example.com/r.git", ".repos/r", 1), [
			"submodule",
			"add",
			"--depth",
			"1",
			"--",
			"https://example.com/r.git",
			".repos/r",
		]);
	});

	it("submoduleAdd places -b and --name before the separator", () => {
		assertGitCommand(
			GitCommand.submoduleAdd("https://example.com/r.git", ".repos/r", 1, { branch: "main", name: "docs" }),
			[
				"submodule",
				"add",
				"-b",
				"main",
				"--name",
				"docs",
				"--depth",
				"1",
				"--",
				"https://example.com/r.git",
				".repos/r",
			],
		);
	});

	it("clone builds every option in order, url and directory behind a literal --", () => {
		assertGitCommand(GitCommand.clone("/srv/r.git", "out"), ["clone", "--", "/srv/r.git", "out"]);
		assertGitCommand(
			GitCommand.clone("file:///srv/r.git", "out", {
				depth: 1,
				branch: "main",
				noCheckout: true,
				sparse: true,
				filter: "blob:none",
			}),
			[
				"clone",
				"--depth",
				"1",
				"--branch",
				"main",
				"--no-checkout",
				"--sparse",
				"--filter=blob:none",
				"--",
				"file:///srv/r.git",
				"out",
			],
		);
	});

	it("clone masks an embedded userinfo credential in the url", () => {
		assertGitCommand(
			GitCommand.clone("https://x-access-token:ghp_secret@github.com/a/r.git", "r"),
			["clone", "--", "https://x-access-token:ghp_secret@github.com/a/r.git", "r"],
			["clone", "--", "https://<redacted>@github.com/a/r.git", "r"],
		);
		assert.notInclude(GitCommand.clone("https://u:ghp_secret@h/r.git", "r").scrub("token ghp_secret"), "ghp_secret");
	});

	it("aheadBehind counts a symmetric range and ends the revisions with --", () => {
		assertGitCommand(GitCommand.aheadBehind("HEAD", "origin/main"), [
			"rev-list",
			"--left-right",
			"--count",
			"HEAD...origin/main",
			"--",
		]);
	});

	it("sparseCheckoutList and gitPath emit their argv", () => {
		assertGitCommand(GitCommand.sparseCheckoutList(), ["sparse-checkout", "list"]);
		assertGitCommand(GitCommand.gitPath("info/exclude"), ["rev-parse", "--git-path", "info/exclude"]);
		assertGitCommand(GitCommand.gitPaths(["MERGE_HEAD", "rebase-merge"]), [
			"rev-parse",
			"--git-path",
			"MERGE_HEAD",
			"--git-path",
			"rebase-merge",
		]);
		assertGitCommand(GitCommand.statePaths(["MERGE_HEAD", "REVERT_HEAD"]), [
			"rev-parse",
			"--git-path",
			"MERGE_HEAD",
			"--git-path",
			"REVERT_HEAD",
			"--show-ref-format",
		]);
		assertGitCommand(GitCommand.rootRefs(["CHERRY_PICK_HEAD", "REVERT_HEAD"]), [
			"for-each-ref",
			"--include-root-refs",
			"--format=%(refname)",
			"CHERRY_PICK_HEAD",
			"REVERT_HEAD",
		]);
	});

	it("sparseCheckoutDisable, lfsInstall, lfsFetch and lsRemoteSymref emit their argv", () => {
		assertGitCommand(GitCommand.sparseCheckoutDisable(), ["sparse-checkout", "disable"]);
		assertGitCommand(GitCommand.lfsInstall(false), ["lfs", "install"]);
		assertGitCommand(GitCommand.lfsInstall(true), ["lfs", "install", "--local"]);
		assertGitCommand(GitCommand.lfsFetch("origin", "refs/heads/main"), ["lfs", "fetch", "origin", "refs/heads/main"]);
		assertGitCommand(GitCommand.lsRemoteSymref("origin", "HEAD"), [
			"ls-remote",
			"--quiet",
			"--exit-code",
			"--symref",
			"origin",
			"HEAD",
		]);
	});

	it("lfsFetch and lsRemoteSymref mask an embedded userinfo credential in the remote", () => {
		assertGitCommand(
			GitCommand.lfsFetch("https://user:tok@example.com/r.git", "main"),
			["lfs", "fetch", "https://user:tok@example.com/r.git", "main"],
			["lfs", "fetch", "https://<redacted>@example.com/r.git", "main"],
		);
		assertGitCommand(
			GitCommand.lsRemoteSymref("https://user:tok@example.com/r.git", "HEAD"),
			["ls-remote", "--quiet", "--exit-code", "--symref", "https://user:tok@example.com/r.git", "HEAD"],
			["ls-remote", "--quiet", "--exit-code", "--symref", "https://<redacted>@example.com/r.git", "HEAD"],
		);
	});

	it("sparseCheckoutSet passes the cone flag explicitly in both branches", () => {
		assertGitCommand(GitCommand.sparseCheckoutSet(["src", "docs"], false), [
			"sparse-checkout",
			"set",
			"--no-cone",
			"src",
			"docs",
		]);
		assertGitCommand(GitCommand.sparseCheckoutSet(["src"], true), ["sparse-checkout", "set", "--cone", "src"]);
	});

	it("configSet writes a key, optionally into an explicit file — and masks the value in redactedArgs", () => {
		// The raw argv carries the real value (git needs it); the redacted argv
		// masks it wholesale — a config value can be a secret (#86).
		assertGitCommand(
			GitCommand.configSet("user.name", "Test"),
			["config", "user.name", "Test"],
			["config", "user.name", "<redacted>"],
		);
		assertGitCommand(
			GitCommand.configSet("submodule.a.shallow", "true", ".gitmodules"),
			["config", "-f", ".gitmodules", "submodule.a.shallow", "true"],
			["config", "-f", ".gitmodules", "submodule.a.shallow", "<redacted>"],
		);
	});

	it("configAdd appends behind --add and masks the value in redactedArgs", () => {
		assertGitCommand(
			GitCommand.configAdd("http.extraheader", "AUTHORIZATION: basic x"),
			["config", "--add", "http.extraheader", "AUTHORIZATION: basic x"],
			["config", "--add", "http.extraheader", "<redacted>"],
		);
		assertGitCommand(
			GitCommand.configAdd("a.b", "v", "f.cfg"),
			["config", "-f", "f.cfg", "--add", "a.b", "v"],
			["config", "-f", "f.cfg", "--add", "a.b", "<redacted>"],
		);
	});

	it("init places path behind a literal -- and emits the object format whenever it is set", () => {
		assertGitCommand(GitCommand.init("repo"), ["init", "--", "repo"]);
		// An explicit sha1 is honoured: GIT_DEFAULT_HASH or init.defaultObjectFormat may say otherwise.
		assertGitCommand(GitCommand.init("repo", { objectFormat: "sha1" }), ["init", "--object-format=sha1", "--", "repo"]);
		assertGitCommand(GitCommand.init("repo", { objectFormat: "sha256", initialBranch: "main" }), [
			"init",
			"--object-format=sha256",
			"--initial-branch=main",
			"--",
			"repo",
		]);
	});

	it("version is `git version`", () => {
		assertGitCommand(GitCommand.version(), ["version"]);
	});

	it("add stages paths behind a literal --", () => {
		assertGitCommand(GitCommand.add([".gitmodules", ".repos/r"]), ["add", "--", ".gitmodules", ".repos/r"]);
	});

	it("setCwd returns a NEW command and leaves the original untouched", () => {
		const original = GitCommand.show("HEAD", "package.json").command;
		const withCwd = ChildProcess.setCwd(original, "/repo");

		assert.notStrictEqual(withCwd, original);
		if (ChildProcess.isStandardCommand(original)) {
			assert.isUndefined(original.options.cwd);
		}
		if (ChildProcess.isStandardCommand(withCwd)) {
			assert.strictEqual(withCwd.options.cwd, "/repo");
		}
	});

	it("nameStatus builds the working-tree-vs-ref form when head is omitted", () => {
		assertGitCommand(GitCommand.nameStatus("abc123", undefined), [
			"diff",
			"--name-status",
			"-z",
			"--no-relative",
			"abc123",
		]);
	});

	it("nameStatus builds the base...head form when head is present, honoring relative", () => {
		assertGitCommand(GitCommand.nameStatus("main", "feat/x", true), [
			"diff",
			"--name-status",
			"-z",
			"--relative",
			"main...feat/x",
		]);
	});

	it("lsTree without a pathspec is unchanged", () => {
		assertGitCommand(GitCommand.lsTree("HEAD"), ["ls-tree", "-r", "-z", "HEAD"]);
	});

	it("lsTree appends the pathspec behind a literal --", () => {
		assertGitCommand(GitCommand.lsTree("HEAD", [".changeset", "docs"]), [
			"ls-tree",
			"-r",
			"-z",
			"HEAD",
			"--",
			".changeset",
			"docs",
		]);
	});

	it("defaultBranch probes the remote's symbolic HEAD quietly", () => {
		assertGitCommand(GitCommand.defaultBranch(), ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]);
		assertGitCommand(GitCommand.defaultBranch("upstream"), [
			"symbolic-ref",
			"--quiet",
			"--short",
			"refs/remotes/upstream/HEAD",
		]);
	});

	it("currentBranch builds `git rev-parse --abbrev-ref HEAD`", () => {
		assertGitCommand(GitCommand.currentBranch(), ["rev-parse", "--abbrev-ref", "HEAD"]);
	});

	it("repoRoot builds `git rev-parse --show-toplevel`", () => {
		assertGitCommand(GitCommand.repoRoot(), ["rev-parse", "--show-toplevel"]);
	});

	it("workTreeRoot builds `git rev-parse --show-toplevel --absolute-git-dir --is-inside-work-tree`", () => {
		assertGitCommand(GitCommand.workTreeRoot(), [
			"rev-parse",
			"--show-toplevel",
			"--absolute-git-dir",
			"--is-inside-work-tree",
		]);
	});

	it("commonDir builds `git rev-parse --path-format=absolute --git-common-dir`", () => {
		assertGitCommand(GitCommand.commonDir(), ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
	});

	it("treeIdentity builds `git rev-parse --show-toplevel --path-format=absolute --git-common-dir`", () => {
		assertGitCommand(GitCommand.treeIdentity(), [
			"rev-parse",
			"--show-toplevel",
			"--path-format=absolute",
			"--git-common-dir",
		]);
	});

	it("headRef builds `git symbolic-ref --quiet HEAD`", () => {
		assertGitCommand(GitCommand.headRef(), ["symbolic-ref", "--quiet", "HEAD"]);
	});

	it("upstream builds the fixed four-field for-each-ref format for one branch ref", () => {
		assertGitCommand(GitCommand.upstream("refs/heads/main"), [
			"for-each-ref",
			"--format=%(refname)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket)",
			"refs/heads/main",
		]);
	});

	it("upstreamOf builds the upstream format with the remote's name and ref on the end", () => {
		assertGitCommand(GitCommand.upstreamOf("refs/heads/main"), [
			"for-each-ref",
			"--format=%(refname)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(upstream:remotename)%00%(upstream:remoteref)",
			"refs/heads/main",
		]);
	});

	it("isAncestor builds `git merge-base --is-ancestor <a> <b>`", () => {
		assertGitCommand(GitCommand.isAncestor("main", "origin/main"), [
			"merge-base",
			"--is-ancestor",
			"main",
			"origin/main",
		]);
	});

	it("commitInfo builds a NUL-separated single-commit log format", () => {
		assertGitCommand(GitCommand.commitInfo(), ["log", "-1", "--format=%H%x00%G?%x00%B", "HEAD"]);
		assertGitCommand(GitCommand.commitInfo("v1.0.0"), ["log", "-1", "--format=%H%x00%G?%x00%B", "v1.0.0"]);
	});

	it("log builds the -z record format with --name-only and no pathspec by default", () => {
		assertGitCommand(GitCommand.log(), ["log", "-z", "--format=%x1e%H%x00%aI%x00%cI%x00%an%x00%ae", "--name-only"]);
	});

	it("log puts every flag before the `--` pathspec separator", () => {
		// Order is load-bearing: git reads everything after `--` as a path, so a
		// flag emitted late would be spawned as a filename.
		assertGitCommand(GitCommand.log(["src/Git.ts"], true, 5, true), [
			"log",
			"-z",
			"--format=%x1e%H%x00%aI%x00%cI%x00%an%x00%ae",
			"--name-only",
			"--follow",
			"--diff-merges=first-parent",
			"--max-count=5",
			"--",
			"src/Git.ts",
		]);
	});

	it("log emits --max-count=0 for limit 0 rather than dropping it", () => {
		// `0` is falsy: a truthiness test here would silently ask for the WHOLE
		// history when the caller asked for none of it.
		assertGitCommand(GitCommand.log([], false, 0), [
			"log",
			"-z",
			"--format=%x1e%H%x00%aI%x00%cI%x00%an%x00%ae",
			"--name-only",
			"--max-count=0",
		]);
	});

	it("configGet builds `git config --get <key>`", () => {
		assertGitCommand(GitCommand.configGet("user.signingkey"), ["config", "--get", "user.signingkey"]);
	});

	it("remoteUrl builds `git remote get-url <remote>`", () => {
		assertGitCommand(GitCommand.remoteUrl(), ["remote", "get-url", "origin"]);
	});

	it("status emits an explicit `--untracked-files=all` by default", () => {
		assertGitCommand(GitCommand.status(), ["status", "--porcelain", "-z", "--untracked-files=all"]);
	});

	it("status emits each untracked-files mode explicitly", () => {
		assertGitCommand(GitCommand.status("all"), ["status", "--porcelain", "-z", "--untracked-files=all"]);
		assertGitCommand(GitCommand.status("normal"), ["status", "--porcelain", "-z", "--untracked-files=normal"]);
		assertGitCommand(GitCommand.status("no"), ["status", "--porcelain", "-z", "--untracked-files=no"]);
	});

	describe("working-tree restore tier", () => {
		it("reset emits the mode flag explicitly, even for git's own default", () => {
			assertGitCommand(GitCommand.reset(), ["reset", "--mixed"]);
			assertGitCommand(GitCommand.reset("hard", "HEAD~1"), ["reset", "--hard", "HEAD~1"]);
			assertGitCommand(GitCommand.reset("soft", "abc123"), ["reset", "--soft", "abc123"]);
		});

		it("clean always passes --force, composing -d, -x and a -- pathspec", () => {
			assertGitCommand(GitCommand.clean(), ["clean", "--force"]);
			assertGitCommand(GitCommand.clean(true), ["clean", "--force", "-d"]);
			assertGitCommand(GitCommand.clean(true, true, ["dist"]), ["clean", "--force", "-d", "-x", "--", "dist"]);
			assertGitCommand(GitCommand.clean(true, true, [], true), ["clean", "--force", "--force", "-d", "-x"]);
		});

		it("restore puts paths behind a literal --, composing --source/--staged/--worktree", () => {
			assertGitCommand(GitCommand.restore(["."]), ["restore", "--", "."]);
			assertGitCommand(GitCommand.restore(["a.txt", "b.txt"], "HEAD", true, true), [
				"restore",
				"--source",
				"HEAD",
				"--staged",
				"--worktree",
				"--",
				"a.txt",
				"b.txt",
			]);
		});
	});

	describe("branch tier", () => {
		it("branchCreate builds `git branch <name> [<start>]` by default", () => {
			assertGitCommand(GitCommand.branchCreate("feat/x"), ["branch", "feat/x"]);
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main"), ["branch", "feat/x", "origin/main"]);
		});

		it("branchCreate with checkout builds `git checkout -b <name> [<start>]`", () => {
			assertGitCommand(GitCommand.branchCreate("feat/x", undefined, true), ["checkout", "-b", "feat/x"]);
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main", true), [
				"checkout",
				"-b",
				"feat/x",
				"origin/main",
			]);
		});

		it("branchCreate with force builds `git branch -f`, and with checkout `git checkout -B`", () => {
			// The four checkout x force combinations, exhaustively: force alone
			// adds -f to the branch form; force + checkout swaps -b for -B (the
			// one-invocation replacement for the delete-then-create longhand).
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main", false, false), [
				"branch",
				"feat/x",
				"origin/main",
			]);
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main", false, true), [
				"branch",
				"-f",
				"feat/x",
				"origin/main",
			]);
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main", true, false), [
				"checkout",
				"-b",
				"feat/x",
				"origin/main",
			]);
			assertGitCommand(GitCommand.branchCreate("feat/x", "origin/main", true, true), [
				"checkout",
				"-B",
				"feat/x",
				"origin/main",
			]);
		});

		it("branchDelete builds -d by default and -D when forced", () => {
			assertGitCommand(GitCommand.branchDelete("feat/x"), ["branch", "-d", "feat/x"]);
			assertGitCommand(GitCommand.branchDelete("feat/x", true), ["branch", "-D", "feat/x"]);
			assertGitCommand(GitCommand.branchDelete("origin/feat/x", true, true), ["branch", "-D", "-r", "origin/feat/x"]);
		});
	});

	describe("shallow tier", () => {
		it("isShallow builds `git rev-parse --is-shallow-repository`", () => {
			assertGitCommand(GitCommand.isShallow(), ["rev-parse", "--is-shallow-repository"]);
		});

		it("fetchUnshallow builds `git fetch --unshallow <remote>`", () => {
			assertGitCommand(GitCommand.fetchUnshallow(), ["fetch", "--unshallow", "origin"]);
			assertGitCommand(GitCommand.fetchUnshallow("upstream"), ["fetch", "--unshallow", "upstream"]);
		});

		it("fetchDeepen builds `git fetch --deepen=<n> <remote>` and masks a URL credential", () => {
			assertGitCommand(GitCommand.fetchDeepen(50), ["fetch", "--deepen=50", "origin"]);
			assertGitCommand(
				GitCommand.fetchDeepen(5, "https://x-access-token:ghp_secret@github.com/a/r.git"),
				["fetch", "--deepen=5", "https://x-access-token:ghp_secret@github.com/a/r.git"],
				["fetch", "--deepen=5", "https://<redacted>@github.com/a/r.git"],
			);
		});

		it("addingCommit puts the path after a literal -- so a dash-leading path is never an option", () => {
			assertGitCommand(GitCommand.addingCommit("-x.md"), [
				"log",
				"--diff-filter=AC",
				"--follow",
				"--max-count=1",
				"--format=%H%x00%P",
				"--",
				"-x.md",
			]);
		});
	});

	describe("submodule tier", () => {
		it("submoduleStatus composes --recursive and a -- pathspec", () => {
			assertGitCommand(GitCommand.submoduleStatus(), ["submodule", "status"]);
			assertGitCommand(GitCommand.submoduleStatus([".repos/effect"], true), [
				"submodule",
				"status",
				"--recursive",
				"--",
				".repos/effect",
			]);
		});

		it("submoduleInit scopes to a -- pathspec when given", () => {
			assertGitCommand(GitCommand.submoduleInit(), ["submodule", "init"]);
			assertGitCommand(GitCommand.submoduleInit([".repos/effect"]), ["submodule", "init", "--", ".repos/effect"]);
		});

		it("submoduleDeinit passes --force and either --all or a -- pathspec", () => {
			assertGitCommand(GitCommand.submoduleDeinit([".repos/effect"]), ["submodule", "deinit", "--", ".repos/effect"]);
			assertGitCommand(GitCommand.submoduleDeinit([], true, true), ["submodule", "deinit", "--force", "--all"]);
		});

		it("submoduleSync composes --recursive and a -- pathspec", () => {
			assertGitCommand(GitCommand.submoduleSync(), ["submodule", "sync"]);
			assertGitCommand(GitCommand.submoduleSync([".repos/effect"], true), [
				"submodule",
				"sync",
				"--recursive",
				"--",
				".repos/effect",
			]);
		});

		it("submoduleSetUrl puts path and url behind a literal --, masking url userinfo", () => {
			assertGitCommand(GitCommand.submoduleSetUrl(".repos/r", "https://example.com/r.git"), [
				"submodule",
				"set-url",
				"--",
				".repos/r",
				"https://example.com/r.git",
			]);
			assertGitCommand(
				GitCommand.submoduleSetUrl(".repos/r", "https://user:pass@example.com/r.git"),
				["submodule", "set-url", "--", ".repos/r", "https://user:pass@example.com/r.git"],
				["submodule", "set-url", "--", ".repos/r", "https://<redacted>@example.com/r.git"],
			);
		});

		it("submoduleSetBranch passes --branch, or --default when the branch is omitted", () => {
			assertGitCommand(GitCommand.submoduleSetBranch(".repos/r", "main"), [
				"submodule",
				"set-branch",
				"--branch",
				"main",
				"--",
				".repos/r",
			]);
			assertGitCommand(GitCommand.submoduleSetBranch(".repos/r"), [
				"submodule",
				"set-branch",
				"--default",
				"--",
				".repos/r",
			]);
		});

		it("submoduleAbsorbgitdirs scopes to a -- pathspec when given", () => {
			assertGitCommand(GitCommand.submoduleAbsorbgitdirs(), ["submodule", "absorbgitdirs"]);
			assertGitCommand(GitCommand.submoduleAbsorbgitdirs([".repos/r"]), [
				"submodule",
				"absorbgitdirs",
				"--",
				".repos/r",
			]);
		});

		it("submoduleForeach passes one shell command string, optionally --recursive", () => {
			assertGitCommand(GitCommand.submoduleForeach("git rev-parse HEAD"), [
				"submodule",
				"foreach",
				"git rev-parse HEAD",
			]);
			assertGitCommand(GitCommand.submoduleForeach("pwd", true), ["submodule", "foreach", "--recursive", "pwd"]);
		});
	});

	describe("remote tier", () => {
		it("lsRemote composes --heads/--tags before the remote and patterns after it", () => {
			assertGitCommand(GitCommand.lsRemote("origin"), ["ls-remote", "origin"]);
			assertGitCommand(GitCommand.lsRemote("origin", false, false, ["HEAD"], true), [
				"ls-remote",
				"--symref",
				"origin",
				"HEAD",
			]);
			assertGitCommand(GitCommand.lsRemote("origin", true, true, ["v*", "effect@*"]), [
				"ls-remote",
				"--heads",
				"--tags",
				"origin",
				"v*",
				"effect@*",
			]);
		});

		it("remoteAdd / remoteRemove / remoteSetUrl build the remote subcommands", () => {
			assertGitCommand(GitCommand.remoteAdd("up", "https://example.com/r.git"), [
				"remote",
				"add",
				"up",
				"https://example.com/r.git",
			]);
			assertGitCommand(GitCommand.remoteRemove("up"), ["remote", "remove", "up"]);
			assertGitCommand(GitCommand.remoteSetUrl("up", "https://example.com/r.git"), [
				"remote",
				"set-url",
				"up",
				"https://example.com/r.git",
			]);
		});
	});

	describe("stash tier", () => {
		it("stashPush composes --include-untracked, -m and a -- pathspec", () => {
			assertGitCommand(GitCommand.stashPush(), ["stash", "push"]);
			assertGitCommand(GitCommand.stashPush("wip", true, ["a.txt"]), [
				"stash",
				"push",
				"--include-untracked",
				"-m",
				"wip",
				"--",
				"a.txt",
			]);
		});

		it("stashPop / stashApply / stashDrop render an integer index as stash@{n}, or omit it", () => {
			assertGitCommand(GitCommand.stashPop(), ["stash", "pop"]);
			assertGitCommand(GitCommand.stashPop(1), ["stash", "pop", "stash@{1}"]);
			assertGitCommand(GitCommand.stashApply(0), ["stash", "apply", "stash@{0}"]);
			assertGitCommand(GitCommand.stashDrop(2), ["stash", "drop", "stash@{2}"]);
		});

		it("stashList pins the -z unit-separated format", () => {
			assertGitCommand(GitCommand.stashList(), ["stash", "list", "-z", "--format=%gd%x1f%H%x1f%gs"]);
		});
	});

	describe("refs tier", () => {
		it("branchList pins the NUL-separated format; --all wins over --remotes", () => {
			const format = "--format=%(HEAD)%00%(refname:short)%00%(objectname)";
			assertGitCommand(GitCommand.branchList(), ["branch", "--list", format]);
			assertGitCommand(GitCommand.branchList(true), ["branch", "--list", "--remotes", format]);
			assertGitCommand(GitCommand.branchList(true, true), ["branch", "--list", "--all", format]);
		});

		it("tagCreate composes --force and -m before the name, the start ref after it", () => {
			assertGitCommand(GitCommand.tagCreate("v1"), ["tag", "v1"]);
			assertGitCommand(GitCommand.tagCreate("v1", "abc123", "release v1", true), [
				"tag",
				"--force",
				"-m",
				"release v1",
				"v1",
				"abc123",
			]);
		});

		it("tagDelete / tagList build the tag subcommands", () => {
			assertGitCommand(GitCommand.tagDelete("v1"), ["tag", "--delete", "v1"]);
			assertGitCommand(GitCommand.tagList(), ["tag", "--list"]);
			assertGitCommand(GitCommand.tagList("v*"), ["tag", "--list", "v*"]);
		});

		it("forEachRef pins the refname/objectname/objecttype format, patterns after it", () => {
			assertGitCommand(GitCommand.forEachRef(), [
				"for-each-ref",
				"--format=%(refname)%00%(objectname)%00%(objecttype)",
			]);
			assertGitCommand(GitCommand.forEachRef(["refs/tags"]), [
				"for-each-ref",
				"--format=%(refname)%00%(objectname)%00%(objecttype)",
				"refs/tags",
			]);
		});

		it("revList composes --max-count and --first-parent before the ref", () => {
			assertGitCommand(GitCommand.revList("HEAD"), ["rev-list", "HEAD"]);
			assertGitCommand(GitCommand.revList("main..feat", 5, true), [
				"rev-list",
				"--max-count=5",
				"--first-parent",
				"main..feat",
			]);
		});
	});

	describe("history tier", () => {
		it("commit rides the message behind -m, flags and --author= before it", () => {
			assertGitCommand(GitCommand.commit("one line"), ["commit", "-m", "one line"]);
			assertGitCommand(GitCommand.commit("msg", true, true, true, "A <a@b.c>"), [
				"commit",
				"--all",
				"--allow-empty",
				"--amend",
				"--author=A <a@b.c>",
				"-m",
				"msg",
			]);
		});

		it("commit spells sign as --gpg-sign or --no-gpg-sign before -m, and passes neither when left out", () => {
			assertGitCommand(GitCommand.commit("msg", false, false, false, undefined, true), [
				"commit",
				"--gpg-sign",
				"-m",
				"msg",
			]);
			assertGitCommand(GitCommand.commit("msg", false, false, false, undefined, false), [
				"commit",
				"--no-gpg-sign",
				"-m",
				"msg",
			]);
			assertGitCommand(GitCommand.commit("msg", false, false, false, undefined, undefined), ["commit", "-m", "msg"]);
		});

		it("configListWithScope pins --includes beside --show-scope -z", () => {
			assertGitCommand(GitCommand.configListWithScope(), ["config", "--list", "--includes", "--show-scope", "-z"]);
		});

		it("unmergedFiles lists the index's unmerged stages NUL-terminated with root-relative paths", () => {
			assertGitCommand(GitCommand.unmergedFiles(), ["ls-files", "--unmerged", "-z", "--full-name", "--", ":/"]);
		});

		it("intentToAdd and workTreePatch keep the index whole and render excludes as root-relative globs", () => {
			const excludes = [":(exclude,top,glob)**/index.md", ":(exclude,top,glob)docs"];
			assertGitCommand(GitCommand.intentToAdd(), ["-c", "core.splitIndex=false", "add", "--intent-to-add", "--", ":/"]);
			assertGitCommand(GitCommand.intentToAdd(["**/index.md", "docs"]), [
				"-c",
				"core.splitIndex=false",
				"add",
				"--intent-to-add",
				"--",
				":/",
				...excludes,
			]);
			assertGitCommand(GitCommand.workTreePatch("HEAD", ["**/index.md", "docs"]), [
				"-c",
				"core.splitIndex=false",
				"diff",
				"--binary",
				"--full-index",
				"-U3",
				"--no-color",
				"--no-ext-diff",
				"--no-textconv",
				"--src-prefix=a/",
				"--dst-prefix=b/",
				"--no-relative",
				"--find-renames",
				"--submodule=short",
				"HEAD",
				"--",
				":/",
				...excludes,
			]);
		});

		it("apply adds --check and -R on request, after the flags it already had", () => {
			assert.deepStrictEqual(GitCommand.apply("x", true, true, true, true).command.args, [
				"apply",
				"--whitespace=nowarn",
				"--3way",
				"--index",
				"--check",
				"-R",
			]);
			assert.deepStrictEqual(GitCommand.apply("x", false, false, true).command.args, [
				"apply",
				"--whitespace=nowarn",
				"--check",
			]);
			assert.deepStrictEqual(GitCommand.apply("x", false, false, false, true).command.args, [
				"apply",
				"--whitespace=nowarn",
				"-R",
			]);
			assertGitCommand(GitCommand.applyNumstat("x"), ["apply", "--numstat", "-z"]);
			assertGitCommand(GitCommand.applyNumstat("x", true), ["apply", "--numstat", "-z", "-R"]);
		});

		it("push spells an explicit lease as one --force-with-lease=<ref>:<sha> token, in place of the bare flag", () => {
			const sha = "a".repeat(40);
			assertGitCommand(
				GitCommand.push("origin", "HEAD:refs/heads/x", false, true, false, false, { ref: "refs/heads/x", sha }),
				["push", `--force-with-lease=refs/heads/x:${sha}`, "origin", "HEAD:refs/heads/x"],
			);
			// No sha: the ref must not exist yet.
			assertGitCommand(
				GitCommand.push("origin", "HEAD:refs/heads/x", false, false, false, false, { ref: "refs/heads/x" }),
				["push", "--force-with-lease=refs/heads/x:", "origin", "HEAD:refs/heads/x"],
			);
			// A URL remote keeps its credential mask beside the lease.
			assertGitCommand(
				GitCommand.push("https://user:tok@host/r.git", undefined, false, false, false, false, { ref: "main", sha }),
				["push", `--force-with-lease=main:${sha}`, "https://user:tok@host/r.git"],
				["push", `--force-with-lease=main:${sha}`, "https://<redacted>@host/r.git"],
			);
		});

		it("the object reads feed the name on stdin and never read a replace ref", () => {
			assertGitCommand(GitCommand.objectInfo("--help"), ["--no-replace-objects", "cat-file", "--batch-check"]);
			assertGitCommand(GitCommand.readObject("a".repeat(40)), ["--no-replace-objects", "cat-file", "--batch"]);
			assert.isDefined(GitCommand.objectInfo("HEAD").command.options.stdin);
		});

		it("hashObject and hashFile write only with -w, and keep a path behind --path= or --", () => {
			assertGitCommand(GitCommand.hashObject("x"), ["hash-object", "-t", "blob", "--stdin"]);
			assertGitCommand(GitCommand.hashObject("x", "commit", true, "-p.txt"), [
				"hash-object",
				"-t",
				"commit",
				"-w",
				"--path=-p.txt",
				"--stdin",
			]);
			assertGitCommand(GitCommand.hashFile("-w"), ["hash-object", "-t", "blob", "--", "-w"]);
			assertGitCommand(GitCommand.hashFile("f.txt", true), ["hash-object", "-t", "blob", "-w", "--", "f.txt"]);
		});

		it("the checkoutExpecting steps: entries ride stdin, the refresh reads every entry, the switch is a two-way merge", () => {
			const info = GitCommand.indexInfo([
				{ path: "-a b\n.txt", mode: "100755", oid: "a".repeat(40) },
				{ path: "gone.txt", mode: "0", oid: "0".repeat(40) },
			]);
			assertGitCommand(info, ["update-index", "-z", "--index-info"]);
			assert.isDefined(info.command.options.stdin);
			assertGitCommand(GitCommand.refreshIndex(), ["update-index", "-q", "--really-refresh"]);
			assertGitCommand(GitCommand.modifiedFiles(), [
				"ls-files",
				"--modified",
				"--deleted",
				"-t",
				"-z",
				"--full-name",
				"--",
				":/",
			]);
			assertGitCommand(GitCommand.readTree("HEAD"), ["read-tree", "HEAD"]);
			assertGitCommand(GitCommand.writeTree(), ["write-tree", "--missing-ok"]);
			// No --reset and no --force anywhere: the merge form is what makes git check each file before writing it.
			assertGitCommand(GitCommand.readTreeSwitch("a".repeat(40), "b".repeat(40), "/repo/.git/index"), [
				"read-tree",
				"-m",
				"-u",
				"--index-output=/repo/.git/index",
				"a".repeat(40),
				"b".repeat(40),
			]);
		});

		it("conflictMarkers pins every grep setting and matches each path literally from the root", () => {
			const base = [
				"-c",
				"grep.fallbackToNoIndex=false",
				"grep",
				"-n",
				"-z",
				"-I",
				"--no-color",
				"--no-column",
				"--full-name",
				"--no-recurse-submodules",
			];
			const pattern = ["-E", "-e", "^(<<<<<<<|=======|>>>>>>>|\\|\\|\\|\\|\\|\\|\\|)([[:space:]]|$)", "--"];
			assertGitCommand(GitCommand.conflictMarkers(), [...base, ...pattern, ":/"]);
			assertGitCommand(GitCommand.conflictMarkers(["a*.txt", "docs"], true), [
				...base,
				"--untracked",
				...pattern,
				":(top,literal)a*.txt",
				":(top,literal)docs",
			]);
		});

		it.effect("apply pins --whitespace=nowarn, adds --3way and --index on request, and feeds the patch as bytes", () =>
			Effect.gen(function* () {
				const patch = Uint8Array.from([0x64, 0xe9, 0x0a]);
				const invocation = GitCommand.apply(patch, true, true);
				assert.deepStrictEqual(invocation.command.args, ["apply", "--whitespace=nowarn", "--3way", "--index"]);
				assert.deepStrictEqual(GitCommand.apply("x").command.args, ["apply", "--whitespace=nowarn"]);
				const stdin = invocation.command.options.stdin;
				assert.isTrue(Stream.isStream(stdin));
				if (!Stream.isStream(stdin)) return;
				const chunks = yield* Stream.runCollect(stdin as Stream.Stream<Uint8Array>);
				assert.deepStrictEqual(chunks, [patch]);
			}),
		);

		it("push composes force/lease/tags/upstream flags before remote and refspec", () => {
			assertGitCommand(GitCommand.push("origin"), ["push", "origin"]);
			assertGitCommand(GitCommand.push("origin", "main:main", false, true, true, true), [
				"push",
				"--force-with-lease",
				"--tags",
				"--set-upstream",
				"origin",
				"main:main",
			]);
			assertGitCommand(GitCommand.push("origin", "main", true), ["push", "--force", "origin", "main"]);
		});

		it("pull always spells --rebase or a pull.rebase=false config pair, then --ff-only, before remote and ref", () => {
			// A merge rides command-line config, not --no-rebase, which would downgrade a configured pull.ff=only.
			assertGitCommand(GitCommand.pull("origin"), ["-c", "pull.rebase=false", "pull", "origin"]);
			// The current branch's own setting is read first, so a merge pins it too.
			assertGitCommand(GitCommand.pull("origin", undefined, false, false, undefined, "feat/x"), [
				"-c",
				"pull.rebase=false",
				"-c",
				"branch.feat/x.rebase=false",
				"pull",
				"origin",
			]);
			// A branch name holding `=` cannot be spelled as -c; it is left out.
			assertGitCommand(GitCommand.pull("origin", undefined, false, false, undefined, "a=b"), [
				"-c",
				"pull.rebase=false",
				"pull",
				"origin",
			]);
			assertGitCommand(GitCommand.pull("origin", "main", true, true), [
				"pull",
				"--rebase",
				"--ff-only",
				"origin",
				"main",
			]);
		});
	});

	describe("config tier", () => {
		it("configList / configGetAll pin -z and scope to -f when a file is given", () => {
			assertGitCommand(GitCommand.configList(), ["config", "--list", "-z"]);
			assertGitCommand(GitCommand.configList(".gitmodules"), ["config", "-f", ".gitmodules", "--list", "-z"]);
		});

		it("emits a scope flag only when one is asked for, so the default stays the merged read", () => {
			// No scope must NOT become --local: the merged read is the documented
			// default and silently narrowing it would change every existing
			// caller's answer.
			assertGitCommand(GitCommand.configList(undefined, "local"), ["config", "--local", "--list", "-z"]);
			assertGitCommand(GitCommand.configList(undefined, "global"), ["config", "--global", "--list", "-z"]);
			assertGitCommand(GitCommand.configList(undefined, "system"), ["config", "--system", "--list", "-z"]);
			assertGitCommand(GitCommand.configList(undefined, "worktree"), ["config", "--worktree", "--list", "-z"]);
			assertGitCommand(GitCommand.configGet("user.name", "local"), ["config", "--local", "--get", "user.name"]);
			assertGitCommand(GitCommand.configGet("user.name"), ["config", "--get", "user.name"]);
			assertGitCommand(GitCommand.configGetAll("remote.origin.fetch"), [
				"config",
				"--get-all",
				"-z",
				"remote.origin.fetch",
			]);
			assertGitCommand(GitCommand.configGetAll("submodule.a.url", ".gitmodules"), [
				"config",
				"-f",
				".gitmodules",
				"--get-all",
				"-z",
				"submodule.a.url",
			]);
		});

		it("configUnset picks --unset or --unset-all", () => {
			assertGitCommand(GitCommand.configUnset("a.b"), ["config", "--unset", "a.b"]);
			assertGitCommand(GitCommand.configUnset("a.b", ".gitmodules", true), [
				"config",
				"-f",
				".gitmodules",
				"--unset-all",
				"a.b",
			]);
		});

		it("configRemoveSection places --remove-section ahead of the section, after an optional -f", () => {
			assertGitCommand(GitCommand.configRemoveSection("submodule.vendored"), [
				"config",
				"--remove-section",
				"submodule.vendored",
			]);
			assertGitCommand(GitCommand.configRemoveSection("submodule.vendored", ".gitmodules"), [
				"config",
				"-f",
				".gitmodules",
				"--remove-section",
				"submodule.vendored",
			]);
		});

		it("configRenameSection places --rename-section ahead of old-then-new, after an optional -f", () => {
			assertGitCommand(GitCommand.configRenameSection("submodule.old", "submodule.new"), [
				"config",
				"--rename-section",
				"submodule.old",
				"submodule.new",
			]);
			assertGitCommand(GitCommand.configRenameSection("submodule.old", "submodule.new", ".gitmodules"), [
				"config",
				"-f",
				".gitmodules",
				"--rename-section",
				"submodule.old",
				"submodule.new",
			]);
		});
	});

	describe("misc tier", () => {
		it("rm composes --cached/-r/--force ahead of a literal -- pathspec", () => {
			assertGitCommand(GitCommand.rm(["a.txt"]), ["rm", "--", "a.txt"]);
			assertGitCommand(GitCommand.rm([".repos/r"], true, true, true), [
				"rm",
				"--cached",
				"-r",
				"--force",
				"--",
				".repos/r",
			]);
		});

		it("mv places source and destination behind a literal --", () => {
			assertGitCommand(GitCommand.mv("a.txt", "b.txt"), ["mv", "--", "a.txt", "b.txt"]);
			assertGitCommand(GitCommand.mv("a.txt", "b.txt", true), ["mv", "--force", "--", "a.txt", "b.txt"]);
		});

		it.effect("checkIgnore uses the --stdin -z form: no caller path ever enters the argv", () =>
			Effect.gen(function* () {
				const invocation = GitCommand.checkIgnore(["ig.txt", "path with space.txt"]);
				assertGitCommand(invocation, ["check-ignore", "-z", "--stdin"]);
				// The paths ride stdin as NUL-TERMINATED records (every path,
				// including the last, is followed by a NUL) — baked into the pure
				// command value, never entering the argv.
				const stdin = invocation.command.options.stdin;
				assert.isDefined(stdin);
				assert.isFalse(typeof stdin === "string");
				if (stdin === undefined || typeof stdin === "string") return;
				const chunks = yield* Stream.runCollect(stdin as Stream.Stream<Uint8Array>);
				const decoded = new TextDecoder().decode(
					chunks.reduce((acc, chunk) => {
						const merged = new Uint8Array(acc.length + chunk.length);
						merged.set(acc);
						merged.set(chunk, acc.length);
						return merged;
					}, new Uint8Array(0)),
				);
				assert.strictEqual(decoded, "ig.txt\0path with space.txt\0");
			}),
		);

		it("worktreeAdd / worktreeList / worktreeRemove build the worktree subcommands", () => {
			assertGitCommand(GitCommand.worktreeAdd("../wt"), ["worktree", "add", "../wt"]);
			assertGitCommand(GitCommand.worktreeAdd("../wt", "HEAD", true, true), [
				"worktree",
				"add",
				"--force",
				"--detach",
				"../wt",
				"HEAD",
			]);
			assertGitCommand(GitCommand.worktreeList(), ["worktree", "list", "--porcelain", "-z"]);
			assertGitCommand(GitCommand.worktreeRemove("../wt"), ["worktree", "remove", "../wt"]);
			assertGitCommand(GitCommand.worktreeRemove("../wt", true), ["worktree", "remove", "--force", "../wt"]);
		});

		it("lsFiles pins --stage -v -z and scopes to a -- pathspec when given", () => {
			assertGitCommand(GitCommand.lsFiles(), ["ls-files", "--stage", "-v", "-z"]);
			assertGitCommand(GitCommand.lsFiles([".repos/effect"]), [
				"ls-files",
				"--stage",
				"-v",
				"-z",
				"--",
				".repos/effect",
			]);
		});

		it("ignoredFiles lists ignored untracked paths, --directory on request, --full-name unless relative", () => {
			const base = ["ls-files", "--others", "--ignored", "--exclude-standard", "-z"];
			assertGitCommand(GitCommand.ignoredFiles(), [...base, "--full-name"]);
			assertGitCommand(GitCommand.ignoredFiles(true), base);
			assertGitCommand(GitCommand.ignoredFiles(false, true), [...base, "--directory", "--full-name"]);
		});

		it("gitDir is rev-parse --absolute-git-dir", () => {
			assertGitCommand(GitCommand.gitDir(), ["rev-parse", "--absolute-git-dir"]);
		});

		it("stamp is one rev-parse: the index path, HEAD's commit and HEAD's refname", () => {
			assertGitCommand(GitCommand.stamp(), [
				"rev-parse",
				"--path-format=absolute",
				"--git-path",
				"index",
				"--revs-only",
				"HEAD",
				"--symbolic-full-name",
				"HEAD",
			]);
		});

		it("fetch and pull spell each recursion choice, and pass no flag when it is left to git", () => {
			assertGitCommand(GitCommand.fetch("origin", "main"), ["fetch", "origin", "main"]);
			assertGitCommand(GitCommand.fetch("origin", "main", undefined, false, false, true), [
				"fetch",
				"--recurse-submodules=yes",
				"origin",
				"main",
			]);
			assertGitCommand(GitCommand.fetch("origin", "main", undefined, false, false, "on-demand"), [
				"fetch",
				"--recurse-submodules=on-demand",
				"origin",
				"main",
			]);
			assertGitCommand(GitCommand.fetch("origin", "main", undefined, false, false, false), [
				"fetch",
				"--no-recurse-submodules",
				"origin",
				"main",
			]);
			assertGitCommand(GitCommand.pull("origin", "main", false, true, false), [
				"-c",
				"pull.rebase=false",
				"pull",
				"--ff-only",
				"--no-recurse-submodules",
				"origin",
				"main",
			]);
			assertGitCommand(GitCommand.pull("origin"), ["-c", "pull.rebase=false", "pull", "origin"]);
		});
	});

	describe("redaction masks (#86)", () => {
		it("lsRemote masks an embedded userinfo credential in a URL remote", () => {
			assertGitCommand(
				GitCommand.lsRemote("https://user:tok@example.com/r.git", false, true),
				["ls-remote", "--tags", "https://user:tok@example.com/r.git"],
				["ls-remote", "--tags", "https://<redacted>@example.com/r.git"],
			);
		});

		it("remoteAdd and remoteSetUrl mask an embedded userinfo credential in the url", () => {
			assertGitCommand(
				GitCommand.remoteAdd("up", "https://user:tok@example.com/r.git"),
				["remote", "add", "up", "https://user:tok@example.com/r.git"],
				["remote", "add", "up", "https://<redacted>@example.com/r.git"],
			);
			assertGitCommand(
				GitCommand.remoteSetUrl("up", "https://user:tok@example.com/r.git"),
				["remote", "set-url", "up", "https://user:tok@example.com/r.git"],
				["remote", "set-url", "up", "https://<redacted>@example.com/r.git"],
			);
		});

		it("push and pull mask an embedded userinfo credential in a URL remote", () => {
			assertGitCommand(
				GitCommand.push("https://x-access-token:ghp_secret@github.com/a/r.git", "main"),
				["push", "https://x-access-token:ghp_secret@github.com/a/r.git", "main"],
				["push", "https://<redacted>@github.com/a/r.git", "main"],
			);
			assertGitCommand(
				GitCommand.pull("https://x-access-token:ghp_secret@github.com/a/r.git", "main"),
				["-c", "pull.rebase=false", "pull", "https://x-access-token:ghp_secret@github.com/a/r.git", "main"],
				["-c", "pull.rebase=false", "pull", "https://<redacted>@github.com/a/r.git", "main"],
			);
		});
		it("fetch masks an embedded userinfo credential in the remote, and only then", () => {
			// A plain remote name (the common case) is untouched — full debuggability.
			assertGitCommand(GitCommand.fetch("origin", "main"), ["fetch", "origin", "main"]);
			// A URL remote with embedded credentials keeps everything BUT the userinfo.
			assertGitCommand(
				GitCommand.fetch("https://x-access-token:ghp_secret@github.com/a/r.git", "main"),
				["fetch", "https://x-access-token:ghp_secret@github.com/a/r.git", "main"],
				["fetch", "https://<redacted>@github.com/a/r.git", "main"],
			);
		});

		it("submoduleAdd masks an embedded userinfo credential in the url", () => {
			assertGitCommand(
				GitCommand.submoduleAdd("https://user:pass@example.com/r.git", ".repos/r"),
				["submodule", "add", "--", "https://user:pass@example.com/r.git", ".repos/r"],
				["submodule", "add", "--", "https://<redacted>@example.com/r.git", ".repos/r"],
			);
		});

		it("fetchUnshallow masks an embedded userinfo credential in a URL remote", () => {
			assertGitCommand(
				GitCommand.fetchUnshallow("https://x-access-token:ghp_secret@github.com/a/r.git"),
				["fetch", "--unshallow", "https://x-access-token:ghp_secret@github.com/a/r.git"],
				["fetch", "--unshallow", "https://<redacted>@github.com/a/r.git"],
			);
		});

		it("a password containing a literal @ is masked whole — no credential tail survives", () => {
			// URL authorities split at the LAST @ before the first path slash; a
			// first-@ mask would leave `ss@github.com...` (the password tail) in
			// redactedArgs, which classify persists into GitCommandError.
			assertGitCommand(
				GitCommand.push("https://user:p@ss@github.com/a/r.git", "main"),
				["push", "https://user:p@ss@github.com/a/r.git", "main"],
				["push", "https://<redacted>@github.com/a/r.git", "main"],
			);
		});

		// The userinfo ends at the LAST `@` (GitRemote's rule), because an
		// unencoded password may itself hold `/`. A path-embedded `@` is
		// indistinguishable from `user:pa/ss@host`, so it over-redacts: the
		// safe direction, at the cost of the host in the diagnostic.
		it("a path-embedded @ over-redacts rather than risk a password holding /", () => {
			assertGitCommand(
				GitCommand.fetch("https://host:8080/a@b", "main"),
				["fetch", "https://host:8080/a@b", "main"],
				["fetch", "https://<redacted>@b", "main"],
			);
		});

		it("a password holding /, @, ? or : is masked whole", () => {
			for (const password of ["pa/ss", "p@ss", "p?ss", "p:ss", "a/b@c?d#e"]) {
				const url = `https://u:${password}@example.com/r.git`;
				assertGitCommand(
					GitCommand.remoteAdd("up", url),
					["remote", "add", "up", url],
					["remote", "add", "up", "https://<redacted>@example.com/r.git"],
				);
			}
		});

		it("a transport-prefixed URL is masked inside its address", () => {
			const url = "persistent::https://u:s3cret@host/r";
			assertGitCommand(
				GitCommand.remoteAdd("up", url),
				["remote", "add", "up", url],
				["remote", "add", "up", "persistent::https://<redacted>@host/r"],
			);
		});

		it("a query string is masked; an scp remote and a remote name are untouched", () => {
			assertGitCommand(
				GitCommand.fetch("https://host/r.git?token=abc", "main"),
				["fetch", "https://host/r.git?token=abc", "main"],
				["fetch", "https://host/r.git?<redacted>", "main"],
			);
			assertGitCommand(GitCommand.fetch("git@github.com:o/n.git", "main"), ["fetch", "git@github.com:o/n.git", "main"]);
			assertGitCommand(GitCommand.fetch("origin", "main"), ["fetch", "origin", "main"]);
		});

		it("a credential-free url passes through redactedArgs untouched", () => {
			assertGitCommand(GitCommand.submoduleAdd("https://example.com/r.git", ".repos/r"), [
				"submodule",
				"add",
				"--",
				"https://example.com/r.git",
				".repos/r",
			]);
		});
	});
});

describe("GitCommand redaction — the form-independent credential backstop", () => {
	// The reviewer's fuzz survivors were all one shape: a credential URL whose
	// scheme separator is mistyped, so it parses as a transport, scp or path
	// form rather than a URL — and git echoes it to stderr verbatim.
	const PREFIXES = MISTYPED_PREFIXES;
	const CREDENTIALS = ["u:S3CRET", "x-access-token:ghp_S3CRET", ":S3CRET", "u:pa/S3CRET", "u:p@S3CRET", "u:S3C?R#ET"];
	const SUFFIXES = ["@github.com/o/r", "@h", "@h:o/r", "@h?x=1"];
	const redacted = (value: string): string => GitCommand.fetch(value, "main").redactedArgs[1] ?? "";

	for (const prefix of PREFIXES) {
		it(`masks every credential behind ${JSON.stringify(prefix)}`, () => {
			for (const credential of CREDENTIALS) {
				for (const suffix of SUFFIXES) {
					const value = `${prefix}${credential}${suffix}`;
					const out = redacted(value);
					assert.notInclude(out, "S3C", value);
					assert.include(out, "<redacted>", value);
				}
			}
		});
	}

	it("pins the reviewer's confirmed cases", () => {
		assert.strictEqual(redacted("https:://u:tok3n@github.com/o/r"), "https:://<redacted>@github.com/o/r");
		assert.strictEqual(redacted("https:/u:tok@h/r"), "https:/<redacted>@h/r");
		assert.strictEqual(redacted("//u:tok@h/r"), "//<redacted>@h/r");
		assert.strictEqual(redacted("u:s3cret@host:repo"), "u:<redacted>@host:repo");
		assert.strictEqual(redacted("u:pw@h://x"), "<redacted>://x");
	});

	// Accepted over-masking, pinned so it stays deliberate: an `@` in a URL path
	// is read as userinfo (the host is lost), and an scp path's `@` pulls the
	// path before it into the mask.
	it("over-masks an @ in a URL path or an scp path, by design", () => {
		assert.strictEqual(redacted("https://h/pkg@1.0/r.git"), "https://<redacted>@1.0/r.git");
		assert.strictEqual(redacted("git@host:o/n@v1"), "git@host:<redacted>@v1");
	});

	it("leaves a plain scp remote, a remote name and a credential-free URL untouched", () => {
		assert.strictEqual(redacted("git@github.com:o/n.git"), "git@github.com:o/n.git");
		assert.strictEqual(redacted("origin"), "origin");
		assert.strictEqual(redacted("https://github.com/o/n.git"), "https://github.com/o/n.git");
	});
});

describe("GitInvocation serialization", () => {
	const urlSecret = "s3cretTokenValue";
	const valueSecret = "cfgSecretValue42";
	const invocations = [
		GitCommand.configSet("remote.o.pushurl", valueSecret),
		GitCommand.fetch(`https://user:${urlSecret}@host/o/r.git`, "main"),
	];

	it("JSON.stringify and util.inspect of an invocation show no raw secret", () => {
		for (const invocation of invocations) {
			for (const text of [JSON.stringify(invocation), inspect(invocation, { depth: 8 })]) {
				assert.isFalse(text.includes(urlSecret));
				assert.isFalse(text.includes(valueSecret));
			}
		}
	});

	it("scrub masks each exact secret and leaves other text alone", () => {
		const [config, fetch] = invocations;
		assert.strictEqual(config?.scrub(`bad ${valueSecret} here`), "bad <redacted> here");
		assert.isFalse(fetch?.scrub(`fatal: ${urlSecret}`).includes(urlSecret));
		assert.strictEqual(fetch?.scrub("fatal: nothing to hide"), "fatal: nothing to hide");
	});

	// Every credential position `redactedArgs` masks must be masked in git's
	// echo of the same text too: a query token carries no `@`, a user beside a
	// password is no userinfo segment, and an invalid or unknown scheme is
	// neither, so none of the shape maskers downstream would reach them.
	const COVERED = [
		{ value: "https://h/r.git?token=abcS3CRET", secret: "token=abcS3CRET" },
		{ value: "https://h/r.git?t=S3CRET#frag", secret: "t=S3CRET#frag" },
		// A token carried as the user is masked wherever the URL is echoed, but
		// not as a free word: see the ordinary-user test below.
		{ value: "https://userS3CRET:x-oauth-basic@h/o/r", secret: "userS3CRET", bare: false },
		{ value: "persistent::https://h/r?k=S3CRETq", secret: "k=S3CRETq" },
		{ value: "https::S3CRETscheme://@h/r", secret: "S3CRETscheme" },
		// The invalid scheme is masked whole, as argv masks it: echoed within
		// the URL, not as a bare word.
		{ value: "uS3CRET:pw@h://x", secret: "uS3CRET", bare: false },
	];

	it("scrub masks every credential position redactedArgs masks", () => {
		for (const { value, secret, bare = true } of COVERED) {
			const invocation = GitCommand.fetch(value, "main");
			// Control: the argv mask hides the secret, so the scrub must too.
			assert.notInclude(invocation.redactedArgs.join(" "), secret, value);
			const echoed = invocation.scrub(`fatal: unable to access '${value}'${bare ? `: ${secret}` : ""}\n`);
			assert.notInclude(echoed, secret, value);
			assert.include(echoed, "<redacted>", value);
		}
	});

	it("scrub does not mask an ordinary user name outside the URL", () => {
		const invocation = GitCommand.fetch("https://alice:S3CRETTOKEN@github.com/alice/r.git", "main");
		assert.strictEqual(
			invocation.scrub("fatal: github.com/alice/r.git said no; see git help"),
			"fatal: github.com/alice/r.git said no; see git help",
		);
		const git = GitCommand.fetch("https://git:S3CRETTOKEN@github.com/o/r.git", "main");
		assert.strictEqual(git.scrub("github.com said no; see git help"), "github.com said no; see git help");
	});

	it("scrub leaves a query of under three characters alone", () => {
		const invocation = GitCommand.fetch("https://h/r.git?ab", "main");
		assert.strictEqual(invocation.scrub("fatal: ab cd"), "fatal: ab cd");
	});
});
