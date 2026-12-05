// @module-tag int
// Git.workTreePatch, Git.apply and Git.commit's sign option against a REAL git, a real filesystem and
// NodeServices.layer. Each test builds what it writes in its own scoped temp directory: a seeded bare remote, a
// clone of it to edit, and a linked worktree to replay into. Nothing reaches the network, and no signing key is
// needed: a signing failure is forced with a bogus gpg.program.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { vi } from "vitest";
import {
	ApplyConflictError,
	Git,
	GitCommandError,
	PatchDoesNotApplyError,
	SigningFailedError,
	UnknownRefError,
	UnmergedPathsError,
} from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";
import { withoutAllowList } from "../allowListSeam.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-patch-" }));

const LATIN1 = Uint8Array.from([0xe9, 0x74, 0xe9, 0x0a]);
const BINARY = Uint8Array.from([0x00, 0xff, 0x10, 0x00, 0x7f]);
const SEED_BINARY = Uint8Array.from([0x00, 0x01, 0x02, 0xff]);

const SEED: Readonly<Record<string, string | Uint8Array>> = {
	"f.txt": "a\nb\nc\n",
	"gone.txt": "bye\n",
	"keep.bin": SEED_BINARY,
	".gitignore": "ignored.log\n",
};

/** A clone of a seeded remote at `<dir>/checkout`, plus the directory everything lives in. */
const cloned = Effect.fn("cloned")(function* () {
	const path = yield* Path.Path;
	const dir = yield* tempDir;
	const remote = yield* GitFixture.makeRemote(dir, SEED);
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	return { dir, checkout };
});

/** Writes `files` under `root`, creating directories. */
const write = Effect.fn("write")(function* (root: string, files: Readonly<Record<string, string | Uint8Array>>) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	for (const [relative, content] of Object.entries(files)) {
		const target = path.join(root, relative);
		yield* fs.makeDirectory(path.dirname(target), { recursive: true });
		yield* typeof content === "string" ? fs.writeFileString(target, content) : fs.writeFile(target, content);
	}
});

/** The edits every patch test carries: a modification, a deletion, untracked text, Latin-1 and binary files. */
const edit = Effect.fn("edit")(function* (checkout: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	yield* write(checkout, {
		"f.txt": "a\nB\nc\n",
		"new.txt": "new\n",
		"latin.txt": LATIN1,
		"blob.bin": BINARY,
		"ignored.log": "ignored\n",
		"index.md": "generated\n",
		"docs/index.md": "generated\n",
		"docs/page.md": "page\n",
	});
	yield* fs.remove(path.join(checkout, "gone.txt"));
});

/** Every entry under the repository directory, sorted, for a "nothing was written there" comparison. */
const gitDirListing = Effect.fn("gitDirListing")(function* (checkout: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	return (yield* fs.readDirectory(path.join(checkout, ".git"), { recursive: true })).sort();
});

/** The loose empty blob every intent-to-add entry names, which git writes once if missing. */
const EMPTY_BLOB = ["objects/e6", "objects/e6/9de29bb2d1d6434b8b29ae775ad8c2e48c5391"];

/** `listing` with the empty blob added, as a listing taken after an intent-to-add step must read. */
const withEmptyBlob = (listing: ReadonlyArray<string>): ReadonlyArray<string> =>
	[...new Set([...listing, ...EMPTY_BLOB])].sort();

const readIndex = Effect.fn("readIndex")(function* (checkout: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	return yield* fs.readFile(path.join(checkout, ".git", "index"));
});

