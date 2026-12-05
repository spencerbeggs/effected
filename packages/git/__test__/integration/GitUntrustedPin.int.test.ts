// @module-tag int
// Untrusted mode with `repositoryConfig: "pin"`: the allow-list dropped for a repository that is the caller's to
// read, every pin kept. Real git, one scoped temp directory per test. An ordinary checkout's config reads under the
// mode; program keys are pinned and their marker-writing scripts never run; what no pin reaches is still refused.
// Include directives are followed rather than refused: GitUntrustedPinIncludes.int.test.ts.

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { Git, GitCommandError } from "../../src/Git.js";
import { GitFixture } from "../../src/testing.js";

const FixtureLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const pinned = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
	Git.withRunOptions(effect, { untrusted: { reuse: "scope", repositoryConfig: "pin" } });

const strict = <A, E, R>(effect: Effect.Effect<A, E, R>) => Git.withRunOptions(effect, { untrusted: true });

/** A shell script at `<dir>/<name>.sh` that appends `name` to `marker`, then runs `then`. */
const script = Effect.fn("script")(function* (dir: string, name: string, marker: string, then: string) {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const file = path.join(dir, `${name}.sh`);
	yield* fs.writeFileString(file, `#!/bin/sh\necho ${name} >> '${marker}'\n${then}\n`);
	yield* fs.chmod(file, 0o755);
	return file;
});

/**
 * A clone of a seeded remote. Its `remote.origin.url` is the remote's local path, which the allow-list refuses and
 * pins alone accept, and its local config carries the keys real checkouts hold that the allow-list does not list.
 */
