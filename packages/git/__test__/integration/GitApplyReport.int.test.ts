// @module-tag int
// Git.apply's check and reverse options, Git.applyReport and Git.workTreePatchEntries against a REAL git, a real
// filesystem and NodeServices.layer. Each test builds what it writes in its own scoped temp directory: a seeded bare
// remote, a clone of it to edit, and linked worktrees to replay into. Nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { ApplyConflictError, Git, GitCommandError, PatchDoesNotApplyError } from "../../src/Git.js";
import { GitPatch } from "../../src/GitPatch.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-apply-" }));

const BASE_BINARY = Uint8Array.from([0x00, 0x01, 0x62, 0x61, 0x73, 0x65]);
const OURS_BINARY = Uint8Array.from([0x00, 0x01, 0x6f, 0x75, 0x72, 0x73]);
const THEIRS_BINARY = Uint8Array.from([0x00, 0x01, 0x74, 0x68, 0x65, 0x69, 0x72, 0x73]);

const SEED: Readonly<Record<string, string | Uint8Array>> = {
	"bin.dat": BASE_BINARY,
	"clean.txt": "1\n2\n3\n4\n5\n6\n7\n8\n9\n",
	"conf.txt": "a\nb\nc\n",
	"gone.txt": "bye\n",
	"mode.sh": "#!/bin/sh\n",
	"moved.txt": "one\ntwo\nthree\nfour\nfive\nsix\n",
	"plain.txt": "x\n",
};

/** Writes `files` under `root`. */
const write = Effect.fn("write")(function* (root: string, files: Readonly<Record<string, string | Uint8Array>>) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	for (const [relative, content] of Object.entries(files)) {
		const target = path.join(root, relative);
		yield* typeof content === "string" ? fs.writeFileString(target, content) : fs.writeFile(target, content);
	}
});

/** A clone of a seeded remote at `<dir>/checkout`, holding "their" edits as working changes. */
const edited = Effect.fn("edited")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* tempDir;
	const remote = yield* GitFixture.makeRemote(dir, SEED);
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	yield* write(checkout, {
		"bin.dat": THEIRS_BINARY,
		"clean.txt": "1\n2\n3\n4\n5\n6\n7\n8\nNINE\n",
		"conf.txt": "a\nTHEIRS\nc\n",
		"new.txt": "new\n",
		"plain.txt": "X\n",
	});
	yield* fs.remove(path.join(checkout, "gone.txt"));
	return { dir, checkout };
});

/** A linked worktree of `checkout` at `HEAD`, detached. */
const worktree = Effect.fn("worktree")(function* (dir: string, checkout: string, name: string) {
	const path = yield* Path.Path;
	const git = yield* Git;
	const target = path.join(dir, name);
	yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
	return target;
});

/** A worktree whose own commit changed the two files the patch also changes, and an early line of a third. */
const diverged = Effect.fn("diverged")(function* (dir: string, checkout: string, name: string) {
	const target = yield* worktree(dir, checkout, name);
	yield* write(target, {
		"bin.dat": OURS_BINARY,
		"clean.txt": "ONE\n2\n3\n4\n5\n6\n7\n8\n9\n",
		"conf.txt": "a\nOURS\nc\n",
	});
	yield* GitFixture.git(target, ["commit", "-q", "-am", "ours"]);
	return target;
});

const porcelain = (cwd: string) => GitFixture.git(cwd, ["status", "--porcelain"]);

const results = (report: { readonly paths: ReadonlyArray<{ readonly path: string; readonly result: string }> }) =>
	Object.fromEntries(report.paths.map((file) => [file.path, file.result]));

