// `ChildSpawn` is the consumer's hand-written spawn module, moved into the kit:
// the options an action gives a child, and throwaway runner files the child
// writes instead of the step's own. The drift case is the point of the second
// half: the stand-ins are derived from `ChildEnv.runnerFiles`, and every name in
// that list must be either replaced or deliberately left out, so adding a name
// there fails here until someone decides which.

import { assert, describe, it } from "@effect/vitest";
import * as Run from "@effected/commands/Run";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Exit, FileSystem, Logger, PlatformError, References, Scope } from "effect";
import { ChildProcess } from "effect/process";
import type { RunnerFileName } from "../src/index.js";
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

/** The runner files the consumer shares with a command: the job summary and the attestation subjects. */
const SHARED: ReadonlyArray<RunnerFileName> = ["GITHUB_STEP_SUMMARY", "GITHUB_ARTIFACTS", "GITHUB_ARTIFACTS_LIST"];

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

	it("hands the child the step's own value of each shared runner file, and withholds the rest", () => {
		const { env } = ChildSpawn.options({ base: BASE, platform: "linux", share: SHARED });
		for (const name of ChildEnv.runnerFiles) {
			assert.strictEqual(env[name], SHARED.includes(name as RunnerFileName) ? BASE[name] : undefined, name);
		}
		assert.isUndefined(env.INPUT_TOKEN);
	});

	it("shares a runner file the base does not hold as absent", () => {
		const { env } = ChildSpawn.options({ base: { HOME: "/h" }, platform: "linux", share: SHARED });
		assert.deepStrictEqual(env, { HOME: "/h" });
	});

	it("applies the shared names over set, so a stand-in made without the share list never replaces one", () => {
		const { env } = ChildSpawn.options({
			base: BASE,
			platform: "linux",
			share: ["GITHUB_STEP_SUMMARY"],
			// What `isolateRunnerFiles` answers when it was not given the same list.
			set: {
				GITHUB_STEP_SUMMARY: "/tmp/runner-files-x/GITHUB_STEP_SUMMARY",
				GITHUB_OUTPUT: "/tmp/runner-files-x/GITHUB_OUTPUT",
			},
		});
		assert.strictEqual(env.GITHUB_STEP_SUMMARY, BASE.GITHUB_STEP_SUMMARY, "a shared name is the step's own");
		assert.strictEqual(env.GITHUB_OUTPUT, "/tmp/runner-files-x/GITHUB_OUTPUT", "an unshared name keeps its set value");
	});

	it("a shared name the step does not hold is absent, whatever set says", () => {
		const base = Object.fromEntries(Object.entries(BASE).filter(([name]) => name !== "GITHUB_STEP_SUMMARY"));
		const { env } = ChildSpawn.options({
			base,
			platform: "linux",
			share: ["GITHUB_STEP_SUMMARY"],
			set: { GITHUB_STEP_SUMMARY: "/tmp/runner-files-x/GITHUB_STEP_SUMMARY" },
		});
		assert.isFalse(Object.hasOwn(env, "GITHUB_STEP_SUMMARY"));
	});

	it("on win32 a shared name wins over a set entry in any casing", () => {
		const { env } = ChildSpawn.options({
			base: BASE,
			platform: "win32",
			share: ["GITHUB_STEP_SUMMARY"],
			set: { github_step_summary: "/tmp/runner-files-x/GITHUB_STEP_SUMMARY" },
		});
		const spellings = Object.keys(env).filter((key) => key.toUpperCase() === "GITHUB_STEP_SUMMARY");
		assert.deepStrictEqual(
			spellings.map((key) => env[key]),
			[BASE.GITHUB_STEP_SUMMARY],
		);
	});

	it("shares through an explicit withhold too, and ignores a shared name that is not a runner file", () => {
		const share = [
			"GITHUB_STEP_SUMMARY",
			"INPUT_TOKEN",
			"ACTIONS_RUNTIME_TOKEN",
		] as unknown as ReadonlyArray<RunnerFileName>;
		const { env } = ChildSpawn.options({
			base: BASE,
			platform: "linux",
			withhold: ChildEnv.actionAndStepPrivate,
			share,
		});
		assert.strictEqual(env.GITHUB_STEP_SUMMARY, BASE.GITHUB_STEP_SUMMARY);
		assert.isUndefined(env.INPUT_TOKEN, "a private name is never shared");
		assert.isUndefined(env.ACTIONS_RUNTIME_TOKEN, "a private name is never shared");
	});

	it("passes prependBasePath through, so the operation's own PATH in set replaces the prepended one", () => {
		const prepended = ChildSpawn.options({ base: BASE, platform: "linux", prependBasePath: ["/tools/bin"] });
		assert.strictEqual(prepended.env.PATH, "/tools/bin:/usr/bin");
		const own = ChildSpawn.options({
			base: BASE,
			platform: "linux",
			prependBasePath: ["/tools/bin"],
			set: { PATH: "/own/bin" },
		});
		assert.strictEqual(own.env.PATH, "/own/bin");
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

	it.effect("makes no stand-in for a shared name, and leaves it out of the overlay", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const files = yield* ChildSpawn.isolateRunnerFiles("/tmp/child", { share: SHARED });
			assert.deepStrictEqual(
				Object.keys(files),
				ChildSpawn.replaceableRunnerFiles.filter((name) => !SHARED.includes(name as RunnerFileName)),
			);
			const holder = (files.GITHUB_OUTPUT ?? "").slice(0, (files.GITHUB_OUTPUT ?? "").lastIndexOf("/"));
			for (const name of SHARED) assert.isFalse(handle.volume.has(`${holder}/${name}`), `${name} has no stand-in`);
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("ignores a shared name that is not a runner file, making every stand-in as without it", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			// A cast, as a JavaScript caller or a widened string would reach it: the type admits runner files only.
			const share = ["INPUT_TOKEN", "PATH"] as unknown as ReadonlyArray<RunnerFileName>;
			const files = yield* ChildSpawn.isolateRunnerFiles("/tmp/child", { share });
			assert.deepStrictEqual(Object.keys(files), [...ChildSpawn.replaceableRunnerFiles]);
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("shared through both, the child receives the step's own files and stand-ins for the rest", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const files = yield* ChildSpawn.isolateRunnerFiles("/tmp/child", { share: SHARED });
			const { env } = ChildSpawn.options({ base: BASE, platform: "linux", share: SHARED, set: files });
			for (const name of SHARED) assert.strictEqual(env[name], BASE[name], `${name} is the step's own`);
			for (const name of ["GITHUB_OUTPUT", "GITHUB_ENV", "GITHUB_PATH", "GITHUB_STATE"]) {
				assert.strictEqual(env[name], files[name], `${name} is the stand-in`);
			}
			assert.isUndefined(env.INPUT_TOKEN);
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	describe("removal at scope close is best-effort", () => {
		const denied = PlatformError.systemError({
			_tag: "PermissionDenied",
			module: "FileSystem",
			method: "remove",
			pathOrDescriptor: "/tmp/child",
		});

		/**
		 * A volume whose `remove` fails as `fault` does under `/tmp/child`. `makeTempDirectoryScoped` is faulted to
		 * release as core's does, `orDie` over the same failing removal, since memfs's own release reaches the volume
		 * directly and would never see the `remove` fault.
		 */
		const failingRemoval = (fault: Effect.Effect<never, PlatformError.PlatformError>) =>
			MemoryFileSystem.makeSync(
				{},
				{
					faults: (base) => ({
						remove: (path) => (String(path).startsWith("/tmp/child/") ? fault : undefined),
						makeTempDirectoryScoped: (options) =>
							Effect.acquireRelease(base.makeTempDirectory(options), () => Effect.orDie(fault)),
					}),
				},
			);

		/** Runs `isolateRunnerFiles` in a scope of its own and closes it, answering the exit and the Debug lines logged. */
		const closeOver = (handle: ReturnType<typeof MemoryFileSystem.makeSync>) =>
			Effect.gen(function* () {
				const lines: Array<{ readonly level: string; readonly message: string }> = [];
				const collector = Logger.make(({ logLevel, message }) => {
					lines.push({ level: logLevel, message: String(Array.isArray(message) ? message.join(" ") : message) });
				});
				const exit = yield* Effect.exit(
					Effect.scoped(Effect.map(ChildSpawn.isolateRunnerFiles("/tmp/child"), (files) => files.GITHUB_OUTPUT)),
				).pipe(
					Effect.provide(Logger.layer([collector])),
					Effect.provideService(References.MinimumLogLevel, "All"),
					Effect.provide(handle.layer),
				);
				return { exit, lines };
			});

		for (const [label, fault] of [
			["fails", Effect.fail(denied)],
			["dies", Effect.die(denied)],
		] as const) {
			it.effect(`a removal that ${label} neither fails nor defects the caller, and is logged at Debug`, () =>
				Effect.gen(function* () {
					const handle = failingRemoval(fault);
					const { exit, lines } = yield* closeOver(handle);
					assert.isTrue(Exit.isSuccess(exit), `the caller succeeds: ${String(exit)}`);
					const output = Exit.isSuccess(exit) ? (exit.value ?? "") : "";
					// The control: the removal really failed, so the directory is still there.
					assert.isTrue(handle.volume.has(output), "the stand-in was not removed");
					const logged = lines.filter((line) => line.message.includes("could not be removed"));
					assert.lengthOf(logged, 1);
					assert.strictEqual(logged[0]?.level, "Debug");
					assert.notInclude(logged[0]?.message ?? "", "/tmp/child", "the line names no path");
				}),
			);
		}

		it.effect("a removal that succeeds logs nothing", () =>
			Effect.gen(function* () {
				const { exit, lines } = yield* closeOver(MemoryFileSystem.makeSync());
				assert.isTrue(Exit.isSuccess(exit));
				assert.deepStrictEqual(lines, []);
			}),
		);

		it.effect("the caller's own failure stays the failure when the removal fails too", () =>
			Effect.gen(function* () {
				const handle = failingRemoval(Effect.fail(denied));
				const exit = yield* Effect.exit(
					Effect.scoped(Effect.andThen(ChildSpawn.isolateRunnerFiles("/tmp/child"), Effect.fail("the child failed"))),
				).pipe(Effect.provide(handle.layer));
				assert.deepStrictEqual(exit, Exit.fail("the child failed"));
			}),
		);
	});

	it.effect("fails with the file system's error when the directory cannot be made", () => {
		const handle = MemoryFileSystem.makeSync({ "/tmp/child": "a file, not a directory" });
		return Effect.gen(function* () {
			const error = yield* Effect.flip(ChildSpawn.isolateRunnerFiles("/tmp/child"));
			assert.strictEqual(error._tag, "PlatformError");
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});
});

describe("ChildSpawn.isolated", () => {
	it.effect("makes the stand-ins and the options from one share list", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const { files, options } = yield* ChildSpawn.isolated("/tmp/child", {
				base: BASE,
				platform: "linux",
				share: SHARED,
			});
			assert.deepStrictEqual(
				Object.keys(files),
				ChildSpawn.replaceableRunnerFiles.filter((name) => !SHARED.includes(name as RunnerFileName)),
				"no stand-in for a shared name",
			);
			for (const [name, file] of Object.entries(files)) {
				assert.strictEqual(options.env[name], file, `${name} is the stand-in`);
				assert.strictEqual(handle.volume.text(file), "", `${name} exists, empty`);
			}
			for (const name of SHARED) assert.strictEqual(options.env[name], BASE[name], `${name} is the step's own`);
			assert.isUndefined(options.env.INPUT_TOKEN, "the action's private variables stay withheld");
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("lays the caller's set over the stand-ins, and shared names over both", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const { files, options } = yield* ChildSpawn.isolated("/tmp/child", {
				base: BASE,
				platform: "linux",
				share: ["GITHUB_STEP_SUMMARY"],
				set: { GITHUB_ENV: "/own/env", GITHUB_STEP_SUMMARY: "/own/summary", EXTRA: "1" },
			});
			assert.strictEqual(options.env.GITHUB_ENV, "/own/env", "the caller's set replaces a stand-in on purpose");
			assert.strictEqual(options.env.GITHUB_OUTPUT, files.GITHUB_OUTPUT);
			assert.strictEqual(options.env.GITHUB_STEP_SUMMARY, BASE.GITHUB_STEP_SUMMARY, "a shared name is the step's own");
			assert.strictEqual(options.env.EXTRA, "1");
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("ignores a shared name that is not a runner file, in the files and the options alike", () => {
		const handle = MemoryFileSystem.makeSync();
		const share = ["INPUT_TOKEN", "ACTIONS_RUNTIME_TOKEN"] as unknown as ReadonlyArray<RunnerFileName>;
		return Effect.gen(function* () {
			const { files, options } = yield* ChildSpawn.isolated("/tmp/child", { base: BASE, platform: "linux", share });
			assert.deepStrictEqual(Object.keys(files), [...ChildSpawn.replaceableRunnerFiles]);
			assert.isUndefined(options.env.INPUT_TOKEN, "a private name is never shared");
			assert.isUndefined(options.env.ACTIONS_RUNTIME_TOKEN, "a private name is never shared");
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("scratchCwd makes an empty working directory beside the stand-ins, removed with them", () => {
		const handle = MemoryFileSystem.makeSync({ "/tmp/child/keep.txt": "kept" });
		return Effect.gen(function* () {
			const scope = yield* Scope.make();
			const { files, options } = yield* ChildSpawn.isolated("/tmp/child", {
				base: BASE,
				platform: "linux",
				scratchCwd: true,
			}).pipe(Scope.provide(scope));
			const holder = (files.GITHUB_OUTPUT ?? "").slice(0, (files.GITHUB_OUTPUT ?? "").lastIndexOf("/"));
			assert.strictEqual(options.cwd, `${holder}/cwd`, "the scratch directory is the child's cwd");
			assert.deepStrictEqual(handle.volume.readDirectory(options.cwd ?? ""), [], "it is empty");
			assert.strictEqual(options.env.GITHUB_OUTPUT, files.GITHUB_OUTPUT, "the stand-ins are still laid over");
			// A file the child leaves behind goes with the directory.
			yield* Effect.flatMap(FileSystem.FileSystem, (fs) => fs.writeFileString(`${options.cwd}/out.txt`, "made"));
			yield* Scope.close(scope, Exit.void);
			assert.isFalse(handle.volume.has(options.cwd ?? ""), "closing the scope removes the scratch directory");
			assert.isFalse(handle.volume.has(holder));
			assert.strictEqual(handle.volume.text("/tmp/child/keep.txt"), "kept", "the directory given stays");
		}).pipe(Effect.provide(handle.layer));
	});

	it("refuses a cwd of the caller's own beside scratchCwd, at compile time", () => {
		const both = () =>
			// @ts-expect-error -- `scratchCwd: true` names the working directory itself.
			ChildSpawn.isolated("/tmp/child", { base: BASE, platform: "linux", scratchCwd: true, cwd: "/work/repo" });
		assert.isFunction(both);
	});

	it.effect("without scratchCwd, the caller's cwd passes through and no directory is made for one", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const given = yield* ChildSpawn.isolated("/tmp/child", { base: BASE, platform: "linux", cwd: "/work/repo" });
			assert.strictEqual(given.options.cwd, "/work/repo");
			const unset = yield* ChildSpawn.isolated("/tmp/child", { base: BASE, platform: "linux", scratchCwd: false });
			assert.isUndefined(unset.options.cwd);
			const holder = (unset.files.GITHUB_OUTPUT ?? "").slice(0, (unset.files.GITHUB_OUTPUT ?? "").lastIndexOf("/"));
			assert.isFalse(handle.volume.has(`${holder}/cwd`));
		}).pipe(Effect.scoped, Effect.provide(handle.layer));
	});

	it.effect("closing the scope removes the stand-ins' directory", () => {
		const handle = MemoryFileSystem.makeSync();
		return Effect.gen(function* () {
			const scope = yield* Scope.make();
			const { files } = yield* ChildSpawn.isolated("/tmp/child", { base: BASE, platform: "linux" }).pipe(
				Scope.provide(scope),
			);
			const holder = (files.GITHUB_OUTPUT ?? "").slice(0, (files.GITHUB_OUTPUT ?? "").lastIndexOf("/"));
			assert.isTrue(handle.volume.has(holder));
			yield* Scope.close(scope, Exit.void);
			assert.isFalse(handle.volume.has(holder));
		}).pipe(Effect.provide(handle.layer));
	});
});
