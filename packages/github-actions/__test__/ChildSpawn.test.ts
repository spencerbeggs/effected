// `ChildSpawn` is the consumer's hand-written spawn module, moved into the kit:
// the options an action gives a child, and throwaway runner files the child
// writes instead of the step's own. The drift case is the point of the second
// half: the stand-ins are derived from `ChildEnv.runnerFiles`, and every name in
// that list must be either replaced or deliberately left out, so adding a name
// there fails here until someone decides which.

import { assert, describe, it } from "@effect/vitest";
import { Run } from "@effected/commands";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Exit, Scope } from "effect";
import { ChildProcess } from "effect/process";
import { ChildEnv, ChildSpawn } from "../src/index.js";

/** What a runner hands an action: its private variables, the step's runner files and ordinary ones. */
const BASE: Readonly<Record<string, string>> = {
	HOME: "/home/runner",
	PATH: "/usr/bin",
	INPUT_TOKEN: "s3cr3t",
	STATE_PID: "42",
	ACTIONS_RUNTIME_TOKEN: "runtime",
	...Object.fromEntries(ChildEnv.runnerFiles.map((name) => [name, `/runner/_temp/_runner_file_commands/${name}`])),
};

/** The runner files `isolateRunnerFiles` leaves out on purpose, each with its reason. */
const NOT_REPLACED: Readonly<Record<string, string>> = {
	GITHUB_ARTIFACTS_LIST: "a read-only view: an empty stand-in would tell the child no subjects are declared",
};

describe("ChildSpawn.options", () => {
	it("answers an action's defaults: no stdin, inherited output, the default grace, the private set withheld", () => {
		const options = ChildSpawn.options({ base: BASE, platform: "linux" });
		assert.deepStrictEqual(options, {
			env: { HOME: "/home/runner", PATH: "/usr/bin" },
			extendEnv: false,
			stdin: "ignore",
			stdout: "inherit",
			stderr: "inherit",
			forceKillAfter: "5 seconds",
		});
		assert.strictEqual(options.forceKillAfter, ChildSpawn.defaultKillGrace);
		// `detached` is the spawner's default (its own process group on POSIX); the options never set it.
		assert.isFalse("detached" in options);
	});

	it("carries a cwd and a kill grace when given them", () => {
		const options = ChildSpawn.options({ base: {}, platform: "linux", cwd: "/work", killGrace: "30 seconds" });
		assert.strictEqual(options.cwd, "/work");
		assert.strictEqual(options.forceKillAfter, "30 seconds");
	});

	it("withholds what `withhold` names instead of the default, replacing it whole", () => {
		const options = ChildSpawn.options({ base: BASE, platform: "linux", withhold: ChildEnv.actionPrivate });
		// `actionPrivate` alone leaves every runner file in place.
		for (const name of ChildEnv.runnerFiles) assert.strictEqual(options.env[name], BASE[name], name);
		assert.isUndefined(options.env.INPUT_TOKEN);
		assert.isUndefined(options.env.ACTIONS_RUNTIME_TOKEN);
	});

	it("applies `set` and `prependPath` over the removal, as `ChildEnv.withhold` does", () => {
		const options = ChildSpawn.options({
			base: BASE,
			platform: "linux",
			set: { GITHUB_STEP_SUMMARY: BASE.GITHUB_STEP_SUMMARY, CI: "true" },
			prependPath: ["/tools/bin"],
		});
		const expected = ChildEnv.withhold(BASE, {
			...ChildEnv.actionAndStepPrivate,
			platform: "linux",
			set: { GITHUB_STEP_SUMMARY: BASE.GITHUB_STEP_SUMMARY, CI: "true" },
			prependPath: ["/tools/bin"],
		});
		assert.deepStrictEqual(options.env, expected.env);
		assert.strictEqual(options.env.GITHUB_STEP_SUMMARY, BASE.GITHUB_STEP_SUMMARY);
		assert.strictEqual(options.env.PATH, "/tools/bin:/usr/bin");
	});

	it("is a core command options value, and the command composes with `Run` without wrapping it", () => {
		const command = ChildProcess.make("make", ["build"], ChildSpawn.options({ base: BASE, platform: "linux" }));
		assert.isTrue(ChildProcess.isStandardCommand(command));
		if (!ChildProcess.isStandardCommand(command)) return;
		assert.strictEqual(command.options.stdin, "ignore");
		assert.strictEqual(command.options.forceKillAfter, ChildSpawn.defaultKillGrace);
		// Built, not run: the type is the claim, that `Run` takes the command and its own grace.
		const run: Effect.Effect<number, unknown, unknown> = Run.exitCode(command, {
			timeout: "1 minute",
			killGrace: ChildSpawn.defaultKillGrace,
		});
		assert.isTrue(Effect.isEffect(run));
	});
});

