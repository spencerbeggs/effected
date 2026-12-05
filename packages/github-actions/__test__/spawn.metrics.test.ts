import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer, Metric, PlatformError, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { ActionLogger } from "../src/index.js";
import { spawnOnce } from "../src/internal/spawn.js";

/**
 * The spawn instruments, at the two spawn sites this package owns: `spawnOnce` (behind the cache, tool installer and
 * artifact) and `ActionLogger.command`.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates. The spawners are fakes; nothing here starts a process.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const histogram = (id: string) =>
	Effect.map(Metric.snapshot, (all) => {
		const entry = all.find((candidate) => candidate.id === id);
		if (entry === undefined || entry.type !== "Histogram") return assert.fail(`no histogram ${id}`);
		return entry.state;
	});

const spawns = (exitClass: string, count: number) => ({
	attributes: { unit: "{process}", exit_class: exitClass },
	state: { count, incremental: true },
});

const command = ChildProcess.make("tool", ["--flag", "secret"]);

type Ending = "zero" | "nonzero" | "signal" | "hang";

/** A fake spawner whose one process ends as scripted. */
const spawner = (ending: Ending) =>
	Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make(() =>
			Effect.succeed(
				ChildProcessSpawner.makeHandle({
					pid: ChildProcessSpawner.ProcessId(1),
					exitCode:
						ending === "hang"
							? Effect.never
							: ending === "signal"
								? Effect.fail(
										PlatformError.systemError({ _tag: "Unknown", module: "ChildProcess", method: "exitCode" }),
									)
								: Effect.succeed(ChildProcessSpawner.ExitCode(ending === "zero" ? 0 : 3)),
					exitStatus:
						ending === "hang"
							? Effect.never
							: ending === "signal"
								? Effect.succeed({ _tag: "Signaled" as const, signal: "SIGKILL" as const })
								: Effect.succeed({
										_tag: "Exited" as const,
										code: ChildProcessSpawner.ExitCode(ending === "zero" ? 0 : 3),
									}),
					isRunning: Effect.succeed(false),
					kill: () => Effect.void,
					stdin: Sink.drain,
					stdout: Stream.empty,
					stderr: Stream.empty,
					all: Stream.empty,
					getInputFd: () => Sink.drain,
					getOutputFd: () => Stream.empty,
					unref: Effect.succeed(Effect.void),
				}),
			),
		),
	);

const once = (ending: Ending) =>
	Effect.gen(function* () {
		const service = yield* ChildProcessSpawner.ChildProcessSpawner;
		return yield* spawnOnce(service, command);
	}).pipe(Effect.provide(spawner(ending)));

const logged = (ending: Ending) => ActionLogger.command(command).pipe(Effect.provide(spawner(ending)));

describe("spawnOnce spawn metrics", () => {
	it.effect("counts a zero exit and times the run once", () =>
		isolated(
			Effect.gen(function* () {
				yield* once("zero");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("zero", 1)]);
				assert.strictEqual((yield* histogram("effected.github_actions.spawn.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a nonzero exit without the code number", () =>
		isolated(
			Effect.gen(function* () {
				yield* once("nonzero");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("nonzero", 1)]);
			}),
		),
	);

	it.effect("counts a process a signal ended as signal, and the run still fails", () =>
		isolated(
			Effect.gen(function* () {
				assert.strictEqual((yield* Effect.exit(once("signal")))._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("signal", 1)]);
			}),
		),
	);

	it.effect("counts a wait interrupted before any exit status as cancelled, with its elapsed time", () =>
		isolated(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(Effect.exit(once("hang").pipe(Effect.timeout("5 seconds"))));
				yield* Effect.yieldNow;
				yield* TestClock.adjust("5 seconds");
				assert.strictEqual((yield* Fiber.join(fiber))._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("cancelled", 1)]);
				const state = yield* histogram("effected.github_actions.spawn.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 5);
			}),
		),
	);
});

describe("ActionLogger.command spawn metrics", () => {
	it.effect("counts a zero exit and a nonzero exit in their own series", () =>
		isolated(
			Effect.gen(function* () {
				yield* logged("zero");
				yield* logged("nonzero");
				yield* logged("nonzero");
				const all = yield* series("effected.github_actions.spawn.count");
				assert.strictEqual(all.length, 2);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.exit_class === "zero"),
					spawns("zero", 1),
				);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.exit_class === "nonzero"),
					spawns("nonzero", 2),
				);
			}),
		),
	);

	it.effect("counts a signalled process as signal", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.exit(logged("signal"));
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("signal", 1)]);
			}),
		),
	);

	it.effect("counts an interrupted wait as cancelled", () =>
		isolated(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(Effect.exit(logged("hang").pipe(Effect.timeout("5 seconds"))));
				yield* Effect.yieldNow;
				yield* TestClock.adjust("5 seconds");
				yield* Fiber.join(fiber);
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("cancelled", 1)]);
			}),
		),
	);
});
