// @module-tag int
// GitFixture.layerIsolated against a REAL git: a machine's own global config and global excludes file reach the real
// Git service through the inherited environment, and do not under the isolated layer. The "machine" is simulated with
// run options (a HOME and XDG_CONFIG_HOME holding a .gitconfig and git/ignore), never by changing process.env.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { vi } from "vitest";
import { Git } from "../../src/Git.js";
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

/** Seeds the machine's home and a repository holding `secret.txt`, and answers what git reports there. */
const report = (isolate: boolean) =>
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
		const options = isolate ? GitFixture.layerIsolated.pipe(Layer.provide(machine(home))) : machine(home);
		return yield* Effect.gen(function* () {
			const git = yield* Git;
			return {
				value: yield* git.configGet(repo, "probe.value"),
				ignored: yield* git.checkIgnore(repo, ["secret.txt"]),
			};
		}).pipe(Effect.provide(options));
	}).pipe(Effect.scoped);

const RealGit = Layer.provideMerge(Git.layer, NodeServices.layer);

describe("GitFixture.layerIsolated (real git)", () => {
	it.effect("control: the real Git service reads the machine's global config and global excludes file", () =>
		Effect.gen(function* () {
			const { value, ignored } = yield* report(false);
			assert.deepStrictEqual(value, Option.some("leaked"));
			assert.deepStrictEqual(ignored, ["secret.txt"]);
		}).pipe(Effect.provide(RealGit)),
	);

	it.effect("under it, the same Git service reads neither", () =>
		Effect.gen(function* () {
			const { value, ignored } = yield* report(true);
			assert.deepStrictEqual(value, Option.none());
			assert.deepStrictEqual(ignored, []);
		}).pipe(Effect.provide(RealGit)),
	);
});