describe("ChildSpawn.isolateRunnerFiles", () => {
	it("replaces every runner file but the ones left out on purpose, so the helper and the list cannot drift", () => {
		const replaced = new Set(ChildSpawn.replaceableRunnerFiles);
		for (const name of ChildEnv.runnerFiles) {
			assert.isTrue(
				replaced.has(name) !== name in NOT_REPLACED,
				`${name} must be either replaced or deliberately left out, and not both`,
			);
		}
		assert.deepStrictEqual(
			[...ChildSpawn.replaceableRunnerFiles, ...Object.keys(NOT_REPLACED)].sort(),
			[...ChildEnv.runnerFiles].sort(),
		);
	});

	it.effect("creates an empty file per replaceable name in a fresh directory, and answers the overlay", () => {
		const handle = MemoryFileSystem.makeSync({ "/runner/_temp/keep.txt": "kept" });
		return Effect.gen(function* () {
			const scope = yield* Scope.make();
			const files = yield* ChildSpawn.isolateRunnerFiles("/runner/_temp/child").pipe(Scope.provide(scope));
			assert.deepStrictEqual(Object.keys(files), [...ChildSpawn.replaceableRunnerFiles]);
			const holders = new Set(Object.values(files).map((file) => file.slice(0, file.lastIndexOf("/"))));
			assert.strictEqual(holders.size, 1, "one directory holds every file");
			const [holder] = [...holders];
			assert.isTrue(holder?.startsWith("/runner/_temp/child/"), `${holder} is under the directory given`);
			for (const [name, file] of Object.entries(files)) {
				assert.strictEqual(file, `${holder}/${name}`, `${name} is named after its variable`);
				assert.strictEqual(handle.volume.text(file), "", `${name} is an empty file`);
			}

			yield* Scope.close(scope, Exit.void);
			assert.isFalse(handle.volume.has(holder ?? ""), "closing the scope removes the files' directory");
			assert.isTrue(handle.volume.has("/runner/_temp/child"), "the directory given stays");
			assert.strictEqual(handle.volume.text("/runner/_temp/keep.txt"), "kept");
		}).pipe(Effect.provide(handle.layer));
	});

	it.effect("gives two children two directories", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const first = yield* ChildSpawn.isolateRunnerFiles("/tmp/child");
			const second = yield* ChildSpawn.isolateRunnerFiles("/tmp/child");
			assert.notStrictEqual(first.GITHUB_OUTPUT, second.GITHUB_OUTPUT);
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("as `set`, points the child at the stand-ins and shares only what is laid over on purpose", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const files = yield* ChildSpawn.isolateRunnerFiles("/tmp/child");
			const { env } = ChildSpawn.options({
				base: BASE,
				platform: "linux",
				set: { ...files, GITHUB_STEP_SUMMARY: BASE.GITHUB_STEP_SUMMARY },
			});
			for (const name of ChildSpawn.replaceableRunnerFiles.filter((name) => name !== "GITHUB_STEP_SUMMARY")) {
				assert.strictEqual(env[name], files[name], `${name} is the stand-in`);
				assert.notStrictEqual(env[name], BASE[name], `${name} is not the step's own`);
			}
			assert.strictEqual(env.GITHUB_STEP_SUMMARY, BASE.GITHUB_STEP_SUMMARY, "shared on purpose");
			for (const name of Object.keys(NOT_REPLACED)) assert.isUndefined(env[name], `${name} stays withheld`);
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("fails with the file system's error when the directory cannot be made", () => {
		const handle = MemoryFileSystem.makeSync({ "/tmp/child": "a file, not a directory" });
		return Effect.gen(function* () {
			const error = yield* Effect.flip(ChildSpawn.isolateRunnerFiles("/tmp/child"));
			assert.strictEqual(error._tag, "PlatformError");
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});
});
