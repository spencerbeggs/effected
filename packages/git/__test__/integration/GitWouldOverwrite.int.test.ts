// @module-tag int
// Git.wouldOverwrite against a REAL git and the host's own filesystem: each test commits a target on top of a seeded
// clone, moves the checkout back, puts something in the target's way, and asks what a forced move would destroy.
// Where it matters, the test then makes the forced move and shows the loss is real. Nothing reaches the network.

import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { vi } from "vitest";
import { Git, OverwriteEntry, UnknownRefError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

/** Whether the volume under the temp directory folds case (default APFS, NTFS); the fold test runs only there. */
const hostFoldsCase = (() => {
	const probe = mkdtempSync(join(tmpdir(), "git-case-"));
	try {
		writeFileSync(join(probe, "probe"), "");
		return existsSync(join(probe, "PROBE"));
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
})();

/** Whether that volume also treats a decomposed name as its precomposed one (APFS); the precompose rows run only there. */
const hostFoldsNormalization = (() => {
	const probe = mkdtempSync(join(tmpdir(), "git-nfd-"));
	try {
		writeFileSync(join(probe, "cafe\u0301"), "");
		return existsSync(join(probe, "caf\u00e9"));
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
})();

const SEED: Readonly<Record<string, string>> = {
	"f.txt": "f\n",
	".gitignore": "build/\ncache/\n",
	"lib/a.txt": "a\n",
	"lib/b.txt": "b\n",
};

const write = Effect.fn("write")(function* (root: string, files: Readonly<Record<string, string>>) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	for (const [relative, content] of Object.entries(files)) {
		const target = path.join(root, relative);
		yield* fs.makeDirectory(path.dirname(target), { recursive: true });
		yield* fs.writeFileString(target, content);
	}
});

/**
 * A clone of the seed whose `target` commit is `change` applied on top of it, with the checkout moved back to the
 * seed: a clean work tree at `HEAD`, and `target` naming the commit a forced move would go to.
 */
const staged = <R>(change: (checkout: string) => Effect.Effect<void, never, R>) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const git = yield* Git;
		const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-overwrite-" });
		const remote = yield* GitFixture.makeRemote(dir, SEED);
		const checkout = path.join(dir, "checkout");
		yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
		const base = yield* git.revParse(checkout, "HEAD");
		yield* change(checkout);
		yield* GitFixture.git(checkout, ["add", "-A"]);
		yield* GitFixture.git(checkout, ["commit", "-qm", "target"]);
		const target = yield* git.revParse(checkout, "HEAD");
		yield* GitFixture.git(checkout, ["reset", "-q", "--hard", base]);
		return { checkout, target };
	});

const removeAll = (checkout: string, relative: string) =>
	Effect.flatMap(Path.Path, (path) =>
		Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(path.join(checkout, relative), { recursive: true })),
	);

const entry = (fields: ConstructorParameters<typeof OverwriteEntry>[0]) => OverwriteEntry.make(fields);