const ordinary = Effect.fn("ordinary")(function* () {
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	const dir = yield* fs.makeTempDirectoryScoped({ prefix: "git-untrusted-pin-" });
	const remote = yield* GitFixture.makeRemote(dir, { "f.txt": "a\nb\nc\n" });
	const checkout = path.join(dir, "checkout");
	yield* GitFixture.git(dir, ["clone", "-q", remote.path, checkout]);
	const branch = (yield* GitFixture.git(checkout, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
	yield* fs.writeFileString(path.join(dir, "template.txt"), "subject\n");
	for (const [key, value] of [
		["commit.template", path.join(dir, "template.txt")],
		["fetch.recurseSubmodules", "false"],
		["savvy.installLifecycleScripts", "true"],
		[`branch.${branch}.github-pr-owner-number`, "acme#widget#12"],
	] as const) {
		yield* GitFixture.git(checkout, ["config", key, value]);
	}
	return { dir, checkout, marker: path.join(dir, "marker") };
});

const ran = (marker: string) =>
	Effect.flatMap(FileSystem.FileSystem, (fs) =>
		Effect.map(
			Effect.orElseSucceed(fs.readFileString(marker), () => ""),
			(text) => text.split("\n").filter((line) => line !== ""),
		),
	);

const assertRefused = (error: unknown, keys: ReadonlyArray<string>) => {
	assert.instanceOf(error, GitCommandError);
	if (!(error instanceof GitCommandError)) return;
	assert.strictEqual(error.kind, "refused");
	assert.strictEqual(error.reason, "repository-config");
	assert.deepStrictEqual(error.keys, keys);
};

describe('untrusted mode with repositoryConfig: "pin" (real git)', () => {
	it.effect("reads an ordinary checkout the allow-list refuses: status, diff, log and lsFiles all succeed", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { checkout } = yield* ordinary();
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nB\nc\n");

			const [status, diff, log, files] = yield* pinned(
				Effect.all([
					git.status(checkout),
					git.diffFile(checkout, "HEAD", "f.txt"),
					git.log(checkout, { limit: 1 }),
					git.lsFiles(checkout),
				]),
			);
			assert.deepStrictEqual(
				status.map((entry) => entry.path),
				["f.txt"],
			);
			assert.include(diff, "+B");
			assert.strictEqual(log.length, 1);
			assert.isAbove(files.length, 0);

			// Control: the allow-list refuses the same checkout, naming every key it does not list.
			const error = yield* Effect.flip(strict(git.lsFiles(checkout)));
			assert.instanceOf(error, GitCommandError);
			if (error instanceof GitCommandError) {
				assert.strictEqual(error.reason, "repository-config");
				for (const key of ["commit.template", "fetch.recursesubmodules", "remote.origin.url"]) {
					assert.include(error.keys ?? [], key);
				}
			}
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("pins core.fsmonitor, a diff driver's textconv, a clean filter and an alias: no program runs", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout, marker } = yield* ordinary();
			const monitor = yield* script(dir, "fsmonitor", marker, "exit 1");
			const textconv = yield* script(dir, "textconv", marker, 'cat "$1"');
			const clean = yield* script(dir, "clean", marker, "cat");
			const alias = yield* script(dir, "alias", marker, "exit 0");
			for (const [key, value] of [
				["core.fsmonitor", monitor],
				["diff.planted.textconv", textconv],
				["filter.planted.clean", clean],
				["alias.st", `!${alias}`],
			] as const) {
				yield* GitFixture.git(checkout, ["config", key, value]);
			}
			yield* fs.makeDirectory(path.join(checkout, ".git", "info"), { recursive: true });
			yield* fs.writeFileString(path.join(checkout, ".git", "info", "attributes"), "* diff=planted filter=planted\n");
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nB\nc\n");

			yield* pinned(
				Effect.all([
					git.status(checkout),
					git.diffFile(checkout, "HEAD", "f.txt"),
					git.log(checkout, { limit: 1 }),
					git.lsFiles(checkout),
					git.add(checkout, ["f.txt"]),
				]),
			);
			assert.deepStrictEqual(yield* ran(marker), []);

			// Controls: without the mode, the monitor runs on a status, the clean filter on an add of a changed file,
			// and the textconv on a porcelain diff.
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "a\nB\nC\n");
			yield* git.status(checkout);
			yield* git.add(checkout, ["f.txt"]);
			yield* fs.writeFileString(path.join(checkout, "f.txt"), "A\nB\nC\n");
			yield* GitFixture.git(checkout, ["diff"]);
			const controls = yield* ran(marker);
			for (const name of ["fsmonitor", "clean", "textconv"]) assert.include(controls, name);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("still refuses what no pin reaches, core.sshCommand, and follows an include directive instead", () =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const git = yield* Git;
			const { dir, checkout } = yield* ordinary();
			yield* fs.writeFileString(path.join(dir, "extra.cfg"), "[core]\n\tfoo = bar\n");
			yield* GitFixture.git(checkout, ["config", "includeIf.onbranch:release/*.path", path.join(dir, "extra.cfg")]);
			yield* GitFixture.git(checkout, ["config", "core.sshCommand", "ssh -o ProxyCommand=planted"]);

			const error = yield* Effect.flip(pinned(git.lsFiles(checkout)));
			// The include is followed (GitUntrustedPinIncludes.int.test.ts), so only the ssh command is named.
			assertRefused(error, ["core.sshcommand"]);
			if (error instanceof GitCommandError) assert.include(error.detail, "cannot neutralise");
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("a nested scope never relaxes the first layer; a nested pin under the allow-list keeps it", () =>
		Effect.gen(function* () {
			const git = yield* Git;
			const { checkout } = yield* ordinary();
			const nestedStrict = yield* Effect.flip(pinned(strict(git.lsFiles(checkout))));
			assert.instanceOf(nestedStrict, GitCommandError);
			if (nestedStrict instanceof GitCommandError) assert.include(nestedStrict.keys ?? [], "commit.template");
			const nestedPin = yield* Effect.flip(strict(pinned(git.lsFiles(checkout))));
			assert.instanceOf(nestedPin, GitCommandError);
			// A nested scope that leaves untrusted out keeps the pins.
			const kept = yield* pinned(Git.withRunOptions(git.lsFiles(checkout), { env: {} }));
			assert.isAbove(kept.length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);

	it.effect("Git.layerRunOptions installs pins alone program-wide", () =>
		Effect.gen(function* () {
			const { checkout } = yield* ordinary();
			const files = yield* Effect.flatMap(Git, (git) => git.lsFiles(checkout)).pipe(
				Effect.provide(Git.layerRunOptions({ untrusted: { repositoryConfig: "pin" } })),
			);
			assert.isAbove(files.length, 0);
		}).pipe(Effect.provide(FixtureLayer)),
	);
});
