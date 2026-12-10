// @module-tag int
// GitFixture.layerIsolated against a REAL git: a machine's own global config and global excludes file reach the real
// Git service through the inherited environment, and do not under the isolated layer. The "machine" is simulated with
// run options (a HOME and XDG_CONFIG_HOME holding a .gitconfig and git/ignore), never by changing process.env.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { vi } from "vitest";
import { Git, NotARepositoryError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

/** A developer's machine: a home whose .gitconfig sets a key, and an XDG config whose git/ignore ignores a file. */
const machine = (home: string) =>
	Git.layerRunOptions({
		env: { HOME: home, XDG_CONFIG_HOME: `${home}/.config` },
		// Whatever the host running this test sets, the simulated machine reads its config from `home`.
		unset: ["GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM"],
	});

/** The variable the extra run options set, read back through `git var`, which prints it as git's own process sees it. */
const EXTRA = { GIT_EDITOR: "fixture-extra-editor" };

/** Which run-options layer `report` provides over the simulated machine. */
type Arrangement = "machine" | "isolated" | "isolatedWith" | "mergeAll";

const arrange = (arrangement: Arrangement, home: string): Layer.Layer<never, unknown, FileSystem.FileSystem> => {
	switch (arrangement) {
		case "machine":
			return machine(home);
		case "isolated":
			return GitFixture.layerIsolated.pipe(Layer.provide(machine(home)));
		case "isolatedWith":
			return GitFixture.layerIsolatedWith({ env: EXTRA }).pipe(Layer.provide(machine(home)));
		case "mergeAll":
			// The trap the fixture's TSDoc names: two run-options layers side by side.
			return Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions({ env: EXTRA })).pipe(
				Layer.provide(machine(home)),
			);
	}
};

/** Seeds the machine's home and a repository holding `secret.txt`, and answers what git reports there. */
const report = (arrangement: Arrangement) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-fixture-isolated-" });
		const home = path.join(dir, "home");
		yield* fs.makeDirectory(path.join(home, ".config", "git"), { recursive: true });
		yield* fs.writeFileString(path.join(home, ".gitconfig"), "[probe]\n\tvalue = leaked\n");
		yield* fs.writeFileString(path.join(home, ".config", "git", "ignore"), "secret.txt\n");
		const repo = path.join(dir, "repo");
		yield* fs.makeDirectory(repo);
		yield* GitFixture.git(repo, ["init", "-q"]);
		yield* fs.writeFileString(path.join(repo, "secret.txt"), "x\n");
		return yield* Effect.gen(function* () {
			const git = yield* Git;
			return {
				value: yield* git.configGet(repo, "probe.value"),
				ignored: yield* git.checkIgnore(repo, ["secret.txt"]),
				editor: (yield* git.raw(repo, ["var", "GIT_EDITOR"])).stdout.trim(),
			};
		}).pipe(Effect.provide(arrange(arrangement, home)));
	}).pipe(Effect.scoped);

const RealGit = Layer.provideMerge(Git.layer, NodeServices.layer);

describe("GitFixture.layerIsolated (real git)", () => {
	it.effect("control: the real Git service reads the machine's global config and global excludes file", () =>
		Effect.gen(function* () {
			const { value, ignored } = yield* report("machine");
			assert.deepStrictEqual(value, Option.some("leaked"));
			assert.deepStrictEqual(ignored, ["secret.txt"]);
		}).pipe(Effect.provide(RealGit)),
	);

	it.effect("under it, the same Git service reads neither", () =>
		Effect.gen(function* () {
			const { value, ignored } = yield* report("isolated");
			assert.deepStrictEqual(value, Option.none());
			assert.deepStrictEqual(ignored, []);
		}).pipe(Effect.provide(RealGit)),
	);
});

describe("GitFixture.layerIsolatedWith (real git)", () => {
	it.effect("isolates as layerIsolated does and also carries the extra env", () =>
		Effect.gen(function* () {
			const { value, ignored, editor } = yield* report("isolatedWith");
			assert.deepStrictEqual(value, Option.none());
			assert.deepStrictEqual(ignored, []);
			assert.strictEqual(editor, EXTRA.GIT_EDITOR);
		}).pipe(Effect.provide(RealGit)),
	);

	it.effect("control: merging layerIsolated beside layerRunOptions loses the isolation or the extra env", () =>
		Effect.gen(function* () {
			const { value, editor } = yield* report("mergeAll");
			const isolated = Option.isNone(value);
			const carried = editor === EXTRA.GIT_EDITOR;
			assert.isFalse(isolated && carried, "the trap layerIsolatedWith replaces did not reproduce");
		}).pipe(Effect.provide(RealGit)),
	);
});

describe("GitFixture.outsideRepository (real git)", () => {
	it.effect("is outside any repository even when one holds its root, through the ceiling it sets", () =>
		Effect.gen(function* () {
			const { root, cwd, runOptions } = yield* GitFixture.outsideRepository;
			// A repository at the ceiling itself: git started in `cwd` would find it by walking up.
			yield* GitFixture.git(root, ["init", "-q"]);
			const git = yield* Git;
			const control = yield* Git.withRunOptions(git.repoRoot(cwd), GitFixture.runOptions);
			assert.strictEqual(control, root);
			const error = yield* Effect.flip(Git.withRunOptions(git.repoRoot(cwd), runOptions));
			assert.instanceOf(error, NotARepositoryError);
			assert.strictEqual(runOptions.env.GIT_CEILING_DIRECTORIES, root);
		}).pipe(Effect.scoped, Effect.provide(RealGit)),
	);

	it.effect("removes both directories when its scope closes", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const { root, cwd } = yield* Effect.scoped(
				Effect.gen(function* () {
					const made = yield* GitFixture.outsideRepository;
					assert.isTrue(yield* fs.exists(made.cwd));
					assert.deepStrictEqual(yield* fs.readDirectory(made.cwd), []);
					return made;
				}),
			);
			assert.isFalse(yield* fs.exists(cwd));
			assert.isFalse(yield* fs.exists(root));
		}).pipe(Effect.provide(RealGit)),
	);
});
