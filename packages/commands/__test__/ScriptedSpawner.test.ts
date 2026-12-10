// The public scripted-spawner fixture is itself load-bearing test machinery —
// every unit suite in this package (and downstream consumers stubbing the
// spawner seam) leans on it — so its contract is tested directly: script
// routing, spawn recording (options, extendEnv), the PlatformError failure
// path, hang, kill and trap, unref observation, and the loud pipeline refusal.

import { assert, describe, it } from "@effect/vitest";
import type { PlatformError } from "effect";
import { Cause, Effect, Exit, Fiber, Redacted, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { CommandFailedError, Run } from "../src/Run.js";
import type { ScriptResult } from "../src/ScriptedSpawner.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";

const cmd = (executable = "tool", args: ReadonlyArray<string> = []) => ChildProcess.make(executable, args);

describe("ScriptedSpawner.make", () => {
	it.effect("routes by executable and argv", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make((command, args) =>
				command === "git" && args[0] === "rev-parse" ? { stdout: "abc123\n" } : { stdout: "other\n" },
			);
			const sha = yield* Run.text(cmd("git", ["rev-parse", "HEAD"])).pipe(Effect.provide(spawner.layer));
			const other = yield* Run.text(cmd("npm", ["--version"])).pipe(Effect.provide(spawner.layer));
			assert.strictEqual(sha, "abc123");
			assert.strictEqual(other, "other");
		}),
	);

	it.effect("keeps a Redacted argument and env value redacted in the record and the script's argv", () =>
		Effect.gen(function* () {
			const seen: Array<ReadonlyArray<string>> = [];
			const spawner = ScriptedSpawner.make((_command, args) => {
				seen.push(args);
				return {};
			});
			const token = Redacted.make("hunter2");
			yield* Run.collect(ChildProcess.make("tool", ["--token", token], { env: { SECRET: token } })).pipe(
				Effect.provide(spawner.layer),
			);
			const record = spawner.spawns[0];
			assert.strictEqual(record?.args[1], token);
			assert.strictEqual(record?.env?.SECRET, token);
			assert.deepStrictEqual(seen[0], ["--token", "<redacted>"]);
			assert.isFalse(JSON.stringify(record?.args).includes("hunter2"));
		}),
	);

	it.effect("an empty ScriptResult scripts a silent success", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({}));
			const output = yield* Run.collect(cmd()).pipe(Effect.provide(spawner.layer));
			assert.strictEqual(output.stdout, "");
			assert.strictEqual(output.stderr, "");
			assert.strictEqual(output.exitCode, 0);
		}),
	);

	it.effect("records command, args, cwd, env and extendEnv, plus the full options", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({ stdout: "ok" }));
			const command = cmd("pnpm", ["store", "path"]).pipe(ChildProcess.setCwd("/repo"), Run.extendEnv({ CI: "1" }));
			yield* Run.collect(command).pipe(Effect.provide(spawner.layer));
			const record = spawner.spawns[0];
			assert.strictEqual(record?.command, "pnpm");
			assert.deepStrictEqual(record?.args, ["store", "path"]);
			assert.strictEqual(record?.cwd, "/repo");
			assert.deepStrictEqual(record?.env, { CI: "1" });
			assert.strictEqual(record?.extendEnv, true);
			// The conveniences are lifted from the full options, which stay readable.
			assert.strictEqual(record?.options.cwd, "/repo");
			assert.deepStrictEqual(record?.options.env, { CI: "1" });
		}),
	);

	it.effect("records spawns in call order, only when the effect actually runs", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({}));
			const program = Run.collect(cmd("first")).pipe(Effect.provide(spawner.layer));
			// Constructed but not yet run: nothing may be recorded.
			assert.lengthOf(spawner.spawns, 0);
			yield* program;
			yield* Run.collect(cmd("second")).pipe(Effect.provide(spawner.layer));
			assert.deepStrictEqual(
				spawner.spawns.map((record) => record.command),
				["first", "second"],
			);
		}),
	);

	it.effect("a scripted notFound fails the spawn as kind 'spawn' with notFound set — and is still recorded", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make((command) => ScriptedSpawner.notFound(command));
			const error = yield* Effect.flip(Run.collect(cmd("missing")).pipe(Effect.provide(spawner.layer)));
			assert.instanceOf(error, CommandFailedError);
			if (error instanceof CommandFailedError) {
				assert.strictEqual(error.kind, "spawn");
				assert.isTrue(error.notFound, "a NotFound system error must classify as absent");
			}
			assert.lengthOf(spawner.spawns, 1, "a failed spawn is a probe and must be recorded");
		}),
	);

	it.effect("a scripted permissionDenied is kind 'spawn' but NOT notFound", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make((command) => ScriptedSpawner.permissionDenied(command));
			const error = yield* Effect.flip(Run.collect(cmd("blocked")).pipe(Effect.provide(spawner.layer)));
			assert.instanceOf(error, CommandFailedError);
			if (error instanceof CommandFailedError) {
				assert.strictEqual(error.kind, "spawn");
				assert.isFalse(error.notFound);
			}
		}),
	);

	it.effect("hang never resolves exitCode, so an opted-in timeout fires", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({ hang: true }));
			const fiber = yield* Effect.forkChild(
				Effect.flip(Run.collect(cmd(), { timeout: "30 seconds" }).pipe(Effect.provide(spawner.layer))),
			);
			yield* TestClock.adjust("31 seconds");
			const error = yield* Fiber.join(fiber);
			assert.instanceOf(error, CommandFailedError);
			if (error instanceof CommandFailedError) {
				assert.strictEqual(error.kind, "timeout");
			}
		}),
	);

	it.effect("signal ends the handle as a backend reports one: Signaled status, failed exitCode, output served", () => {
		const spawner = ScriptedSpawner.make(() => ({ stdout: "partial\n", signal: "SIGTERM", exit: 7 }));
		return Effect.scoped(
			Effect.gen(function* () {
				const service = yield* ChildProcessSpawner.ChildProcessSpawner;
				const handle = yield* service.spawn(cmd());
				assert.deepStrictEqual(yield* handle.exitStatus, { _tag: "Signaled", signal: "SIGTERM" });
				const error = yield* Effect.flip(handle.exitCode);
				assert.strictEqual(error._tag, "PlatformError");
				assert.strictEqual(error.reason._tag, "Unknown");
				assert.include(error.message, "SIGTERM");
				assert.strictEqual(yield* Stream.mkString(Stream.decodeText(handle.stdout)), "partial\n");
				assert.lengthOf(spawner.spawns, 1);
			}).pipe(Effect.provide(spawner.layer)),
		);
	});

	it.effect("without signal, exitStatus is the scripted code as Exited", () =>
		Effect.scoped(
			Effect.gen(function* () {
				const service = yield* ChildProcessSpawner.ChildProcessSpawner;
				const handle = yield* service.spawn(cmd());
				assert.deepStrictEqual<unknown>(yield* handle.exitStatus, { _tag: "Exited", code: 7 });
				assert.strictEqual(Number(yield* handle.exitCode), 7);
			}).pipe(Effect.provide(ScriptedSpawner.make(() => ({ exit: 7 })).layer)),
		),
	);

	it.effect("a signalled run fails Run.collect as a spawn-kind failure", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({ signal: "SIGKILL" }));
			const error = yield* Effect.flip(Run.collect(cmd()).pipe(Effect.provide(spawner.layer)));
			assert.instanceOf(error, CommandFailedError);
		}),
	);

	it.effect("unrefed flips only when the handle's unref actually RUNS", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({}));
			yield* Run.collect(cmd("plain")).pipe(Effect.provide(spawner.layer));
			yield* Run.detach(cmd("daemon")).pipe(Effect.provide(spawner.layer));
			assert.isFalse(spawner.spawns[0]?.unrefed, "a plain run must not report unref");
			assert.isTrue(spawner.spawns[1]?.unrefed, "detach runs unref before its scope closes");
		}),
	);

	it.effect("a piped command dies loudly with the documented message", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({}));
			const piped = ChildProcess.pipeTo(cmd("producer"), cmd("consumer"));
			const exit = yield* Effect.exit(Run.collect(piped).pipe(Effect.provide(spawner.layer)));
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) {
				assert.isFalse(exit.cause.reasons.some(Cause.isFailReason), "must be a die, never a typed failure");
				assert.isTrue(Cause.hasDies(exit.cause));
				const defect = exit.cause.reasons.filter(Cause.isDieReason).map((reason) => reason.defect)[0];
				assert.instanceOf(defect, Error);
				assert.include((defect as Error).message, "piped command");
			}
			assert.lengthOf(spawner.spawns, 0, "a refused pipeline must not be recorded as a spawn");
		}),
	);
});

