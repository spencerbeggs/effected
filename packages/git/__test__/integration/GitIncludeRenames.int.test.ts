// @module-tag int
// Git.workTreePatch's include roots and the change reads' renames option against a REAL git, a real filesystem
// and NodeServices.layer. Each test builds its own scoped temp directory: a seeded bare remote and a clone of it to
// edit. Nothing reaches the network.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { vi } from "vitest";
import { Git, GitCommandError, NameStatusEntry } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const WORKFLOW = "name: ci\non: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps: []\n";

const SEED: Readonly<Record<string, string>> = {
	".github/workflows/ci.yml": WORKFLOW,
	"alpha/a.txt": "a\n",
	"docs/index.md": "index\n",
	"docs/p*.md": "star\n",
	"docs/pq.md": "pq\n",
	"outside.txt": "outside\n",
};

/** A clone of a seeded remote at `<dir>/checkout`, with rename detection pinned on so the default is known. */
const cloned = Effect.fn("cloned")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-include-" });
	const remote = yield* GitFixture.makeRemote(dir, SEED);
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	yield* GitFixture.git(checkout, ["config", "diff.renames", "true"]);
	return { dir, checkout };
});

const write = Effect.fn("write")(function* (root: string, files: Readonly<Record<string, string>>) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	for (const [relative, content] of Object.entries(files)) {
		const target = path.join(root, relative);
		yield* fs.makeDirectory(path.dirname(target), { recursive: true });
		yield* fs.writeFileString(target, content);
	}
});

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** The `diff --git` headers of a patch, in order. */
const headers = (patch: string): ReadonlyArray<string> =>
	patch.split("\n").filter((line) => line.startsWith("diff --git "));

/** `.github/workflows/ci.yml` moved under `alpha/` with `git mv`, staged and not committed. */
const moved = Effect.fn("moved")(function* () {
	const repo = yield* cloned();
	yield* GitFixture.git(repo.checkout, ["mv", ".github/workflows/ci.yml", "alpha/ci.yml"]);
	return repo;
});

