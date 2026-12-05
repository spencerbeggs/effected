// @module-tag int
// Git.objectInfo, Git.readObject, Git.hashObject, Git.hashFile, Git.conflictMarkers and the explicit push lease
// against a REAL git, a real filesystem and NodeServices.layer. Each test builds what it reads in its own scoped temp
// directory: a seeded bare remote and a clone of it. Nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { Git, GitCommandError, NonFastForwardError, ObjectHashMismatchError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-objects-" }));

const SEED: Readonly<Record<string, string | Uint8Array>> = {
	"f.txt": "a\nb\nc\n",
	"heading.md": "Title\n=======\n\nbody\n",
	"keep.bin": Uint8Array.from([0x00, 0x01, 0x02, 0xff]),
};

/** A clone of a seeded remote at `<dir>/checkout`. */
const cloned = Effect.fn("cloned")(function* () {
	const path = yield* Path.Path;
	const dir = yield* tempDir;
	const remote = yield* GitFixture.makeRemote(dir, SEED);
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	return { dir, checkout, remote };
});

/** Plants the loose object file of `source` under the name `forged`, as an attacker with write access would. */
const plant = Effect.fn("plant")(function* (gitDir: string, source: string, forged: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const objects = path.join(gitDir, "objects");
	yield* fs.makeDirectory(path.join(objects, forged.slice(0, 2)), { recursive: true });
	yield* fs.copyFile(
		path.join(objects, source.slice(0, 2), source.slice(2)),
		path.join(objects, forged.slice(0, 2), forged.slice(2)),
	);
});

