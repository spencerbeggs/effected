import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Layer, Metric, PlatformError, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import { Run } from "../src/Run.js";
import type { ScriptResult } from "../src/ScriptedSpawner.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";

/**
 * The spawn instruments, behind every collected `Run` helper.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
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

const scripted = (script: () => ScriptResult) => ScriptedSpawner.make(script).layer;

const command = ChildProcess.make("tool", ["--flag", "secret"]);

/** A spawner whose process is ended by a signal: core fails `exitCode` and reports `Signaled` from `exitStatus`. */
const signalled = Layer.succeed(
	ChildProcessSpawner.ChildProcessSpawner,
	ChildProcessSpawner.make(() =>
		Effect.succeed(
			ChildProcessSpawner.makeHandle({
				pid: ChildProcessSpawner.ProcessId(1),
				exitCode: Effect.fail(
					PlatformError.systemError({ _tag: "Unknown", module: "ChildProcess", method: "exitCode" }),
				),
				exitStatus: Effect.succeed({ _tag: "Signaled" as const, signal: "SIGKILL" as const }),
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

describe("Run spawn metrics", () => {
	it.effect("counts a zero exit and times the run once", () =>
		isolated(
			Effect.gen(function* () {
				yield* Run.collect(command).pipe(Effect.provide(scripted(() => ({ stdout: "x\n", exit: 0 }))));
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [spawns("zero", 1)]);
				assert.strictEqual((yield* histogram("effected.commands.spawn.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a nonzero exit apart from a zero exit, without the code number", () =>
		isolated(
			Effect.gen(function* () {
				yield* Run.collect(command).pipe(Effect.provide(scripted(() => ({ exit: 128 }))));
				yield* Run.collect(command).pipe(Effect.provide(scripted(() => ({ exit: 1 }))));
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [spawns("nonzero", 2)]);
			}),
		),
	);

	it.effect("counts a process a signal ended as signal, and the run still fails with its own error", () =>
		isolated(
			Effect.gen(function* () {
				const exit = yield* Effect.exit(Run.collect(command).pipe(Effect.provide(signalled)));
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [spawns("signal", 1)]);
				assert.strictEqual((yield* histogram("effected.commands.spawn.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a wait interrupted before any exit status as cancelled, with its elapsed time", () =>
		isolated(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					Effect.exit(
						Run.collect(command).pipe(Effect.timeout("5 seconds"), Effect.provide(scripted(() => ({ hang: true })))),
					),
				);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("5 seconds");
				assert.strictEqual((yield* Fiber.join(fiber))._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [spawns("cancelled", 1)]);
				const state = yield* histogram("effected.commands.spawn.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 5);
			}),
		),
	);

	it.effect("counts nothing when the spawn itself fails", () =>
		isolated(
			Effect.gen(function* () {
				const failure = PlatformError.systemError({ _tag: "NotFound", module: "ChildProcess", method: "spawn" });
				yield* Effect.exit(Run.collect(command).pipe(Effect.provide(scripted(() => failure))));
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), []);
			}),
		),
	);
});
