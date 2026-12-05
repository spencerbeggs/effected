import { assert, describe, it } from "@effect/vitest";
import type { ScriptResult } from "@effected/commands";
import { ScriptedSpawner } from "@effected/commands";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Fiber } from "effect";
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
const { isolated, series, histogram } = MetricSnapshot;

const spawns = (exitClass: string, count: number) => ({
	attributes: { unit: "{process}", exit_class: exitClass },
	state: { count, incremental: true },
});

const command = ChildProcess.make("tool", ["--flag", "secret"]);

type Ending = "zero" | "nonzero" | "signal" | "hang" | "missing";

const endings: Record<Ending, ScriptResult> = {
	zero: {},
	nonzero: { exit: 3 },
	signal: { signal: "SIGKILL" },
	hang: { hang: true },
	missing: ScriptedSpawner.notFound("tool"),
};

/** A scripted spawner whose one spawn ends as named. */
const spawner = (ending: Ending) => ScriptedSpawner.make(() => endings[ending]).layer;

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

	it.effect("counts a spawn that produced no process as spawn_failed, and records no duration", () =>
		isolated(
			Effect.gen(function* () {
				assert.strictEqual((yield* Effect.flip(once("missing")))._tag, "PlatformError");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("spawn_failed", 1)]);
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.duration"), []);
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

	it.effect("counts a spawn that produced no process as spawn_failed, and records no duration", () =>
		isolated(
			Effect.gen(function* () {
				assert.strictEqual((yield* Effect.flip(logged("missing")))._tag, "PlatformError");
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.count"), [spawns("spawn_failed", 1)]);
				assert.deepStrictEqual(yield* series("effected.github_actions.spawn.duration"), []);
			}),
		),
	);
});
