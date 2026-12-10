import { assert, describe, it } from "@effect/vitest";
import { ConfigProvider, Duration, Effect, Fiber, Layer, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { Git, GitCommandError } from "../src/Git.js";
import { GitFixture } from "../src/testing.js";
import { GitOverMemory } from "./fixtures.js";

const cwd = "/repo";

type Env = ChildProcess.StandardCommand["options"]["env"];

type Grace = ChildProcess.StandardCommand["options"]["forceKillAfter"];

/** A recording spawner: every spawn's argv, env and forced-kill grace, `hang` never exits. */
const recording = (hang = false) => {
	const seen: Array<{ readonly args: ReadonlyArray<string>; readonly env: Env; readonly forceKillAfter: Grace }> = [];
	const layer = Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make((command) => {
			if (!ChildProcess.isStandardCommand(command)) return Effect.die("piped commands not scripted");
			const args = command.args.map(String);
			seen.push({ args, env: command.options.env, forceKillAfter: command.options.forceKillAfter });
			const probe = args[0] === "config" && args[1] === "--get";
			return Effect.succeed(
				ChildProcessSpawner.makeHandle({
					pid: ChildProcessSpawner.ProcessId(1),
					exitCode: hang ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(probe ? 1 : 0)),
					exitStatus: Effect.map(
						hang ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(probe ? 1 : 0)),
						(code) => ({ _tag: "Exited" as const, code }),
					),
					isRunning: Effect.succeed(false),
					kill: () => Effect.void,
					stdin: Sink.drain,
					stdout: Stream.make(new TextEncoder().encode(probe ? "" : "abc123\n")),
					stderr: Stream.empty,
					all: Stream.empty,
					getInputFd: () => Sink.drain,
					getOutputFd: () => Stream.empty,
					unref: Effect.succeed(Effect.void),
				}),
			);
		}),
	);
	return { seen, layer };
};

const provide = <A, E>(
	program: Effect.Effect<A, E, Git>,
	layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
	ambient: Record<string, string> = {},
) =>
	program.pipe(
		Effect.provide(GitOverMemory),
		Effect.provide(layer),
		Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnvRecord(ambient))),
	);

const lastEnv = (seen: ReadonlyArray<{ readonly env: Env }>): Env => seen[seen.length - 1]?.env;