describe("ScriptedSpawner kill", () => {
	/** Spawns `result`'s process and hands the handle and its record to `use`, inside one scope. */
	const withHandle = <A>(
		result: ScriptResult,
		use: (
			handle: ChildProcessSpawner.ChildProcessHandle,
			spawner: ScriptedSpawner,
		) => Effect.Effect<A, PlatformError.PlatformError>,
	) => {
		const spawner = ScriptedSpawner.make(() => result);
		return Effect.scoped(
			Effect.gen(function* () {
				const service = yield* ChildProcessSpawner.ChildProcessSpawner;
				const handle = yield* service.spawn(cmd());
				return yield* use(handle, spawner);
			}),
		).pipe(Effect.provide(spawner.layer), Effect.orDie);
	};

	it.effect("records each signal and ends a hanging process with the first one it does not trap", () =>
		withHandle({ hang: true, trap: ["SIGTERM"] }, (handle, spawner) =>
			Effect.gen(function* () {
				assert.isTrue(yield* handle.isRunning);
				yield* handle.kill();
				assert.isTrue(yield* handle.isRunning, "a trapped SIGTERM leaves it running");
				yield* handle.kill({ killSignal: "SIGINT" });
				assert.isFalse(yield* handle.isRunning);
				assert.deepStrictEqual(yield* handle.exitStatus, { _tag: "Signaled", signal: "SIGINT" });
				assert.deepStrictEqual(spawner.spawns[0]?.kills, ["SIGTERM", "SIGINT"]);
			}),
		),
	);

	it.effect("SIGKILL cannot be trapped", () =>
		withHandle({ hang: true, trap: ["SIGTERM", "SIGKILL"] }, (handle) =>
			Effect.gen(function* () {
				yield* handle.kill({ killSignal: "SIGKILL" });
				assert.deepStrictEqual(yield* handle.exitStatus, { _tag: "Signaled", signal: "SIGKILL" });
			}),
		),
	);

	it.effect("a kill after a scripted exit is recorded and changes nothing", () =>
		withHandle({ exit: 2 }, (handle, spawner) =>
			Effect.gen(function* () {
				yield* handle.kill();
				assert.deepStrictEqual(yield* handle.exitStatus, { _tag: "Exited", code: ChildProcessSpawner.ExitCode(2) });
				assert.deepStrictEqual(spawner.spawns[0]?.kills, ["SIGTERM"]);
			}),
		),
	);
});
