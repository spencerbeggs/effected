// @module-tag int
// Git.configListWithScope against a REAL git: a user-scope config that `[include]`s and `[includeIf]`s files, read
// with includes followed and each entry's scope, beside a checkout's own local config. The user-scope file is the
// fixture's `globalConfig`, written in each test's temp directory; nothing reads the host's config.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import { vi } from "vitest";
import { Git, ScopedConfigEntry } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";
import { withoutAllowList } from "../allowListSeam.js";

vi.mock("../../src/internal/allowList.js", async (original) =>
	(await import("../allowListSeam.js")).mockAllowList(await original()),
);

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

/** A user-scope config including `inc.cfg` always and `cond.cfg` for the checkout's gitdir, plus the checkout. */
const setup = Effect.fn("setup")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-config-scope-" });
	const checkout = path.join(dir, "checkout");
	const outside = path.join(dir, "outside");
	yield* fs.makeDirectory(checkout);
	yield* fs.makeDirectory(outside);
	yield* GitFixture.git(checkout, ["init", "-q"]);
	const real = yield* fs.realPath(checkout);
	yield* fs.writeFileString(path.join(dir, "inc.cfg"), "[user]\n\tsigningkey = INCLUDED\n");
	yield* fs.writeFileString(path.join(dir, "cond.cfg"), '[gpg]\n\tformat = ssh\n[gpg "ssh"]\n\tprogram = ssh-keygen\n');
	const globalConfig = path.join(dir, "gitconfig");
	yield* fs.writeFileString(
		globalConfig,
		`[include]\n\tpath = ${path.join(dir, "inc.cfg")}\n[includeIf "gitdir:${real}/"]\n\tpath = ${path.join(dir, "cond.cfg")}\n`,
	);
	yield* GitFixture.git(checkout, ["config", "user.signingkey", "LOCAL"]);
	return { dir, checkout, outside, globalConfig };
});

const pick = (entries: ReadonlyArray<ScopedConfigEntry>, key: string) =>
	entries.filter((entry) => entry.key === key).map((entry) => `${entry.scope}=${entry.value}`);

describe("Git.configListWithScope (real git)", () => {
	it.effect("reports included and includeIf entries as global, and the checkout's own as local", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, globalConfig } = yield* setup();
			const read = <A, E>(effect: Effect.Effect<A, E>) =>
				Git.withRunOptions(effect, GitFixture.runOptionsWith({ globalConfig }));

			const entries = yield* read(git.configListWithScope(checkout));
			assert.instanceOf(entries[0], ScopedConfigEntry);
			assert.deepStrictEqual(pick(entries, "user.signingkey"), ["global=INCLUDED", "local=LOCAL"]);
			assert.deepStrictEqual(pick(entries, "gpg.format"), ["global=ssh"]);
			assert.deepStrictEqual(pick(entries, "gpg.ssh.program"), ["global=ssh-keygen"]);

			// Control: the scoped read misses both included keys, which is the gap this member closes.
			assert.isTrue(Option.isNone(yield* read(git.configGet(checkout, "user.signingkey", { scope: "global" }))));
			assert.isTrue(Option.isNone(yield* read(git.configGet(checkout, "gpg.format", { scope: "global" }))));
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("follows no includeIf gitdir outside a repository, and still the plain include", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { outside, globalConfig } = yield* setup();
			const entries = yield* Git.withRunOptions(
				git.configListWithScope(outside),
				GitFixture.runOptionsWith({ globalConfig }),
			);
			assert.deepStrictEqual(pick(entries, "user.signingkey"), ["global=INCLUDED"]);
			assert.deepStrictEqual(pick(entries, "gpg.format"), []);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("gives one entry per value in git's order, keeps a multi-line value and names -c config command", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const git = yield* Git;
			const { checkout, globalConfig } = yield* setup();
			yield* fs.writeFileString(
				globalConfig,
				`${yield* fs.readFileString(globalConfig)}[multi]\n\tvalue = one\n\tvalue = two\n\tlines = "first\\nsecond"\n`,
			);
			const entries = yield* Git.withRunOptions(git.configListWithScope(checkout), {
				...GitFixture.runOptionsWith({ globalConfig }),
				config: { "multi.value": "three" },
			});
			assert.deepStrictEqual(pick(entries, "multi.value"), ["global=one", "global=two", "command=three"]);
			assert.deepStrictEqual(pick(entries, "multi.lines"), ["global=first\nsecond"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("reads the same scopes under untrusted mode, its own pins showing as command", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout, globalConfig } = yield* setup();
			const entries = yield* Git.withRunOptions(git.configListWithScope(checkout), {
				...GitFixture.runOptionsWith({ globalConfig }),
				untrusted: true,
			}).pipe(withoutAllowList);
			assert.deepStrictEqual(pick(entries, "user.signingkey"), ["global=INCLUDED", "local=LOCAL"]);
			assert.deepStrictEqual(pick(entries, "gpg.format"), ["global=ssh"]);
			assert.include(pick(entries, "core.fsmonitor"), "command=false");
		}).pipe(Effect.provide(FixtureLayer)),
	);
});

describe("GitFixture globalConfig (real git)", () => {
	it.effect("points a fixture step and the Git members at the same user-scope file", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const git = yield* Git;
			const { checkout, globalConfig } = yield* setup();
			yield* GitFixture.git(checkout, ["config", "--global", "user.name", "From Fixture"], { globalConfig });
			assert.include(yield* fs.readFileString(globalConfig), "From Fixture");
			const entries = yield* Git.withRunOptions(
				git.configListWithScope(checkout),
				GitFixture.runOptionsWith({ globalConfig }),
			);
			assert.deepStrictEqual(pick(entries, "user.name"), ["global=From Fixture"]);
			// Control: without it, the fixture's /dev/null global scope holds nothing of the file.
			assert.deepStrictEqual(pick(yield* git.configListWithScope(checkout), "user.signingkey"), ["local=LOCAL"]);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it("refuses an empty globalConfig", () => {
		assert.throws(() => GitFixture.runOptionsWith({ globalConfig: "" }), RangeError);
	});
});