describe("Git.apply check and reverse (real git)", () => {
	it.effect("check answers whether a patch would apply and writes nothing either way", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* worktree(dir, checkout, "target");

			yield* git.apply(target, patch, { check: true });
			assert.strictEqual(yield* porcelain(target), "");

			// Not applied yet: its reversal does not apply.
			const notYet = yield* Effect.flip(git.apply(target, patch, { check: true, reverse: true }));
			assert.instanceOf(notYet, PatchDoesNotApplyError);
			assert.strictEqual(yield* porcelain(target), "");

			yield* git.apply(target, patch);
			const applied = yield* porcelain(target);
			assert.notStrictEqual(applied, "");
			// Applied: the reversal would apply, and the patch itself no longer does.
			yield* git.apply(target, patch, { check: true, reverse: true });
			const again = yield* Effect.flip(git.apply(target, patch, { check: true }));
			assert.instanceOf(again, PatchDoesNotApplyError);
			assert.strictEqual(yield* porcelain(target), applied);

			// The reversal itself puts the tree back.
			yield* git.apply(target, patch, { reverse: true });
			assert.strictEqual(yield* porcelain(target), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("check with threeWay fails typed for a patch that would conflict, naming the kept-ours path", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* diverged(dir, checkout, "target");

			const would = yield* Effect.flip(git.apply(target, patch, { threeWay: true, check: true }));
			assert.instanceOf(would, ApplyConflictError);
			if (would._tag !== "ApplyConflictError") return;
			assert.deepStrictEqual([...would.paths].sort(), ["bin.dat", "conf.txt"]);
			assert.deepStrictEqual(would.keptOurs, ["bin.dat"]);
			assert.strictEqual(yield* porcelain(target), "");

			// The real apply reports the same paths, from git's unmerged report this time.
			const real = yield* Effect.flip(git.apply(target, patch, { threeWay: true }));
			assert.instanceOf(real, ApplyConflictError);
			if (real._tag !== "ApplyConflictError") return;
			assert.deepStrictEqual(real.paths, ["bin.dat", "conf.txt"]);
			assert.deepStrictEqual(real.keptOurs, ["bin.dat"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.applyReport (real git)", () => {
	it.effect("reports every path clean for a patch that applies, and applies it", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* worktree(dir, checkout, "target");

			const report = yield* git.applyReport(target, patch);
			assert.strictEqual(report.outcome, "applied");
			assert.deepStrictEqual(results(report), {
				"bin.dat": "clean",
				"clean.txt": "clean",
				"conf.txt": "clean",
				"gone.txt": "clean",
				"new.txt": "clean",
				"plain.txt": "clean",
			});
			assert.deepStrictEqual(
				report.paths.filter((file) => file.binary).map((file) => file.path),
				["bin.dat"],
			);
			assert.strictEqual(yield* fs.readFileString(path.join(target, "conf.txt")), "a\nTHEIRS\nc\n");
			assert.isFalse(yield* fs.exists(path.join(target, "gone.txt")));

			const empty = yield* git.applyReport(target, new Uint8Array(0));
			assert.deepStrictEqual([empty.outcome, empty.paths.length], ["applied", 0]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("under threeWay tells a clean merge, a conflict and a binary path that kept ours apart", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* diverged(dir, checkout, "target");
			const expected = {
				"bin.dat": "kept-ours",
				// Both sides changed it, on lines far enough apart to merge.
				"clean.txt": "clean",
				"conf.txt": "conflicted",
				"gone.txt": "clean",
				"new.txt": "clean",
				"plain.txt": "clean",
			};

			// Asked first, nothing is written.
			const would = yield* git.applyReport(target, patch, { threeWay: true, check: true });
			assert.strictEqual(would.outcome, "conflicted");
			assert.deepStrictEqual(results(would), expected);
			assert.strictEqual(yield* porcelain(target), "");

			const report = yield* git.applyReport(target, patch, { threeWay: true });
			assert.strictEqual(report.outcome, "conflicted");
			assert.deepStrictEqual(results(report), expected);

			// The binary file silently holds this checkout's side: no marker, nothing in the bytes to say so.
			assert.deepStrictEqual([...(yield* fs.readFile(path.join(target, "bin.dat")))], [...OURS_BINARY]);
			assert.strictEqual(yield* fs.readFileString(path.join(target, "clean.txt")), "ONE\n2\n3\n4\n5\n6\n7\n8\nNINE\n");
			assert.strictEqual(yield* fs.readFileString(path.join(target, "new.txt")), "new\n");
			// The conflicted one holds markers, and the index still calls both unmerged.
			const markers = yield* git.conflictMarkers(target);
			assert.deepStrictEqual(
				markers.map((entry) => [entry.path, entry.unmerged]),
				[["conf.txt", true]],
			);
			assert.deepStrictEqual(
				[...new Set((yield* git.lsFiles(target)).filter((entry) => entry.stage !== 0).map((entry) => entry.path))],
				["bin.dat", "conf.txt"],
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("reports a refused patch as rejected paths and not-applied ones, with nothing written", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* diverged(dir, checkout, "target");

			// Without a three-way fallback the two diverged files stop the whole patch.
			const report = yield* git.applyReport(target, patch);
			assert.strictEqual(report.outcome, "refused");
			assert.deepStrictEqual(results(report), {
				"bin.dat": "rejected",
				"clean.txt": "not-applied",
				"conf.txt": "rejected",
				"gone.txt": "not-applied",
				"new.txt": "not-applied",
				"plain.txt": "not-applied",
			});
			assert.strictEqual(yield* porcelain(target), "");

			// Control: the error-shaped member names the same two paths.
			const refused = yield* Effect.flip(git.apply(target, patch));
			assert.instanceOf(refused, PatchDoesNotApplyError);
			assert.deepStrictEqual(refused._tag === "PatchDoesNotApplyError" ? [...refused.paths].sort() : [], [
				"bin.dat",
				"conf.txt",
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("under threeWay rejects a path whose preimage blob the repository lacks", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD", { include: ["conf.txt", "plain.txt"] });
			// An unrelated repository: it holds neither preimage, and its `conf.txt` differs.
			const other = path.join(dir, "other");
			yield* GitFixture.git(dir, ["init", "-q", "other"]);
			yield* fs.writeFileString(path.join(other, "conf.txt"), "unrelated\n");
			yield* fs.writeFileString(path.join(other, "plain.txt"), "x\n");
			yield* GitFixture.git(other, ["add", "-A"]);
			yield* GitFixture.git(other, ["commit", "-q", "-m", "other"]);

			const report = yield* git.applyReport(other, patch, { threeWay: true });
			assert.strictEqual(report.outcome, "refused");
			assert.deepStrictEqual(results(report), { "conf.txt": "rejected", "plain.txt": "not-applied" });
			assert.strictEqual(yield* porcelain(other), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("with reverse, lists and undoes the patch", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const patch = yield* git.workTreePatch(checkout, "HEAD");
			const target = yield* worktree(dir, checkout, "target");
			yield* git.apply(target, patch);
			const report = yield* git.applyReport(target, patch, { reverse: true });
			assert.strictEqual(report.outcome, "applied");
			assert.deepStrictEqual(Object.keys(results(report)).sort(), [
				"bin.dat",
				"clean.txt",
				"conf.txt",
				"gone.txt",
				"new.txt",
				"plain.txt",
			]);
			assert.strictEqual(yield* porcelain(target), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails typed for a patch git cannot parse, writing nothing", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const target = yield* worktree(dir, checkout, "target");
			const garbage = yield* Effect.flip(git.applyReport(target, "not a patch\n"));
			assert.instanceOf(garbage, GitCommandError);
			assert.strictEqual(garbage._tag === "GitCommandError" ? garbage.kind : undefined, "failed");
			assert.strictEqual(yield* porcelain(target), "");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.workTreePatchEntries (real git)", () => {
	it.effect("answers the patch with a postimage id per file, which is the working file's own blob id", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			// Beside the edits: a mode-only change, a rename with no edit, a link, and a name git must quote.
			yield* fs.chmod(path.join(checkout, "mode.sh"), 0o755);
			yield* fs.rename(path.join(checkout, "moved.txt"), path.join(checkout, "moved-here.txt"));
			yield* fs.symlink("plain.txt", path.join(checkout, "link"));
			yield* fs.writeFileString(path.join(checkout, 'sp "ace\tünï.txt'), "odd\n");

			const { patch, entries } = yield* git.workTreePatchEntries(checkout, "HEAD");
			assert.deepStrictEqual([...patch], [...(yield* git.workTreePatch(checkout, "HEAD"))]);
			assert.deepStrictEqual(
				entries.map((entry) => [entry.path, entry.status, entry.binary]),
				[
					["bin.dat", "modified", true],
					["clean.txt", "modified", false],
					["conf.txt", "modified", false],
					["gone.txt", "deleted", false],
					["link", "added", false],
					["mode.sh", "modified", false],
					["moved-here.txt", "renamed", false],
					["new.txt", "added", false],
					["plain.txt", "modified", false],
					['sp "ace\tünï.txt', "added", false],
				],
			);
			const byPath = new Map(entries.map((entry) => [entry.path, entry]));
			assert.strictEqual(byPath.get("moved-here.txt")?.oldPath, "moved.txt");
			assert.deepStrictEqual([byPath.get("mode.sh")?.oldMode, byPath.get("mode.sh")?.mode], ["100644", "100755"]);
			assert.strictEqual(byPath.get("link")?.mode, "120000");
			assert.isUndefined(byPath.get("gone.txt")?.postimage);
			assert.strictEqual(byPath.get("gone.txt")?.preimage, yield* git.revParse(checkout, "HEAD:gone.txt"));
			assert.isUndefined(byPath.get("new.txt")?.preimage);
			// The two files whose content the patch leaves alone are filled from the tree.
			assert.isFalse(
				GitPatch.entries(patch).some((entry) => entry.path === "mode.sh" && entry.postimage !== undefined),
			);
			assert.strictEqual(byPath.get("mode.sh")?.postimage, yield* git.revParse(checkout, "HEAD:mode.sh"));
			assert.strictEqual(byPath.get("moved-here.txt")?.postimage, yield* git.revParse(checkout, "HEAD:moved.txt"));

			// Every file the patch produces: its postimage id is the working file's blob id.
			for (const entry of entries) {
				if (entry.status === "deleted") continue;
				assert.deepStrictEqual(
					yield* git.hashFile(checkout, entry.path),
					Option.fromUndefinedOr(entry.postimage),
					entry.path,
				);
			}

			// The decision it serves: a tree that has not had the patch holds other blobs, one that has holds these.
			const target = yield* worktree(dir, checkout, "target");
			assert.notDeepEqual(
				yield* git.hashFile(target, "conf.txt"),
				Option.fromUndefinedOr(byPath.get("conf.txt")?.postimage),
			);
			assert.deepStrictEqual(yield* git.hashFile(target, "new.txt"), Option.none());
			yield* git.apply(target, patch);
			for (const entry of entries) {
				if (entry.status === "deleted") continue;
				assert.deepStrictEqual(
					yield* git.hashFile(target, entry.path),
					Option.fromUndefinedOr(entry.postimage),
					entry.path,
				);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("answers no entries for a clean checkout, and workTreePatch's own failures", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* edited();
			const target = yield* worktree(dir, checkout, "target");
			const clean = yield* git.workTreePatchEntries(target, "HEAD");
			assert.deepStrictEqual([clean.patch.length, clean.entries.length], [0, 0]);
			assert.strictEqual((yield* Effect.flip(git.workTreePatchEntries(target, "no-such-ref")))._tag, "UnknownRefError");
			assert.strictEqual((yield* Effect.flip(git.workTreePatchEntries(dir, "HEAD")))._tag, "NotARepositoryError");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