describe("Git.withRunOptions", () => {
	it.effect("adds env keys to the spawn", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(git.revParse(cwd, "HEAD"), { env: { GIT_LFS_SKIP_SMUDGE: "1" } }),
				),
				layer,
			);
			assert.strictEqual(lastEnv(seen)?.GIT_LFS_SKIP_SMUDGE, "1");
		}),
	);

	it.effect("cannot undo a pin", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(git.revParse(cwd, "HEAD"), {
						env: {
							LC_ALL: "de_DE.UTF-8",
							GIT_TERMINAL_PROMPT: "1",
							GIT_ASKPASS: "x",
							SSH_ASKPASS_REQUIRE: "force",
						},
					}),
				),
				layer,
			);
			const env = lastEnv(seen);
			assert.strictEqual(env?.LC_ALL, "C");
			assert.strictEqual(env?.GIT_TERMINAL_PROMPT, "0");
			assert.strictEqual(env?.GIT_ASKPASS, "");
			assert.strictEqual(env?.SSH_ASKPASS_REQUIRE, "never");
		}),
	);

	it.effect("turns config into GIT_CONFIG_COUNT entries", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(git.revParse(cwd, "HEAD"), {
						config: { "advice.detachedHead": "false", "gc.auto": "0" },
					}),
				),
				layer,
			);
			const env = lastEnv(seen);
			assert.strictEqual(env?.GIT_CONFIG_COUNT, "2");
			assert.strictEqual(env?.GIT_CONFIG_KEY_0, "advice.detachedHead");
			assert.strictEqual(env?.GIT_CONFIG_VALUE_0, "false");
			assert.strictEqual(env?.GIT_CONFIG_KEY_1, "gc.auto");
			assert.strictEqual(env?.GIT_CONFIG_VALUE_1, "0");
		}),
	);

	it.effect("pins a caller GIT_SSH_COMMAND to batch mode on a network member, outranking the ambient one", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(git.lsRemote(cwd, "origin"), { env: { GIT_SSH_COMMAND: 'ssh -i "/tmp/k"' } }),
				),
				layer,
				{ GIT_SSH_COMMAND: "ssh -i /ambient" },
			);
			assert.strictEqual(lastEnv(seen)?.GIT_SSH_COMMAND, 'ssh -i "/tmp/k" -o BatchMode=yes');
		}),
	);

	it.effect("pins a caller GIT_SSH_COMMAND whose program is a quoted absolute path, as a checkout writes it", () =>
		Effect.gen(function* () {
			for (const program of ['"/usr/bin/ssh"', '"C:\\Program Files\\Git\\usr\\bin\\ssh.exe"']) {
				const { seen, layer } = recording();
				const command = `${program} -i "/tmp/k" -o "UserKnownHostsFile=/tmp/k_known_hosts"`;
				yield* provide(
					Effect.flatMap(Git, (git) =>
						Git.withRunOptions(git.lsRemote(cwd, "origin"), { env: { GIT_SSH_COMMAND: command } }),
					),
					layer,
				);
				assert.strictEqual(lastEnv(seen)?.GIT_SSH_COMMAND, `${command} -o BatchMode=yes`);
			}
		}),
	);

	it.effect("timeout replaces the 30s ceiling", () =>
		Effect.gen(function* () {
			const { layer } = recording(true);
			const fiber = yield* Effect.forkChild(
				Effect.flip(
					provide(
						Effect.flatMap(Git, (git) => Git.withRunOptions(git.revParse(cwd, "HEAD"), { timeout: "50 millis" })),
						layer,
					),
				),
			);
			yield* TestClock.adjust("1 second");
			const failure = yield* Fiber.join(fiber);
			assert.instanceOf(failure, GitCommandError);
			if (failure instanceof GitCommandError) {
				assert.strictEqual(failure.detail, `timed out after ${Duration.format(Duration.millis(50))}`);
				assert.strictEqual(failure.detail, "timed out after 50ms");
			}
		}),
	);

	it.effect("keeps the 30s detail with no option", () =>
		Effect.gen(function* () {
			const { layer } = recording(true);
			const fiber = yield* Effect.forkChild(
				Effect.flip(
					provide(
						Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")),
						layer,
					),
				),
			);
			yield* TestClock.adjust("31 seconds");
			const failure = yield* Fiber.join(fiber);
			assert.instanceOf(failure, GitCommandError);
			if (failure instanceof GitCommandError) assert.strictEqual(failure.detail, "timed out after 30s");
		}),
	);

	it.effect("nested withRunOptions merges, inner wins", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(
						Git.withRunOptions(git.revParse(cwd, "HEAD"), {
							env: { B: "inner", C: "inner" },
							config: { "a.b": "inner" },
						}),
						{ env: { A: "outer", B: "outer" }, config: { "x.y": "outer" } },
					),
				),
				layer,
			);
			const env = lastEnv(seen);
			assert.strictEqual(env?.A, "outer");
			assert.strictEqual(env?.B, "inner");
			assert.strictEqual(env?.C, "inner");
			assert.strictEqual(env?.GIT_CONFIG_COUNT, "2");
			assert.strictEqual(env?.GIT_CONFIG_KEY_0, "x.y");
			assert.strictEqual(env?.GIT_CONFIG_KEY_1, "a.b");
		}),
	);
});

describe("Git.layerRunOptions", () => {
	const Suite = Git.layerRunOptions({
		env: { GIT_LFS_SKIP_SMUDGE: "1", GIT_ALLOW_PROTOCOL: "file" },
		config: { "gc.auto": "0" },
	});

	it.effect("installs its options on every spawn of the program it is provided to", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) => Effect.andThen(git.revParse(cwd, "HEAD"), git.revParse(cwd, "HEAD"))).pipe(
					Effect.provide(Suite),
				),
				layer,
			);
			assert.strictEqual(seen.length, 2);
			for (const { env } of seen) {
				assert.strictEqual(env?.GIT_LFS_SKIP_SMUDGE, "1");
				assert.strictEqual(env?.GIT_ALLOW_PROTOCOL, "file");
				assert.strictEqual(env?.GIT_CONFIG_COUNT, "1");
				assert.strictEqual(env?.GIT_CONFIG_KEY_0, "gc.auto");
				assert.strictEqual(env?.GIT_CONFIG_VALUE_0, "0");
			}
		}),
	);

	it.effect("is overridden key by key by an inner withRunOptions", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(git.revParse(cwd, "HEAD"), {
						env: { GIT_ALLOW_PROTOCOL: "file:https" },
						config: { "advice.detachedHead": "false" },
					}),
				).pipe(Effect.provide(Suite)),
				layer,
			);
			const env = lastEnv(seen);
			assert.strictEqual(env?.GIT_ALLOW_PROTOCOL, "file:https");
			assert.strictEqual(env?.GIT_LFS_SKIP_SMUDGE, "1");
			assert.strictEqual(env?.GIT_CONFIG_COUNT, "2");
			assert.strictEqual(env?.GIT_CONFIG_KEY_0, "gc.auto");
			assert.strictEqual(env?.GIT_CONFIG_KEY_1, "advice.detachedHead");
		}),
	);

	it.effect("cannot undo a pin", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")).pipe(
					Effect.provide(Git.layerRunOptions({ env: { LC_ALL: "de_DE.UTF-8", GIT_TERMINAL_PROMPT: "1" } })),
				),
				layer,
			);
			const env = lastEnv(seen);
			assert.strictEqual(env?.LC_ALL, "C");
			assert.strictEqual(env?.GIT_TERMINAL_PROMPT, "0");
		}),
	);

	it.effect("replaces the per-run timeout", () =>
		Effect.gen(function* () {
			const { layer } = recording(true);
			const fiber = yield* Effect.forkChild(
				Effect.flip(
					provide(
						Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")).pipe(
							Effect.provide(Git.layerRunOptions({ timeout: "50 millis" })),
						),
						layer,
					),
				),
			);
			yield* TestClock.adjust("1 second");
			const failure = yield* Fiber.join(fiber);
			assert.instanceOf(failure, GitCommandError);
			if (failure instanceof GitCommandError) assert.strictEqual(failure.detail, "timed out after 50ms");
		}),
	);

	it.effect("leaves the defaults in force when absent", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) => git.revParse(cwd, "HEAD")),
				layer,
			);
			const env = lastEnv(seen);
			assert.isUndefined(env?.GIT_LFS_SKIP_SMUDGE);
			assert.isUndefined(env?.GIT_ALLOW_PROTOCOL);
			assert.isUndefined(env?.GIT_CONFIG_COUNT);
			assert.strictEqual(env?.LC_ALL, "C");
		}),
	);
});