/** A shell script at `<dir>/<name>.sh` that appends `name` to `marker`, then runs `then`. */
const script = Effect.fn("script")(function* (dir: string, name: string, marker: string, then = "exit 0") {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.join(dir, `${name}.sh`);
	yield* fs.writeFileString(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${then}\n`);
	yield* fs.chmod(file, 0o755);
	return file;
});

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
	a.length === b.length && a.every((byte, index) => byte === b[index]);

const latin1 = (bytes: Uint8Array): string => Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");

describe("Git.workTreePatch (real git)", () => {
	it.effect(
		"carries tracked changes and untracked non-ignored files, binary-safe, and leaves the checkout untouched",
		() =>
			Effect.gen(function* () {
				const git = yield* Git;
				const { checkout } = yield* cloned();
				yield* edit(checkout);
				const indexBefore = yield* readIndex(checkout);
				const listingBefore = yield* gitDirListing(checkout);

				const patch = yield* git.workTreePatch(checkout, "HEAD", { exclude: ["**/index.md"] });
				const text = latin1(patch);

				for (const file of ["f.txt", "gone.txt", "new.txt", "latin.txt", "blob.bin", "docs/page.md"]) {
					assert.include(text, `diff --git a/${file} b/${file}\n`, file);
				}
				assert.include(text, "deleted file mode");
				assert.include(text, "GIT binary patch");
				// The Latin-1 bytes travel raw: a UTF-8 decode would have replaced them.
				assert.include(text, `+${latin1(LATIN1)}`);
				assert.notInclude(text, "ignored.log");
				assert.notInclude(text, "index.md");

				// The real index is byte-identical, and the repository's directory gained the empty blob alone.
				assert.deepStrictEqual(yield* readIndex(checkout), indexBefore);
				assert.deepStrictEqual(yield* gitDirListing(checkout), withEmptyBlob(listingBefore));
				// The untracked files are still untracked.
				assert.deepStrictEqual([...(yield* git.untrackedFiles(checkout))].sort(), [
					"blob.bin",
					"docs/index.md",
					"docs/page.md",
					"index.md",
					"latin.txt",
					"new.txt",
				]);

				// Control: the intent-to-add step run on the real index does change it, so the comparison can fail.
				yield* GitFixture.git(checkout, ["add", "--intent-to-add", "--", "new.txt"]);
				assert.isFalse(sameBytes(yield* readIndex(checkout), indexBefore));
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pins its own context, so diff.context=0 still writes a patch plain apply takes", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* GitFixture.git(checkout, ["config", "diff.context", "0"]);
			yield* write(checkout, { "f.txt": "a\nMIDDLE\nc\n" });
			const patch = yield* git.workTreePatch(checkout, "HEAD");

			const target = path.join(dir, "target");
			yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
			yield* git.apply(target, patch);
			assert.strictEqual(yield* fs.readFileString(path.join(target, "f.txt")), "a\nMIDDLE\nc\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("replays byte for byte into a worktree at the same commit", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* edit(checkout);
			const patch = yield* git.workTreePatch(checkout, "HEAD");

			const target = path.join(dir, "target");
			yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
			yield* git.apply(target, patch, { threeWay: true });

			for (const file of ["f.txt", "new.txt", "latin.txt", "blob.bin", "index.md", "docs/page.md"]) {
				assert.deepStrictEqual(
					yield* fs.readFile(path.join(target, file)),
					yield* fs.readFile(path.join(checkout, file)),
					file,
				);
			}
			assert.isFalse(yield* fs.exists(path.join(target, "gone.txt")));
			assert.isFalse(yield* fs.exists(path.join(target, "ignored.log")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("reads from a subdirectory with root-relative paths, and answers no change as an empty patch", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const { checkout } = yield* cloned();
			assert.strictEqual((yield* git.workTreePatch(checkout, "HEAD")).length, 0);
			yield* edit(checkout);
			const text = latin1(yield* git.workTreePatch(path.join(checkout, "docs"), "HEAD", { exclude: ["docs"] }));
			assert.include(text, "diff --git a/f.txt b/f.txt\n");
			assert.notInclude(text, "docs/");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("sees a same-size edit the index records as racily clean, as git diff does", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			// An edit git can only see by content: same size, the recorded mtime, ctime not trusted. The index's own
			// mtime equals the entry's, which is what makes git compare the content (racy-git, read-cache.c).
			const past = new Date("2020-01-01T00:00:00Z");
			const file = path.join(checkout, "f.txt");
			yield* GitFixture.git(checkout, ["config", "core.trustctime", "false"]);
			yield* fs.utimes(file, past, past);
			yield* GitFixture.git(checkout, ["update-index", "--refresh"]);
			yield* fs.writeFileString(file, "a\nX\nc\n");
			yield* fs.utimes(file, past, past);
			yield* fs.utimes(path.join(checkout, ".git", "index"), past, past);

			const text = latin1(yield* git.workTreePatch(checkout, "HEAD"));
			assert.include(text, "diff --git a/f.txt b/f.txt\n");
			assert.include(text, "+X\n");
			// Control: git's own read of the real index sees the edit too, so the setup is a real racy entry.
			assert.deepStrictEqual(yield* git.unstagedChanges(checkout), ["f.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("writes no shared index file beside a split index", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* GitFixture.git(checkout, ["config", "core.splitIndex", "true"]);
			yield* GitFixture.git(checkout, ["update-index", "--split-index"]);
			yield* edit(checkout);
			const listingBefore = yield* gitDirListing(checkout);
			assert.isTrue(listingBefore.some((entry) => entry.startsWith("sharedindex.")));
			const indexBefore = yield* readIndex(checkout);

			const text = latin1(yield* git.workTreePatch(checkout, "HEAD"));
			assert.include(text, "diff --git a/new.txt b/new.txt\n");
			assert.deepStrictEqual(yield* gitDirListing(checkout), withEmptyBlob(listingBefore));
			assert.deepStrictEqual(yield* readIndex(checkout), indexBefore);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pins the patch format against diff configuration passed as run-option config", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* edit(checkout);
			// From a subdirectory, where diff.relative would drop f.txt and strip docs/ from the rest.
			const patch = yield* Git.withRunOptions(git.workTreePatch(path.join(checkout, "docs"), "HEAD"), {
				config: { "diff.noprefix": "true", "color.diff": "always", "diff.relative": "true" },
			});
			const text = latin1(patch);
			assert.include(text, "diff --git a/f.txt b/f.txt\n");
			assert.include(text, "diff --git a/docs/page.md b/docs/page.md\n");
			assert.notInclude(text, "\u001b[");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("runs no configured external diff or textconv driver", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* edit(checkout);
			const marker = path.join(dir, "marker");
			const external = yield* script(dir, "external", marker, "echo EXTERNAL-DIFF");
			const textconv = yield* script(dir, "textconv", marker, 'tr a-z A-Z < "$1"');
			yield* fs.writeFileString(path.join(checkout, ".git", "info", "attributes"), "*.txt diff=upper\n");
			const patch = yield* Git.withRunOptions(git.workTreePatch(checkout, "HEAD"), {
				config: { "diff.external": external, "diff.upper.textconv": textconv },
			});
			const text = latin1(patch);
			assert.notInclude(text, "EXTERNAL-DIFF");
			assert.include(text, " a\n-b\n+B\n c\n");
			assert.isFalse(yield* fs.exists(marker));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"reports a failed index copy as the copy step",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { checkout } = yield* cloned();
				const index = path.join(checkout, ".git", "index");
				yield* fs.chmod(index, 0o000);
				const error = yield* Effect.flip(git.workTreePatch(checkout, "HEAD")).pipe(
					Effect.ensuring(Effect.orDie(fs.chmod(index, 0o644))),
				);
				assert.instanceOf(error, GitCommandError);
				if (!(error instanceof GitCommandError)) return;
				assert.deepStrictEqual(error.args, ["rev-parse", "--git-path", "index"]);
				assert.include(error.detail ?? "", "could not copy the index");
			}).pipe(Effect.provide(FixtureLayer)),
		{ skip: process.getuid?.() === 0 },
	);

	it.effect("runs no fsmonitor and no hook under untrusted mode; the same checkout runs both without it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* edit(checkout);
			const marker = path.join(dir, "marker");
			yield* GitFixture.git(checkout, ["config", "core.fsmonitor", yield* script(dir, "fsmonitor", marker)]);
			const hook = path.join(checkout, ".git", "hooks", "post-index-change");
			yield* fs.copyFile(yield* script(dir, "post-index-change", marker), hook);
			yield* fs.chmod(hook, 0o755);
			const indexBefore = yield* readIndex(checkout);

			// The second layer alone (a hook and fsmonitor are outside the allow-list, which refuses them outright).
			const underMode = yield* Git.withRunOptions(git.workTreePatch(checkout, "HEAD"), { untrusted: true }).pipe(
				withoutAllowList,
			);
			assert.include(latin1(underMode), "diff --git a/new.txt b/new.txt\n");
			assert.isFalse(yield* fs.exists(marker));

			assert.deepStrictEqual(yield* readIndex(checkout), indexBefore);

			const control = yield* git.workTreePatch(checkout, "HEAD");
			assert.deepStrictEqual(control, underMode);
			const ran = yield* fs.readFileString(marker);
			assert.include(ran, "fsmonitor");
			assert.include(ran, "post-index-change");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a checkout stopped in a conflicted merge, naming the unmerged paths", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* GitFixture.git(checkout, ["checkout", "-q", "-b", "theirs"]);
			yield* write(checkout, { "f.txt": "a\nTHEIRS\nc\n", "keep.txt": "theirs\n" });
			yield* GitFixture.git(checkout, ["add", "-A"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "theirs"]);
			yield* GitFixture.git(checkout, ["checkout", "-q", "main"]);
			yield* write(checkout, { "f.txt": "a\nOURS\nc\n" });
			yield* GitFixture.git(checkout, ["commit", "-qam", "ours"]);
			const merge = yield* Effect.exit(GitFixture.git(checkout, ["merge", "-q", "theirs"]));
			assert.isTrue(merge._tag === "Failure");
			assert.include(yield* fs.readFileString(path.join(checkout, "f.txt")), "<<<<<<<");
			const indexBefore = yield* readIndex(checkout);

			const error = yield* Effect.flip(git.workTreePatch(checkout, "HEAD"));
			assert.instanceOf(error, UnmergedPathsError);
			if (!(error instanceof UnmergedPathsError)) return;
			assert.deepStrictEqual(error.paths, ["f.txt"]);
			assert.strictEqual(error.cwd, checkout);
			assert.deepStrictEqual(yield* readIndex(checkout), indexBefore);

			// From a subdirectory the conflicted path lies outside, the whole index is still searched.
			const sub = path.join(checkout, "sub");
			yield* fs.makeDirectory(sub);
			const fromSub = yield* Effect.flip(git.workTreePatch(sub, "HEAD"));
			assert.instanceOf(fromSub, UnmergedPathsError);
			if (fromSub instanceof UnmergedPathsError) assert.deepStrictEqual(fromSub.paths, ["f.txt"]);

			// Resolved and staged, the same checkout reads again.
			yield* write(checkout, { "f.txt": "a\nBOTH\nc\n" });
			yield* git.add(checkout, ["f.txt"]);
			assert.include(latin1(yield* git.workTreePatch(checkout, "HEAD")), "+BOTH\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("carries an untracked nested repository as a gitlink, never its files", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			const nested = path.join(checkout, "nested");
			yield* git.init(checkout, "nested");
			yield* write(nested, { "inner.txt": "inner\n" });
			yield* GitFixture.git(nested, ["add", "inner.txt"]);
			yield* GitFixture.git(nested, ["commit", "-qm", "inner"]);
			const inner = yield* git.revParse(nested, "HEAD");

			const text = latin1(yield* git.workTreePatch(checkout, "HEAD"));
			assert.include(text, "diff --git a/nested b/nested\nnew file mode 160000\n");
			assert.include(text, `+Subproject commit ${inner}\n`);
			assert.notInclude(text, "inner.txt");
			assert.notInclude(latin1(yield* git.workTreePatch(checkout, "HEAD", { exclude: ["nested"] })), "nested");

			// Replayed, it is a gitlink in the other checkout's index, with no files behind it.
			const target = path.join(dir, "target");
			yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
			yield* git.apply(target, yield* git.workTreePatch(checkout, "HEAD"), { threeWay: true });
			const entries = yield* git.lsFiles(target, { pathspec: ["nested"] });
			assert.deepStrictEqual(
				entries.map((entry) => [entry.mode, entry.oid]),
				[["160000", inner]],
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails typed on an unknown ref and refuses an option-like ref or a malformed exclude", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const unknown = yield* Effect.flip(git.workTreePatch(checkout, "no-such-ref"));
			assert.instanceOf(unknown, UnknownRefError);
			const optionLike = yield* Effect.flip(git.workTreePatch(checkout, "--output=/tmp/x"));
			assert.instanceOf(optionLike, GitCommandError);
			if (optionLike instanceof GitCommandError) assert.strictEqual(optionLike.kind, "refused");
			for (const pattern of ["", "a\nb"]) {
				const refused = yield* Effect.flip(git.workTreePatch(checkout, "HEAD", { exclude: [pattern] }));
				assert.instanceOf(refused, GitCommandError);
				if (refused instanceof GitCommandError) assert.strictEqual(refused.kind, "refused");
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

/** A checkout with `f.txt` edited, its patch, and a worktree at `HEAD` whose `f.txt` was committed differently. */
const diverged = Effect.fn("diverged")(function* (theirs: string) {
	const path = yield* Path.Path;
	const git = yield* Git;
	const { dir, checkout } = yield* cloned();
	yield* write(checkout, { "f.txt": "a\nB\nc\n", "new.txt": "new\n" });
	const patch = yield* git.workTreePatch(checkout, "HEAD");
	const target = path.join(dir, "target");
	yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
	yield* write(target, { "f.txt": theirs });
	yield* GitFixture.git(target, ["commit", "-qam", "theirs"]);
	return { dir, target, patch };
});

describe("Git.apply (real git)", () => {
	it.effect("three-way merges a moved file cleanly and stages the result", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { target, patch } = yield* diverged("a\nb\nc\nd\n");
			yield* git.apply(target, patch, { threeWay: true });
			assert.strictEqual(yield* fs.readFileString(path.join(target, "f.txt")), "a\nB\nc\nd\n");
			assert.deepStrictEqual([...(yield* git.stagedChanges(target))].sort(), ["f.txt", "new.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails ApplyConflictError with the conflicted paths, markers written", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { target, patch } = yield* diverged("a\nX\nc\n");
			const error = yield* Effect.flip(git.apply(target, patch, { threeWay: true }));
			assert.instanceOf(error, ApplyConflictError);
			if (!(error instanceof ApplyConflictError)) return;
			assert.deepStrictEqual(error.paths, ["f.txt"]);
			assert.strictEqual(error.cwd, target);
			assert.include(yield* fs.readFileString(path.join(target, "f.txt")), "<<<<<<<");
			// The clean part of the patch was written too.
			assert.strictEqual(yield* fs.readFileString(path.join(target, "new.txt")), "new\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails PatchDoesNotApplyError, writing nothing, when the patch does not apply without threeWay", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { target, patch } = yield* diverged("a\nX\nc\n");
			const error = yield* Effect.flip(git.apply(target, patch));
			assert.instanceOf(error, PatchDoesNotApplyError);
			if (!(error instanceof PatchDoesNotApplyError)) return;
			assert.deepStrictEqual(error.paths, ["f.txt"]);
			assert.isFalse(yield* fs.exists(path.join(target, "new.txt")));
			assert.deepStrictEqual(yield* git.unstagedChanges(target), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses the whole patch when one file conflicts and another cannot be created", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { target, patch } = yield* diverged("a\nX\nc\n");
			yield* write(target, { "new.txt": "in the way\n" });
			const error = yield* Effect.flip(git.apply(target, patch, { threeWay: true }));
			assert.instanceOf(error, PatchDoesNotApplyError);
			if (!(error instanceof PatchDoesNotApplyError)) return;
			assert.deepStrictEqual(error.paths, ["new.txt"]);
			assert.strictEqual(yield* fs.readFileString(path.join(target, "f.txt")), "a\nX\nc\n");
			assert.strictEqual(yield* fs.readFileString(path.join(target, "new.txt")), "in the way\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	/** A patch editing `f.txt` and adding `d/new.txt`, and a fresh worktree at `HEAD` to apply it in. */
	const fresh = Effect.fn("fresh")(function* () {
		const path = yield* Path.Path;
		const git = yield* Git;
		const { dir, checkout } = yield* cloned();
		yield* write(checkout, { "f.txt": "a\nB\nc\n" });
		const patch = yield* git.workTreePatch(checkout, "HEAD");
		const target = path.join(dir, "target");
		yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
		return { dir, target, patch };
	});

	const refusedPaths = (cwd: string, patch: Uint8Array | string, options?: { readonly index?: boolean }) =>
		Effect.gen(function* () {
			const git = yield* Git;
			const error = yield* Effect.flip(git.apply(cwd, patch, options));
			assert.instanceOf(error, PatchDoesNotApplyError);
			return error instanceof PatchDoesNotApplyError ? error.paths : [];
		});

	it.effect("refuses a file missing from the working tree when applying without index", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { target, patch } = yield* fresh();
			yield* fs.remove(path.join(target, "f.txt"));
			assert.deepStrictEqual(yield* refusedPaths(target, patch), ["f.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a file replaced by a symbolic link when applying without index", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { target, patch } = yield* fresh();
			yield* fs.remove(path.join(target, "f.txt"));
			yield* fs.symlink("gone.txt", path.join(target, "f.txt"));
			assert.deepStrictEqual(yield* refusedPaths(target, patch), ["f.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a new file beyond a symbolic link", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(checkout, { "d/new.txt": "new\n" });
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = path.join(dir, "target");
			yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
			yield* fs.makeDirectory(path.join(dir, "elsewhere"));
			yield* fs.symlink(path.join(dir, "elsewhere"), path.join(target, "d"));
			assert.deepStrictEqual(yield* refusedPaths(target, patch), ["d/new.txt"]);
			assert.isFalse(yield* fs.exists(path.join(dir, "elsewhere", "new.txt")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a path git will not write, under .git or outside the work tree", () =>
		Effect.gen(function* () {
			const { target } = yield* fresh();
			for (const file of [".git/hooks/pre-commit", "../outside.txt"]) {
				const patch = `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1 @@\n+x\n`;
				assert.deepStrictEqual(yield* refusedPaths(target, patch), [file], file);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("applies to the index too with index, and leaves it alone without", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(checkout, { "f.txt": "a\nB\nc\n" });
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const plain = path.join(dir, "plain");
			const indexed = path.join(dir, "indexed");
			yield* git.worktreeAdd(checkout, plain, { ref: "HEAD", detach: true });
			yield* git.worktreeAdd(checkout, indexed, { ref: "HEAD", detach: true });
			yield* git.apply(plain, patch);
			yield* git.apply(indexed, patch, { index: true });
			assert.deepStrictEqual(yield* git.stagedChanges(plain), []);
			assert.deepStrictEqual(yield* git.unstagedChanges(plain), ["f.txt"]);
			assert.deepStrictEqual(yield* git.stagedChanges(indexed), ["f.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails GitCommandError on a patch git cannot parse, and applies an empty patch as nothing", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const error = yield* Effect.flip(
				git.apply(checkout, "diff --git a/f.txt b/f.txt\n--- a/f.txt\n+++ b/f.txt\n@@ -1 +1 @@\ngarbage\n"),
			);
			assert.instanceOf(error, GitCommandError);
			yield* git.apply(checkout, new Uint8Array(0));
			assert.deepStrictEqual(yield* git.unstagedChanges(checkout), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("runs no hook in the target under untrusted mode; the same apply runs it without", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			yield* write(checkout, { "f.txt": "a\nB\nc\n" });
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const marker = path.join(dir, "marker");
			const hookScript = yield* script(dir, "post-index-change", marker);
			const hook = path.join(checkout, ".git", "hooks", "post-index-change");
			yield* fs.copyFile(hookScript, hook);
			yield* fs.chmod(hook, 0o755);

			const underMode = path.join(dir, "under-mode");
			yield* git.worktreeAdd(checkout, underMode, { ref: "HEAD", detach: true });
			yield* fs.remove(marker, { force: true });
			yield* Git.withRunOptions(git.apply(underMode, patch, { threeWay: true }), { untrusted: true }).pipe(
				withoutAllowList,
			);
			assert.deepStrictEqual(yield* git.stagedChanges(underMode), ["f.txt"]);
			assert.isFalse(yield* fs.exists(marker));

			const control = path.join(dir, "control");
			yield* git.worktreeAdd(checkout, control, { ref: "HEAD", detach: true });
			yield* fs.remove(marker, { force: true });
			yield* git.apply(control, patch, { threeWay: true });
			assert.include(yield* fs.readFileString(marker), "post-index-change");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.commit sign (real git)", () => {
	/** A checkout with one staged change, its HEAD before the commit, and a gpg.program that always fails. */
	const staged = Effect.fn("staged")(function* () {
		const git = yield* Git;
		const { dir, checkout } = yield* cloned();
		yield* write(checkout, { "f.txt": "signed?\n" });
		yield* git.add(checkout, ["f.txt"]);
		const head = yield* git.revParse(checkout, "HEAD");
		const marker = `${dir}/gpg.marker`;
		const failing = yield* script(dir, "gpg", marker, "echo 'gpg: signing failed: No secret key' >&2\nexit 2");
		return { checkout, head, failing, marker };
	});

	it.effect("sign: true fails SigningFailedError when gpg fails, and writes no commit", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const git = yield* Git;
			const { checkout, head, failing, marker } = yield* staged();
			const error = yield* Effect.flip(
				Git.withRunOptions(git.commit(checkout, "signed", { sign: true }), { config: { "gpg.program": failing } }),
			);
			assert.instanceOf(error, SigningFailedError);
			if (!(error instanceof SigningFailedError)) return;
			assert.include(error.stderr, "No secret key");
			assert.strictEqual(error.cwd, checkout);
			// The program really ran: the failure is the signer's, not a refusal before it.
			assert.include(yield* fs.readFileString(marker), "gpg");
			assert.strictEqual(yield* git.revParse(checkout, "HEAD"), head);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("sign: true fails SigningFailedError when the gpg program does not exist", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* staged();
			const error = yield* Effect.flip(
				Git.withRunOptions(git.commit(checkout, "signed", { sign: true }), {
					config: { "gpg.program": "/nonexistent/gpg" },
				}),
			);
			assert.instanceOf(error, SigningFailedError);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("sign: true reads an ssh-keygen failure as a signing failure; left out, the same is a command error", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, marker } = yield* staged();
			const failing = yield* script(
				`${checkout}/..`,
				"ssh-keygen",
				marker,
				'echo "Couldn\'t get agent socket?" >&2\nexit 255',
			);
			const config = {
				"gpg.format": "ssh",
				"gpg.ssh.program": failing,
				"user.signingKey": "key::ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEXAMPLE",
			};
			const asked = yield* Effect.flip(Git.withRunOptions(git.commit(checkout, "signed", { sign: true }), { config }));
			assert.instanceOf(asked, SigningFailedError);
			const configured = yield* Effect.flip(
				Git.withRunOptions(git.commit(checkout, "signed"), { config: { ...config, "commit.gpgSign": "true" } }),
			);
			assert.instanceOf(configured, GitCommandError);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("left out, a commit.gpgSign signing failure is still typed; sign: false commits unsigned over it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, head, failing } = yield* staged();
			const config = { "gpg.program": failing, "commit.gpgSign": "true" };
			const configured = yield* Effect.flip(Git.withRunOptions(git.commit(checkout, "signed"), { config }));
			assert.instanceOf(configured, SigningFailedError);
			assert.strictEqual(yield* git.revParse(checkout, "HEAD"), head);

			yield* Git.withRunOptions(git.commit(checkout, "unsigned", { sign: false }), { config });
			assert.notStrictEqual(yield* git.revParse(checkout, "HEAD"), head);
			assert.strictEqual((yield* git.commitInfo(checkout)).signatureStatus, "N");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("nothing to commit under sign: true stays a GitCommandError", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, failing } = yield* staged();
			yield* GitFixture.git(checkout, ["commit", "-qm", "staged"]);
			const error = yield* Effect.flip(
				Git.withRunOptions(git.commit(checkout, "again", { sign: true }), { config: { "gpg.program": failing } }),
			);
			assert.instanceOf(error, GitCommandError);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("under untrusted mode, pinning every signing program key beats a repository's gpg.openpgp.program", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, head } = yield* staged();
			const dir = path.dirname(checkout);
			const repoMarker = path.join(dir, "repo.marker");
			const callerMarker = path.join(dir, "caller.marker");
			const repoProgram = yield* script(dir, "repo-gpg", repoMarker, "exit 1");
			const callerProgram = yield* script(dir, "caller-gpg", callerMarker, "exit 1");
			yield* GitFixture.git(checkout, ["config", "gpg.openpgp.program", repoProgram]);
			const commit = (config: Readonly<Record<string, string>>) =>
				Effect.flip(
					Git.withRunOptions(git.commit(checkout, "signed", { sign: true }), { config, untrusted: true }).pipe(
						withoutAllowList,
					),
				);

			// gpg.program alone: the mode pins the repository's gpg.openpgp.program to git's default, read after it.
			assert.instanceOf(yield* commit({ "gpg.program": callerProgram }), SigningFailedError);
			assert.isFalse(yield* fs.exists(callerMarker));

			assert.instanceOf(
				yield* commit({
					"gpg.program": callerProgram,
					"gpg.openpgp.program": callerProgram,
					"gpg.x509.program": callerProgram,
					"gpg.ssh.program": callerProgram,
				}),
				SigningFailedError,
			);
			assert.include(yield* fs.readFileString(callerMarker), "caller-gpg");
			assert.isFalse(yield* fs.exists(repoMarker));
			assert.strictEqual(yield* git.revParse(checkout, "HEAD"), head);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
