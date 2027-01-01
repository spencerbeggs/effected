import { assert, describe, it } from "@effect/vitest";
import { ScriptedSpawner } from "@effected/commands/testing";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Fiber } from "effect";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import { available, runCollected } from "../src/internal/run.js";
import { scripted } from "./fixtures.js";

/**
 * The spawn instruments.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const { isolated, series, histogram } = MetricSnapshot;

const spawns = (exitClass: string, count: number) => ({
	attributes: { unit: "{process}", exit_class: exitClass },
	state: { count, incremental: true },
});

const command = ChildProcess.make("git", ["rev-parse", "HEAD"], {});

describe("runCollected spawn metrics", () => {
	it.effect("counts a zero exit and times the run once", () =>
		isolated(
			Effect.gen(function* () {
				yield* runCollected(command).pipe(Effect.provide(scripted(() => ({ stdout: "x\n", exit: 0 }))));
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("zero", 1)]);
				assert.strictEqual((yield* histogram("effected.git.spawn.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a nonzero exit apart from a zero exit, without the code number", () =>
		isolated(
			Effect.gen(function* () {
				yield* runCollected(command).pipe(Effect.provide(scripted(() => ({ exit: 128 }))));
				yield* runCollected(command).pipe(Effect.provide(scripted(() => ({ exit: 1 }))));
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("nonzero", 2)]);
			}),
		),
	);

	it.effect("counts a process a signal ended as signal, and the run still fails with its own error", () =>
		isolated(
			Effect.gen(function* () {
				const exit = yield* Effect.exit(
					runCollected(command).pipe(Effect.provide(ScriptedSpawner.make(() => ({ signal: "SIGKILL" })).layer)),
				);
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("signal", 1)]);
				assert.strictEqual((yield* histogram("effected.git.spawn.duration")).count, 1);
			}),
		),
	);

	it.effect("counts a wait interrupted before any exit status as cancelled, with its elapsed time", () =>
		isolated(
			Effect.gen(function* () {
				const fiber = yield* Effect.forkChild(
					Effect.exit(
						runCollected(command).pipe(Effect.timeout("5 seconds"), Effect.provide(scripted(() => ({ hang: true })))),
					),
				);
				yield* Effect.yieldNow;
				yield* TestClock.adjust("5 seconds");
				assert.strictEqual((yield* Fiber.join(fiber))._tag, "Failure");
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("cancelled", 1)]);
				const state = yield* histogram("effected.git.spawn.duration");
				assert.strictEqual(state.count, 1);
				assert.strictEqual(state.sum, 5);
			}),
		),
	);

	it.effect("counts a spawn that produced no process as spawn_failed, and records no duration", () =>
		isolated(
			Effect.gen(function* () {
				const missing = ScriptedSpawner.make(() => ScriptedSpawner.notFound("git")).layer;
				const denied = ScriptedSpawner.make(() => ScriptedSpawner.permissionDenied("git")).layer;
				assert.strictEqual(
					(yield* Effect.flip(runCollected(command).pipe(Effect.provide(missing))))._tag,
					"PlatformError",
				);
				yield* Effect.exit(runCollected(command).pipe(Effect.provide(denied)));
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("spawn_failed", 2)]);
				assert.deepStrictEqual(yield* series("effected.git.spawn.duration"), []);
			}),
		),
	);

	it.effect("counts the availability probe of a missing git as spawn_failed", () =>
		isolated(
			Effect.gen(function* () {
				const missing = ScriptedSpawner.make(() => ScriptedSpawner.notFound("git")).layer;
				assert.isFalse(yield* available(command).pipe(Effect.provide(missing)));
				assert.deepStrictEqual(yield* series("effected.git.spawn.count"), [spawns("spawn_failed", 1)]);
			}),
		),
	);
});