describe("forceKillAfter", () => {
	/** The grace each recorded spawn carries, as milliseconds. */
	const graces = (seen: ReadonlyArray<{ readonly forceKillAfter: Grace }>) =>
		seen.map(({ forceKillAfter }) =>
			forceKillAfter === undefined ? undefined : Duration.toMillis(Duration.fromInputUnsafe(forceKillAfter)),
		);

	it.effect("every spawn carries a five-second grace before SIGKILL by default", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) => Effect.andThen(git.revParse(cwd, "HEAD"), git.refExists(cwd, "main"))),
				layer,
			);
			assert.strictEqual(seen.length, 2);
			assert.deepStrictEqual(graces(seen), [5000, 5000]);
		}),
	);

	it.effect("GitFixture.git's own spawns carry it too", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* GitFixture.git(cwd, ["rev-parse", "HEAD"]).pipe(Effect.provide(layer));
			assert.deepStrictEqual(graces(seen), [5000]);
		}),
	);

	it.effect("a network member's ssh probes carry it too", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* Effect.exit(
				provide(
					Effect.flatMap(Git, (git) => git.lsRemote(cwd, "origin")),
					layer,
				),
			);
			assert.isAbove(seen.length, 1);
			assert.isTrue(graces(seen).every((grace) => grace === 5000));
		}),
	);

	it.effect("withRunOptions replaces it, and a nested scope's value wins", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) =>
					Git.withRunOptions(
						Effect.andThen(
							git.revParse(cwd, "HEAD"),
							Git.withRunOptions(git.revParse(cwd, "HEAD"), { forceKillAfter: "250 millis" }),
						),
						{ forceKillAfter: "1 second" },
					),
				),
				layer,
			);
			assert.deepStrictEqual(graces(seen), [1000, 250]);
		}),
	);

	it.effect("layerRunOptions installs it, and a scope that sets other options keeps it", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording();
			yield* provide(
				Effect.flatMap(Git, (git) => Git.withRunOptions(git.revParse(cwd, "HEAD"), { env: { A: "1" } })).pipe(
					Effect.provide(Git.layerRunOptions({ forceKillAfter: "2 seconds" })),
				),
				layer,
			);
			assert.deepStrictEqual(graces(seen), [2000]);
			assert.strictEqual(lastEnv(seen)?.A, "1");
		}),
	);

	it.effect("a run that times out was spawned with the grace, so the stop it gets ends in SIGKILL", () =>
		Effect.gen(function* () {
			const { seen, layer } = recording(true);
			const fiber = yield* Effect.forkChild(
				Effect.flip(
					provide(
						Effect.flatMap(Git, (git) => Git.withRunOptions(git.revParse(cwd, "HEAD"), { timeout: "50 millis" })),
						layer,
					),
				),
			);
			yield* TestClock.adjust("1 second");
			const failure = yield* Fiber.join(fiber);
			assert.instanceOf(failure, GitCommandError);
			assert.deepStrictEqual(graces(seen), [5000]);
		}),
	);
});
