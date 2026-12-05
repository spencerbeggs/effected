// @module-tag int
// GitFixture.makeRemote's network option and GitFixture.layerWith against a REAL git: a remote with an
// https://example.invalid address, rewritten by a fixture-owned user-scope config to its bare repository, cloned and
// fetched under strict untrusted mode. Nothing reaches the network: example.invalid never resolves, and the fixture
// still allows only the file transport.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, FileSystem, Layer, Option, Path, Scope } from "effect";
import { ChildProcess } from "effect/process";
import { vi } from "vitest";
import { Git, GitCommandError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const tempDir = Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectoryScoped({ prefix: "git-network-" }));

describe("GitFixture.makeRemote network (real git)", () => {
	it.effect("adds an example.invalid address and a config file holding only its rewrite, removed with the scope", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const scope = yield* Scope.make();
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { name: "docs", network: true }).pipe(
				Scope.provide(scope),
			);
			assert.strictEqual(remote.networkUrl, "https://example.invalid/docs.git");
			assert.strictEqual(remote.globalConfig, path.join(dir, "docs.gitconfig"));
			const listed = yield* GitFixture.git(dir, ["config", "--file", remote.globalConfig, "--list"]);
			assert.deepStrictEqual(listed.trim().split("\n"), [
				`url.${remote.url}.insteadof=https://example.invalid/docs.git`,
				"protocol.file.allow=always",
			]);
			yield* Scope.close(scope, Exit.void);
			assert.isFalse(yield* fs.exists(remote.globalConfig));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect(
		"the config file alone lets a process with only GIT_CONFIG_GLOBAL clone under GIT_PROTOCOL_FROM_USER=0",
		() =>
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const dir = yield* tempDir;
				const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { network: true });
				// A child outside the fixture's environment, as a consumer's spawned CLI is: none of the fixture's
				// per-process config (which allows the file transport itself), only the user-scope file.
				const cloneWith = (globalConfig: string, directory: string) =>
					Effect.gen(function* () {
						const handle = yield* ChildProcess.make("git", ["clone", "-q", remote.networkUrl, directory], {
							cwd: dir,
							env: {
								PATH: process.env.PATH ?? "",
								HOME: dir,
								GIT_CONFIG_GLOBAL: globalConfig,
								GIT_CONFIG_NOSYSTEM: "1",
								GIT_PROTOCOL_FROM_USER: "0",
								GIT_TERMINAL_PROMPT: "0",
							},
							extendEnv: false,
							stdin: "ignore",
							stdout: "ignore",
							stderr: "ignore",
						});
						return yield* handle.exitCode;
					}).pipe(Effect.scoped);
				assert.strictEqual(yield* cloneWith(remote.globalConfig, "with-allow"), 0);
				// Control: the same rewrite without protocol.file.allow is refused.
				const rewriteOnly = path.join(dir, "rewrite-only.gitconfig");
				yield* fs.writeFileString(rewriteOnly, `[url "${remote.url}"]\n\tinsteadOf = ${remote.networkUrl}\n`);
				assert.notStrictEqual(yield* cloneWith(rewriteOnly, "without-allow"), 0);
			}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("without network the answer is a plain LocalRemote and no config file is written", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" });
			assert.isFalse("networkUrl" in remote);
			assert.isFalse(yield* fs.exists(path.join(dir, "remote.gitconfig")));
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("GitFixture.layerWith (real git)", () => {
	it.effect("strict untrusted mode clones and fetches the network address under layerWith({ globalConfig })", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { network: true });
			const checkout = path.join(dir, "checkout");
			const strict = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
				Git.withRunOptions(effect, { untrusted: true }).pipe(
					Effect.provide(GitFixture.layerWith({ globalConfig: remote.globalConfig })),
				);

			yield* strict(git.clone(dir, { url: remote.networkUrl, directory: checkout }));
			assert.deepStrictEqual(yield* git.remoteUrl(checkout, { remote: "origin" }), Option.some(remote.networkUrl));
			const pushed = yield* remote.push({ "b.txt": "b\n" }, "second");
			yield* strict(git.fetch(checkout, { remote: "origin", ref: "main" }));
			assert.strictEqual(yield* strict(git.revParse(checkout, "FETCH_HEAD")), pushed);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("the same untrusted clone fails under GitFixture.layer, which keeps GIT_CONFIG_GLOBAL=/dev/null", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { network: true });
			assert.strictEqual(GitFixture.env.GIT_CONFIG_GLOBAL, "/dev/null");
			const failure = yield* Effect.flip(
				Git.withRunOptions(git.clone(dir, { url: remote.networkUrl, directory: path.join(dir, "checkout") }), {
					untrusted: true,
				}),
			);
			assert.instanceOf(failure, GitCommandError);
			// No rewrite: git tried the https transport itself, which the fixture does not allow.
			if (failure instanceof GitCommandError) assert.include(failure.stderr, "transport 'https' not allowed");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("strict untrusted mode refuses a clone by the remote's file URL, with or without the config", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const path = yield* Path.Path;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { network: true });
			const checkout = path.join(dir, "checkout");
			yield* git.clone(dir, { url: remote.url, directory: checkout });
			const refused = yield* Effect.flip(
				Git.withRunOptions(git.fetch(checkout, { remote: "origin", ref: "main" }), { untrusted: true }).pipe(
					Effect.provide(GitFixture.layerWith({ globalConfig: remote.globalConfig })),
				),
			);
			assert.instanceOf(refused, GitCommandError);
			if (refused instanceof GitCommandError) {
				assert.strictEqual(refused.kind, "refused");
				assert.strictEqual(refused.reason, "repository-config");
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("layerWith reads the user-scope file it names, and GitFixture.layer reads none", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const dir = yield* tempDir;
			const remote = yield* GitFixture.makeRemote(dir, { "a.txt": "a\n" }, { network: true });
			const global = git.configGet(remote.path, "protocol.file.allow", { scope: "global" });
			assert.deepStrictEqual(yield* global, Option.none());
			assert.deepStrictEqual(
				yield* global.pipe(Effect.provide(GitFixture.layerWith({ globalConfig: remote.globalConfig }))),
				Option.some("always"),
			);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
