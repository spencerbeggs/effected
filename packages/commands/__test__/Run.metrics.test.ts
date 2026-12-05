import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Fiber } from "effect";
import { ChildProcess } from "effect/process";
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
const { isolated, series, histogram } = MetricSnapshot;

const spawns = (exitClass: string, count: number) => ({
	attributes: { unit: "{process}", exit_class: exitClass },
	state: { count, incremental: true },
});

const scripted = (script: () => ScriptResult) => ScriptedSpawner.make(script).layer;

const command = ChildProcess.make("tool", ["--flag", "secret"]);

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
				const exit = yield* Effect.exit(
					Run.collect(command).pipe(Effect.provide(scripted(() => ({ signal: "SIGKILL" })))),
				);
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

	it.effect("counts a spawn that produced no process as spawn_failed, and records no duration", () =>
		isolated(
			Effect.gen(function* () {
				const missing = yield* Effect.flip(
					Run.collect(command).pipe(Effect.provide(scripted(() => ScriptedSpawner.notFound("tool")))),
				);
				assert.strictEqual(missing._tag, "CommandFailedError");
				yield* Effect.exit(
					Run.collect(command).pipe(Effect.provide(scripted(() => ScriptedSpawner.permissionDenied("tool")))),
				);
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [spawns("spawn_failed", 2)]);
				assert.deepStrictEqual(yield* series("effected.commands.spawn.duration"), []);
			}),
		),
	);

	it.effect("counts a failed spawn in its own series beside the processes that ended", () =>
		isolated(
			Effect.gen(function* () {
				yield* Run.collect(command).pipe(Effect.provide(scripted(() => ({ exit: 0 }))));
				yield* Effect.exit(Run.collect(command).pipe(Effect.provide(scripted(() => ScriptedSpawner.notFound("tool")))));
				const all = yield* series("effected.commands.spawn.count");
				assert.strictEqual(all.length, 2);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.exit_class === "zero"),
					spawns("zero", 1),
				);
				assert.deepStrictEqual(
					all.find((entry) => entry.attributes?.exit_class === "spawn_failed"),
					spawns("spawn_failed", 1),
				);
				assert.strictEqual((yield* histogram("effected.commands.spawn.duration")).count, 1);
			}),
		),
	);
});