describe("Git.wouldOverwrite (real git)", () => {
	it.effect("a clean checkout loses nothing, however much the target changes", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				Effect.gen(function* () {
					yield* write(checkout, { "f.txt": "F\n", "new.txt": "new\n", "lib/c.txt": "c\n" });
					yield* removeAll(checkout, "lib/a.txt");
				}).pipe(Effect.orDie),
			);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("every tracked change is modified, a staged new file included, the target's paths or not", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "new.txt": "new\n" }).pipe(Effect.orDie),
			);
			yield* write(checkout, { "f.txt": "edited\n", "added.txt": "added\n" });
			yield* GitFixture.git(checkout, ["add", "added.txt"]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "added.txt", reason: "modified" }),
				entry({ path: "f.txt", reason: "modified" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an untracked file at a path the target tracks is untracked, and checkout -f really replaces it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "new.txt": "theirs\n" }).pipe(Effect.orDie),
			);
			yield* write(checkout, { "new.txt": "mine\n", "elsewhere.txt": "kept\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "new.txt", reason: "untracked", found: "file" }),
			]);
			yield* GitFixture.git(checkout, ["checkout", "-q", "-f", target]);
			assert.strictEqual(yield* fs.readFileString(path.join(checkout, "new.txt")), "theirs\n");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an ignored file the target tracks, inside an ignored directory, is ignored", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				Effect.gen(function* () {
					yield* write(checkout, { "build/out.txt": "theirs\n" });
					yield* GitFixture.git(checkout, ["add", "-f", "build/out.txt"]);
				}).pipe(Effect.orDie),
			);
			yield* write(checkout, { "build/out.txt": "mine\n", "build/other.txt": "kept\n" });
			// The ignored directory is the user's own, so it is named too; the narrower answer names the file alone.
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "build", reason: "ignored-parent", found: "directory" }),
				entry({ path: "build/out.txt", reason: "ignored", found: "file" }),
			]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target, { untrackedParents: false }), [
				entry({ path: "build/out.txt", reason: "ignored", found: "file" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a file where the target needs a directory is a kind-change at that parent", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "docs/guide/a.md": "a\n" }).pipe(Effect.orDie),
			);
			yield* write(checkout, { docs: "a file in the way\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "docs", reason: "kind-change", found: "file" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an untracked or ignored directory where the target puts a file is a kind-change", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				Effect.gen(function* () {
					yield* write(checkout, { tools: "a file\n", cache: "a file\n" });
					yield* GitFixture.git(checkout, ["add", "-f", "cache"]);
				}).pipe(Effect.orDie),
			);
			yield* write(checkout, { "tools/x.txt": "mine\n", "cache/blob": "ignored\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "cache", reason: "kind-change", found: "directory" }),
				entry({ path: "tools", reason: "kind-change", found: "directory" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a tracked directory becoming a file loses nothing unless it holds untracked content", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				Effect.gen(function* () {
					yield* removeAll(checkout, "lib");
					yield* write(checkout, { lib: "now a file\n" });
				}).pipe(Effect.orDie),
			);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), []);
			yield* write(checkout, { "lib/scratch.txt": "mine\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "lib", reason: "kind-change", found: "directory" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a link is never followed: an untracked link where a directory goes is a kind-change", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "linked/file.txt": "theirs\n" }).pipe(Effect.orDie),
			);
			// The link points at a real directory, so following it would have found a directory and passed.
			yield* fs.symlink(path.join(checkout, "lib"), path.join(checkout, "linked"));
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "linked", reason: "kind-change", found: "symlink" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect.skipIf(!hostFoldsCase)("a name that collides only under the volume's folding is a fold-collision", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "README.md": "theirs\n" }).pipe(Effect.orDie),
			);
			yield* write(checkout, { "readme.md": "mine\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "README.md", reason: "fold-collision", found: "file", onDisk: "readme.md" }),
			]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect.skipIf(!hostFoldsNormalization)(
		"reads core.precomposeunicode as git does: yes, on, 1 and a bare key are true, a decomposed name no clash",
		() =>
			Effect.gen(function* () {
				const git = yield* Git;
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const nfc = "caf\u00e9.txt";
				const nfd = "cafe\u0301.txt";
				const { checkout, target } = yield* staged((checkout) =>
					write(checkout, { [nfc]: "theirs\n" }).pipe(Effect.orDie),
				);
				// HEAD tracks no such file; put the precomposed one in HEAD, then respell it decomposed on disk.
				yield* write(checkout, { [nfc]: "base\n" });
				yield* GitFixture.git(checkout, ["add", "--", nfc]);
				yield* GitFixture.git(checkout, ["commit", "-qm", "base"]);
				yield* fs.rename(path.join(checkout, nfc), path.join(checkout, nfd));
				assert.include(yield* fs.readDirectory(checkout), nfd);
				const config = path.join(checkout, ".git", "config");
				const original = yield* fs.readFileString(config);
				const collision = [entry({ path: nfc, reason: "fold-collision", found: "file", onDisk: nfd })];
				// The line as written in [core]: a bare key, and `key =` (empty, which git reads as false).
				for (const [line, precompose] of [
					["precomposeunicode = yes", true],
					["precomposeunicode = on", true],
					["precomposeunicode = 1", true],
					["precomposeunicode", true],
					["precomposeunicode = false", false],
					["precomposeunicode =", false],
				] as const) {
					const stripped = original.replace(/^\s*precomposeunicode\b.*$/gim, "");
					yield* fs.writeFileString(config, `${stripped}[core]\n\t${line}\n`);
					assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), precompose ? [] : collision, line);
				}
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("answers root-relative paths from a subdirectory, and fails typed on an unknown ref", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "new.txt": "theirs\n" }).pipe(Effect.orDie),
			);
			yield* write(checkout, { "new.txt": "mine\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(path.join(checkout, "lib"), target), [
				entry({ path: "new.txt", reason: "untracked", found: "file" }),
			]);
			const unknown = yield* Effect.flip(git.wouldOverwrite(checkout, "no-such-ref"));
			assert.instanceOf(unknown, UnknownRefError);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a local edit to a file the target removes is modified, and checkout -f really loses it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { checkout, target } = yield* staged((checkout) => removeAll(checkout, "lib/a.txt").pipe(Effect.orDie));
			yield* write(checkout, { "lib/a.txt": "my edit\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "lib/a.txt", reason: "modified" }),
			]);
			yield* GitFixture.git(checkout, ["checkout", "-q", "-f", target]);
			assert.isFalse(yield* fs.exists(path.join(checkout, "lib/a.txt")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a removal through a parent replaced by a link names the link, which is never followed", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const { checkout, target } = yield* staged((checkout) => removeAll(checkout, "lib/a.txt").pipe(Effect.orDie));
			// The tracked directory is now a link to a directory of the user's own, holding a file of the same name.
			yield* removeAll(checkout, "lib");
			yield* write(checkout, { "elsewhere/a.txt": "mine\n", "elsewhere/b.txt": "b\n" });
			yield* fs.symlink(path.join(checkout, "elsewhere"), path.join(checkout, "lib"));
			const lost = yield* git.wouldOverwrite(checkout, target);
			assert.deepInclude(lost, entry({ path: "lib", reason: "kind-change", found: "symlink" }));
			// Nothing behind the link is looked at or named.
			assert.isUndefined(lost.find((item) => item.path.startsWith("elsewhere")));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an untracked directory under a path the target adds is untracked-parent, unless opted out", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				write(checkout, { "notes/deep/theirs.txt": "theirs\n" }).pipe(Effect.orDie),
			);
			// A directory of the user's own that `HEAD` does not track, holding another file: the move writes into it.
			yield* write(checkout, { "notes/mine.txt": "mine\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "notes", reason: "untracked-parent", found: "directory" }),
			]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target, { untrackedParents: false }), []);
			// A directory `HEAD` tracks is no such parent: the target adds a file beside tracked ones.
			const beside = yield* staged((checkout) => write(checkout, { "lib/new.txt": "theirs\n" }).pipe(Effect.orDie));
			assert.deepStrictEqual(yield* git.wouldOverwrite(beside.checkout, beside.target), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("an ignored directory under a path the target adds is ignored-parent", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, target } = yield* staged((checkout) =>
				Effect.gen(function* () {
					yield* write(checkout, { "build/out/theirs.txt": "theirs\n" });
					yield* GitFixture.git(checkout, ["add", "-f", "build/out/theirs.txt"]);
				}).pipe(Effect.orDie),
			);
			yield* write(checkout, { "build/mine.o": "mine\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "build", reason: "ignored-parent", found: "directory" }),
			]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target, { untrackedParents: false }), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a submodule whose work tree holds changes is submodule-modified, unless opted out", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-overwrite-sub-" });
			const inner = yield* GitFixture.makeRemote(dir, { "in.txt": "in\n" }, { name: "inner" });
			const outer = yield* GitFixture.makeRemote(dir, SEED, { name: "outer" });
			const checkout = path.join(dir, "checkout");
			yield* GitFixture.git(dir, ["clone", "-q", outer.path, checkout]);
			yield* GitFixture.git(checkout, ["submodule", "add", "-q", inner.url, "sub"]);
			yield* GitFixture.git(checkout, ["commit", "-qm", "submodule"]);
			yield* write(checkout, { "f.txt": "theirs\n" });
			yield* GitFixture.git(checkout, ["commit", "-qam", "target"]);
			const target = yield* git.revParse(checkout, "HEAD");
			yield* GitFixture.git(checkout, ["reset", "-q", "--hard", "HEAD~1"]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), []);
			// A change inside the submodule's own work tree, its checked-out commit unmoved.
			yield* write(checkout, { "sub/in.txt": "edited inside\n" });
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target), [
				entry({ path: "sub", reason: "submodule-modified" }),
			]);
			assert.deepStrictEqual(yield* git.wouldOverwrite(checkout, target, { submodules: false }), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