describe("Git.workTreePatch include (real git)", () => {
	it.effect("carries only paths under the roots, matched literally, less the excludes", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* write(checkout, {
				"alpha/a.txt": "A\n",
				"alpha/new.txt": "new\n",
				"docs/index.md": "INDEX\n",
				"docs/p*.md": "STAR\n",
				"docs/pq.md": "PQ\n",
				"outside.txt": "OUTSIDE\n",
				"untracked-outside.txt": "u\n",
			});

			const patch = text(
				yield* git.workTreePatch(checkout, "HEAD", { include: ["alpha", "docs/p*.md"], exclude: ["**/index.md"] }),
			);
			// `docs/p*.md` is the one file of that name: as a glob it would also have carried `docs/pq.md`.
			assert.deepStrictEqual(headers(patch), [
				"diff --git a/alpha/a.txt b/alpha/a.txt",
				"diff --git a/alpha/new.txt b/alpha/new.txt",
				"diff --git a/docs/p*.md b/docs/p*.md",
			]);

			// Control: the same exclude with no include carries every other change.
			const whole = headers(text(yield* git.workTreePatch(checkout, "HEAD", { exclude: ["**/index.md"] })));
			for (const file of ["docs/pq.md", "outside.txt", "untracked-outside.txt"]) {
				assert.include(whole, `diff --git a/${file} b/${file}`, file);
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a root that matches nothing is an empty patch, an empty include and a malformed root are refused", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* cloned();
			yield* write(checkout, { "outside.txt": "OUTSIDE\n" });
			assert.strictEqual((yield* git.workTreePatch(checkout, "HEAD", { include: ["no-such-root"] })).length, 0);
			for (const include of [[], ["."], ["/alpha"], ["../alpha"]]) {
				const refused = yield* Effect.flip(git.workTreePatch(checkout, "HEAD", { include }));
				assert.instanceOf(refused, GitCommandError, JSON.stringify(include));
				if (refused instanceof GitCommandError) assert.strictEqual(refused.kind, "refused");
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("roots resolve from the work tree's root whatever the working directory", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const { checkout } = yield* cloned();
			yield* write(checkout, { "alpha/a.txt": "A\n", "docs/pq.md": "PQ\n" });
			const patch = text(yield* git.workTreePatch(path.join(checkout, "docs"), "HEAD", { include: ["alpha"] }));
			assert.deepStrictEqual(headers(patch), ["diff --git a/alpha/a.txt b/alpha/a.txt"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a move into a root travels as the new file alone, and the deletion outside it stays behind", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const fs = yield* FileSystem.FileSystem;
			const { dir, checkout } = yield* moved();

			const patch = text(yield* git.workTreePatch(checkout, "HEAD", { include: ["alpha"] }));
			assert.deepStrictEqual(headers(patch), ["diff --git a/alpha/ci.yml b/alpha/ci.yml"]);
			assert.include(patch, "new file mode");
			assert.notInclude(patch, ".github");

			// Replayed, the workflow outside the root is still there.
			const target = path.join(dir, "target");
			yield* git.worktreeAdd(checkout, target, { ref: "HEAD", detach: true });
			yield* git.apply(target, patch, { threeWay: true });
			assert.strictEqual(yield* fs.readFileString(path.join(target, "alpha/ci.yml")), WORKFLOW);
			assert.strictEqual(yield* fs.readFileString(path.join(target, ".github/workflows/ci.yml")), WORKFLOW);

			// Control: without include the move is one rename that takes the workflow away.
			const whole = text(yield* git.workTreePatch(checkout, "HEAD"));
			assert.include(whole, "rename from .github/workflows/ci.yml\nrename to alpha/ci.yml\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("renames: false on the change reads (real git)", () => {
	it.effect("workingChanges and stagedChanges list both halves of a git mv only with renames: false", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* moved();
			// Control: with detection on, the deletion outside `alpha/` is not in the answer at all.
			assert.deepStrictEqual(yield* git.workingChanges(checkout), ["alpha/ci.yml"]);
			assert.deepStrictEqual(yield* git.stagedChanges(checkout), ["alpha/ci.yml"]);
			assert.deepStrictEqual([...(yield* git.workingChanges(checkout, { renames: false }))].sort(), [
				".github/workflows/ci.yml",
				"alpha/ci.yml",
			]);
			assert.deepStrictEqual([...(yield* git.stagedChanges(checkout, { renames: false }))].sort(), [
				".github/workflows/ci.yml",
				"alpha/ci.yml",
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("nameStatus reads a git mv as D + A with renames: false, and as R100 without", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* moved();
			assert.deepStrictEqual(yield* git.nameStatus(checkout, { base: "HEAD" }), [
				NameStatusEntry.make({ status: "renamed", path: "alpha/ci.yml", oldPath: ".github/workflows/ci.yml" }),
			]);
			assert.deepStrictEqual(yield* git.nameStatus(checkout, { base: "HEAD", renames: false }), [
				NameStatusEntry.make({ status: "deleted", path: ".github/workflows/ci.yml" }),
				NameStatusEntry.make({ status: "added", path: "alpha/ci.yml" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("log lists both halves of a committed move only with renames: false, and refuses it with follow", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* moved();
			yield* GitFixture.git(checkout, ["commit", "-qm", "move the workflow"]);
			const paths = function* (options: Parameters<typeof git.log>[1]) {
				const [latest] = yield* git.log(checkout, { limit: 1, ...options });
				return [...(latest?.paths ?? [])].sort();
			};
			assert.deepStrictEqual(yield* paths({}), ["alpha/ci.yml"]);
			assert.deepStrictEqual(yield* paths({ renames: false }), [".github/workflows/ci.yml", "alpha/ci.yml"]);
			yield* GitFixture.git(checkout, ["config", "diff.renames", "false"]);
			assert.deepStrictEqual(yield* paths({}), [".github/workflows/ci.yml", "alpha/ci.yml"]);
			assert.deepStrictEqual(yield* paths({ renames: true }), ["alpha/ci.yml"]);

			// git itself accepts --follow --no-renames and keeps following the rename, so the member refuses the pair.
			const raw = yield* GitFixture.git(checkout, [
				"log",
				"-z",
				"--format=%H",
				"--name-only",
				"--follow",
				"--no-renames",
				"--",
				"alpha/ci.yml",
			]);
			assert.include(raw, ".github/workflows/ci.yml");
			const refused = yield* Effect.flip(git.log(checkout, { paths: ["alpha/ci.yml"], follow: true, renames: false }));
			assert.instanceOf(refused, GitCommandError);
			if (refused instanceof GitCommandError) assert.strictEqual(refused.kind, "refused");
			const followed = yield* git.log(checkout, { paths: ["alpha/ci.yml"], follow: true });
			assert.strictEqual(followed.length, 2);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("committed, the range reads split the move the same way, and renames: true overrides the config", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* moved();
			const base = yield* git.revParse(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["commit", "-qm", "move the workflow"]);
			const range = { base, head: "HEAD" };
			assert.deepStrictEqual(yield* git.changedFiles(checkout, range), ["alpha/ci.yml"]);
			assert.deepStrictEqual(yield* git.changedFiles(checkout, { ...range, renames: false }), [
				".github/workflows/ci.yml",
				"alpha/ci.yml",
			]);
			assert.deepStrictEqual(yield* git.nameStatus(checkout, { ...range, renames: false }), [
				NameStatusEntry.make({ status: "deleted", path: ".github/workflows/ci.yml" }),
				NameStatusEntry.make({ status: "added", path: "alpha/ci.yml" }),
			]);
			// With detection off in config, `renames: true` still pairs the move.
			yield* GitFixture.git(checkout, ["config", "diff.renames", "false"]);
			assert.strictEqual((yield* git.nameStatus(checkout, range)).length, 2);
			assert.deepStrictEqual(yield* git.nameStatus(checkout, { ...range, renames: true }), [
				NameStatusEntry.make({ status: "renamed", path: "alpha/ci.yml", oldPath: ".github/workflows/ci.yml" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