describe("Git.objectInfo (real git)", () => {
	it.effect("answers the id, type and size of what a name resolves to", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const head = yield* git.revParse(checkout, "HEAD");

			const commit = Option.getOrThrow(yield* git.objectInfo(checkout, "HEAD"));
			assert.strictEqual(commit.oid, head);
			assert.strictEqual(commit.type, "commit");
			assert.isTrue(commit.isCommit);
			assert.isAbove(commit.size, 0);

			const tree = Option.getOrThrow(yield* git.objectInfo(checkout, "HEAD^{tree}"));
			assert.strictEqual(tree.type, "tree");
			assert.isFalse(tree.isCommit);

			const blob = Option.getOrThrow(yield* git.objectInfo(checkout, "HEAD:f.txt"));
			assert.strictEqual(blob.type, "blob");
			assert.strictEqual(blob.size, 6);
			// The full id resolves to itself.
			assert.strictEqual(Option.getOrThrow(yield* git.objectInfo(checkout, head)).oid, head);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("answers none for a name that resolves to nothing, a missing parent and a failed peel included", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			for (const name of ["no-such-ref", `${"0".repeat(39)}1`, "HEAD^2", "HEAD:f.txt^{commit}", "-x", "--help"]) {
				assert.isTrue(Option.isNone(yield* git.objectInfo(checkout, name)), name);
			}
			// Control: the seed commit's first parent is missing too, and the commit itself is not.
			assert.isTrue(Option.isNone(yield* git.objectInfo(checkout, "HEAD^1")));
			assert.isTrue(Option.isSome(yield* git.objectInfo(checkout, "HEAD^{commit}")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a name that is not one line, and fails outside a repository", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			for (const name of ["", "HEAD\nHEAD", "HEAD\0"]) {
				const error = yield* Effect.flip(git.objectInfo(checkout, name));
				assert.instanceOf(error, GitCommandError);
				assert.strictEqual(error._tag === "GitCommandError" ? error.kind : undefined, "refused", JSON.stringify(name));
			}
			const outside = yield* Effect.flip(git.objectInfo(dir, "HEAD"));
			assert.strictEqual(outside._tag, "NotARepositoryError");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.readObject (real git)", () => {
	it.effect("answers a commit's raw bytes, and each object type, checked against its id", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const head = yield* git.revParse(checkout, "HEAD");

			const commit = Option.getOrThrow(yield* git.readObject(checkout, head));
			assert.strictEqual(commit.oid, head);
			assert.strictEqual(commit.type, "commit");
			assert.strictEqual(
				commit.text.trimEnd(),
				(yield* GitFixture.git(checkout, ["cat-file", "commit", head])).trimEnd(),
			);
			assert.strictEqual(commit.bytes.length, Option.getOrThrow(yield* git.objectInfo(checkout, head)).size);
			assert.isTrue(commit.text.startsWith("tree "));

			const tree = yield* git.revParse(checkout, "HEAD^{tree}");
			assert.strictEqual(Option.getOrThrow(yield* git.readObject(checkout, tree)).type, "tree");

			const blobId = yield* git.revParse(checkout, "HEAD:keep.bin");
			const blob = Option.getOrThrow(yield* git.readObject(checkout, blobId));
			assert.strictEqual(blob.type, "blob");
			assert.deepStrictEqual([...blob.bytes], [0x00, 0x01, 0x02, 0xff]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("answers none for an id the repository holds no object for", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			assert.isTrue(Option.isNone(yield* git.readObject(checkout, "1".repeat(40))));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails with ObjectHashMismatchError for a forged loose object that git itself reads back", () =>
		Effect.gen(function* () {
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const tree = yield* git.revParse(checkout, "HEAD^{tree}");
			// A well-formed commit, written under its real id, then copied under an id it does not hash to.
			const real = yield* git.hashObject(
				checkout,
				`tree ${tree}\nauthor a <a@b.c> 1 +0000\ncommitter a <a@b.c> 1 +0000\n\nOkfit-Topic: forged\n`,
				{ type: "commit", write: true },
			);
			const forged = "1".repeat(40);
			yield* plant(path.join(checkout, ".git"), real, forged);

			// Control: git answers the forged id as though the object were its own.
			assert.include(yield* GitFixture.git(checkout, ["cat-file", "commit", forged]), "Okfit-Topic: forged");
			assert.strictEqual(Option.getOrThrow(yield* git.objectInfo(checkout, forged)).type, "commit");

			const error = yield* Effect.flip(git.readObject(checkout, forged));
			assert.instanceOf(error, ObjectHashMismatchError);
			if (error._tag !== "ObjectHashMismatchError") return;
			assert.strictEqual(error.oid, forged);
			assert.strictEqual(error.actual, real);
			assert.strictEqual(error.type, "commit");
			// The real id still reads.
			assert.strictEqual(Option.getOrThrow(yield* git.readObject(checkout, real)).oid, real);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("reads the object itself, not a replace ref's stand-in", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			const first = yield* git.revParse(checkout, "HEAD");
			const second = yield* remote.push({ "f.txt": "changed\n" }, "second");
			yield* GitFixture.git(checkout, ["fetch", "-q", "origin"]);
			yield* GitFixture.git(checkout, ["replace", first, second]);
			// Control: with the replace ref, plain git answers the second commit's bytes under the first's id.
			assert.include(yield* GitFixture.git(checkout, ["cat-file", "commit", first]), "second");
			const object = Option.getOrThrow(yield* git.readObject(checkout, first));
			assert.notInclude(object.text, "second");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("checks an object against a SHA-256 repository's own format", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const dir = yield* tempDir;
			yield* GitFixture.git(dir, ["init", "-q", "--object-format=sha256", "repo"]);
			const repo = path.join(dir, "repo");
			yield* fs.writeFileString(path.join(repo, "f.txt"), "sha256\n");
			yield* GitFixture.git(repo, ["add", "-A"]);
			yield* GitFixture.git(repo, ["commit", "-q", "-m", "first"]);
			const head = yield* git.revParse(repo, "HEAD");
			assert.strictEqual(head.length, 64);
			const commit = Option.getOrThrow(yield* git.readObject(repo, head));
			assert.include(commit.text, "first");
			assert.strictEqual((yield* git.hashObject(repo, "sha256\n")).length, 64);
			assert.deepStrictEqual(yield* git.hashFile(repo, "f.txt"), Option.some(yield* git.revParse(repo, "HEAD:f.txt")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses anything but a full lowercase hex id before it spawns", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			const head = yield* git.revParse(checkout, "HEAD");
			for (const name of ["HEAD", head.slice(0, 12), head.toUpperCase(), `${head}\n`, "--batch-all-objects"]) {
				const error = yield* Effect.flip(git.readObject(checkout, name));
				assert.strictEqual(error._tag === "GitCommandError" ? error.kind : error._tag, "refused", name);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.hashObject and Git.hashFile (real git)", () => {
	it.effect("hashObject answers git's blob id for bytes and text, and writes nothing by default", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			// The empty blob and `a\nb\nc\n`, as git names them in every SHA-1 repository.
			assert.strictEqual(yield* git.hashObject(checkout, ""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
			assert.strictEqual(yield* git.hashObject(checkout, "a\nb\nc\n"), yield* git.revParse(checkout, "HEAD:f.txt"));
			assert.strictEqual(
				yield* git.hashObject(checkout, Uint8Array.from([0x00, 0x01, 0x02, 0xff])),
				yield* git.revParse(checkout, "HEAD:keep.bin"),
			);

			const fresh = yield* git.hashObject(checkout, "never written\n");
			assert.isTrue(Option.isNone(yield* git.objectInfo(checkout, fresh)));
			// With `write`, the same id is now an object.
			assert.strictEqual(yield* git.hashObject(checkout, "never written\n", { write: true }), fresh);
			assert.strictEqual(Option.getOrThrow(yield* git.objectInfo(checkout, fresh)).type, "blob");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("hashObject converts content as a file at `path` only when asked", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(checkout, ".gitattributes"), "*.txt text eol=crlf\n");
			const raw = yield* git.hashObject(checkout, "a\r\nb\r\n");
			const converted = yield* git.hashObject(checkout, "a\r\nb\r\n", { path: "x.txt" });
			assert.strictEqual(converted, yield* git.hashObject(checkout, "a\nb\n"));
			assert.notStrictEqual(raw, converted);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("hashObject fails typed for a malformed commit, and outside a repository", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { dir, checkout } = yield* cloned();
			const malformed = yield* Effect.flip(git.hashObject(checkout, "garbage", { type: "commit" }));
			assert.instanceOf(malformed, GitCommandError);
			assert.strictEqual(malformed._tag === "GitCommandError" ? malformed.kind : undefined, "failed");
			// With `write`, git needs a repository to write into.
			const outside = yield* Effect.flip(git.hashObject(dir, "x", { write: true }));
			assert.strictEqual(outside._tag, "NotARepositoryError");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"hashFile answers the blob id the index would record, none for a missing file, and never follows a link",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const git = yield* Git;
				const { checkout } = yield* cloned();
				const tracked = yield* git.revParse(checkout, "HEAD:f.txt");
				assert.deepStrictEqual(yield* git.hashFile(checkout, "f.txt"), Option.some(tracked));
				assert.deepStrictEqual(yield* git.hashFile(checkout, path.join(checkout, "f.txt")), Option.some(tracked));
				assert.deepStrictEqual(yield* git.hashFile(checkout, "missing.txt"), Option.none());
				assert.deepStrictEqual(yield* git.hashFile(checkout, "-dash.txt"), Option.none());

				// An edit changes the id, and nothing is written for it.
				yield* fs.writeFileString(path.join(checkout, "f.txt"), "edited\n");
				const edited = Option.getOrThrow(yield* git.hashFile(checkout, "f.txt"));
				assert.notStrictEqual(edited, tracked);
				assert.isTrue(Option.isNone(yield* git.objectInfo(checkout, edited)));
				assert.deepStrictEqual(yield* git.hashFile(checkout, "f.txt", { write: true }), Option.some(edited));
				assert.isTrue(Option.isSome(yield* git.objectInfo(checkout, edited)));

				// A link is the blob of its target text, as `git add` records it, not the file it points at.
				yield* fs.symlink("keep.bin", path.join(checkout, "link"));
				const link = Option.getOrThrow(yield* git.hashFile(checkout, "link"));
				yield* GitFixture.git(checkout, ["add", "--", "link"]);
				assert.strictEqual(link, yield* git.revParse(checkout, ":link"));
				assert.notStrictEqual(link, yield* git.revParse(checkout, "HEAD:keep.bin"));
				// A dangling link still has an id; a file whose name begins with a dash is a path, not an option.
				yield* fs.symlink("nowhere", path.join(checkout, "dangling"));
				assert.deepStrictEqual(
					yield* git.hashFile(checkout, "dangling"),
					Option.some(yield* git.hashObject(checkout, "nowhere")),
				);
				yield* fs.writeFileString(path.join(checkout, "-dash.txt"), "a\nb\nc\n");
				assert.deepStrictEqual(yield* git.hashFile(checkout, "-dash.txt"), Option.some(tracked));

				const directory = yield* Effect.flip(git.hashFile(checkout, "."));
				assert.instanceOf(directory, GitCommandError);
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("hashFile applies the path's conversion, so the id is the index's", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* fs.writeFileString(path.join(checkout, ".gitattributes"), "*.txt text eol=crlf\n");
			yield* fs.writeFileString(path.join(checkout, "crlf.txt"), "a\r\nb\r\n");
			const id = Option.getOrThrow(yield* git.hashFile(checkout, "crlf.txt"));
			yield* GitFixture.git(checkout, ["add", "--", "crlf.txt"]);
			assert.strictEqual(id, yield* git.revParse(checkout, ":crlf.txt"));
			assert.strictEqual(id, yield* git.hashObject(checkout, "a\nb\n"));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.conflictMarkers (real git)", () => {
	it.effect("finds marker lines in a file whose index entry is resolved, which no index read shows", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			// A real conflict: both sides change the same line.
			yield* remote.push({ "f.txt": "a\nTHEIRS\nc\n" }, "theirs");
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nOURS\nc\n");
			yield* GitFixture.git(checkout, ["commit", "-q", "-am", "ours"]);
			const pulled = yield* Effect.flip(git.pull(checkout, { remote: "origin", ref: "main" }));
			assert.strictEqual(pulled._tag, "MergeConflictError");

			const conflicted = yield* git.conflictMarkers(checkout);
			assert.deepStrictEqual(
				conflicted.map((entry) => [entry.path, entry.unmerged, entry.markers.map((marker) => marker.kind)]),
				[
					["f.txt", true, ["ours", "separator", "theirs"]],
					// A Markdown heading underline is a `separator` line and nothing else.
					["heading.md", false, ["separator"]],
				],
			);
			assert.deepStrictEqual(
				conflicted[0]?.markers.map((marker) => marker.line),
				[2, 4, 6],
			);

			// Staged as it is: the index now calls the path resolved, and the markers are still in the file.
			yield* GitFixture.git(checkout, ["add", "--", "f.txt"]);
			assert.deepStrictEqual(
				(yield* git.lsFiles(checkout)).filter((entry) => entry.stage !== 0),
				[],
			);
			const resolved = yield* git.conflictMarkers(checkout, { paths: ["f.txt"] });
			assert.deepStrictEqual(
				resolved.map((entry) => [entry.path, entry.unmerged, entry.markers.length]),
				[["f.txt", false, 3]],
			);

			// The markers edited away: nothing is left to find there.
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nBOTH\nc\n");
			assert.deepStrictEqual(yield* git.conflictMarkers(checkout, { paths: ["f.txt"] }), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("reads git's own marker rule, skips binary files, and reads untracked files only when asked", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* fs.writeFileString(
				path.join(checkout, "f.txt"),
				"<<<<<<< ours\n||||||| base\n=======\n>>>>>>> theirs\n<<<<<<<<\n=======x\n <<<<<<< x\n>>>>>>>",
			);
			yield* fs.writeFile(
				path.join(checkout, "keep.bin"),
				Uint8Array.from([0x00, ...new TextEncoder().encode("\n<<<<<<< x\n")]),
			);
			yield* fs.writeFileString(path.join(checkout, "sp ace\nnl.txt"), "x\n>>>>>>> theirs\n");

			const tracked = yield* git.conflictMarkers(checkout, { paths: ["f.txt", "keep.bin"] });
			assert.deepStrictEqual(
				tracked.map((entry) => [entry.path, entry.markers.map((marker) => `${marker.line}:${marker.kind}`)]),
				[["f.txt", ["1:ours", "2:base", "3:separator", "4:theirs", "8:theirs"]]],
			);
			assert.isFalse((yield* git.conflictMarkers(checkout)).some((entry) => entry.path.includes("sp ace")));
			const all = yield* git.conflictMarkers(checkout, { untracked: true });
			assert.deepStrictEqual(
				all.map((entry) => entry.path),
				["f.txt", "heading.md", "sp ace\nnl.txt"],
			);

			assert.deepStrictEqual(yield* git.conflictMarkers(checkout, { paths: [] }), []);
			for (const bad of ["", "../x", "/abs", "a//b"]) {
				const error = yield* Effect.flip(git.conflictMarkers(checkout, { paths: [bad] }));
				assert.strictEqual(error._tag === "GitCommandError" ? error.kind : error._tag, "refused", bad);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("fails outside a repository", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const dir = yield* tempDir;
			assert.strictEqual((yield* Effect.flip(git.conflictMarkers(dir)))._tag, "NotARepositoryError");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("Git.push with an explicit lease (real git)", () => {
	it.effect("pushes to a URL with no tracking ref when the remote ref holds the expected id", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			const first = yield* remote.head();
			yield* GitFixture.git(checkout, ["commit", "-q", "--allow-empty", "-m", "ours"]);
			const ours = yield* git.revParse(checkout, "HEAD");
			const options = { remote: remote.url, refspec: "HEAD:refs/heads/main" };

			// Control: the bare lease has nothing to measure a URL against, so git refuses it as stale.
			const bare = yield* Effect.flip(git.push(checkout, { ...options, forceWithLease: true }));
			assert.instanceOf(bare, NonFastForwardError);
			assert.strictEqual(yield* remote.head(), first);

			// A lease on the wrong id is refused, and the remote does not move.
			const wrong = yield* Effect.flip(
				git.push(checkout, { ...options, expect: { ref: "refs/heads/main", sha: "1".repeat(40) } }),
			);
			assert.instanceOf(wrong, NonFastForwardError);
			assert.strictEqual(yield* remote.head(), first);

			yield* git.push(checkout, { ...options, expect: { ref: "refs/heads/main", sha: first } });
			assert.strictEqual(yield* remote.head(), ours);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("force-replaces a moved history under the lease, and refuses once the remote has moved again", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			const second = yield* remote.push({ "f.txt": "theirs\n" }, "theirs");
			yield* GitFixture.git(checkout, ["commit", "-q", "--allow-empty", "-m", "diverged"]);
			const ours = yield* git.revParse(checkout, "HEAD");
			const options = { remote: remote.url, refspec: "HEAD:refs/heads/main" };
			// A non-fast-forward the lease allows: the remote held exactly what was expected.
			yield* git.push(checkout, { ...options, expect: { ref: "refs/heads/main", sha: second } });
			assert.strictEqual(yield* remote.head(), ours);

			yield* GitFixture.git(checkout, ["commit", "-q", "--allow-empty", "-m", "next"]);
			const stale = yield* Effect.flip(
				git.push(checkout, { ...options, expect: { ref: "refs/heads/main", sha: second } }),
			);
			assert.instanceOf(stale, NonFastForwardError);
			assert.strictEqual(yield* remote.head(), ours);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("with no sha, creates a ref only where the remote has none", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			const head = yield* git.revParse(checkout, "HEAD");
			const options = { remote: remote.url, refspec: "HEAD:refs/heads/topic", expect: { ref: "refs/heads/topic" } };
			yield* git.push(checkout, options);
			assert.strictEqual(yield* remote.head("topic"), head);

			yield* GitFixture.git(checkout, ["commit", "-q", "--allow-empty", "-m", "next"]);
			const exists = yield* Effect.flip(git.push(checkout, options));
			assert.instanceOf(exists, NonFastForwardError);
			assert.strictEqual(yield* remote.head("topic"), head);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("refuses a lease that would not parse as one, before any spawn", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, remote } = yield* cloned();
			const head = yield* git.revParse(checkout, "HEAD");
			const cases: ReadonlyArray<{ readonly ref: string; readonly sha?: string }> = [
				{ ref: "", sha: head },
				{ ref: "refs/heads/main:refs/heads/other", sha: head },
				{ ref: "refs/heads/ma in", sha: head },
				{ ref: "refs/heads/main", sha: "main" },
				{ ref: "refs/heads/main", sha: head.slice(0, 10) },
				{ ref: "refs/heads/main", sha: "" },
			];
			for (const expect of cases) {
				const error = yield* Effect.flip(
					git.push(checkout, { remote: remote.url, refspec: "HEAD:refs/heads/main", expect }),
				);
				assert.strictEqual(
					error._tag === "GitCommandError" ? error.kind : error._tag,
					"refused",
					JSON.stringify(expect),
				);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
