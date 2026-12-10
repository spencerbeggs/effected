import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Layer, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { SpawnFaults } from "../src/SpawnFaults.js";

/** A spawner whose every spawn fails with `failure`, and the commands it was asked for. */
const failing = (failure: string) => {
	const asked: Array<string> = [];
	const layer = Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make((command) =>
			Effect.suspend(() => {
				asked.push(ChildProcess.isStandardCommand(command) ? command.command : "(pipe)");
				return Effect.die(failure);
			}),
		),
	);
	return { asked, layer };
};

const spawn = (name: string) =>
	Effect.scoped(
		Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (spawner) =>
			Effect.flatMap(spawner.spawn(ChildProcess.make(name, [])), (handle) => Stream.runDrain(handle.stdout)),
		),
	);

const defectsOf = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<unknown> =>
	Exit.isFailure(exit)
		? exit.cause.reasons.flatMap((reason) => (Cause.isDieReason(reason) ? [reason.defect] : []))
		: [];

describe("SpawnFaults.dyingFinalizer", () => {
	it.effect("puts the finalizer's defect beside what the spawn's scope ended with", () =>
		Effect.gen(function* () {
			const inner = failing("spawn refused");
			const exit = yield* Effect.exit(
				spawn("tool").pipe(Effect.provide(SpawnFaults.dyingFinalizer(inner.layer, { defect: "released badly" }))),
			);
			assert.deepStrictEqual(defectsOf(exit), ["spawn refused", "released badly"]);
			assert.deepStrictEqual(inner.asked, ["tool"]);
		}),
	);

	it.effect("leaves a spawn `when` does not pick alone, and defaults the defect", () =>
		Effect.gen(function* () {
			const inner = failing("spawn refused");
			const layer = SpawnFaults.dyingFinalizer(inner.layer, {
				when: (command) => ChildProcess.isStandardCommand(command) && command.command === "picked",
			});
			const spared = yield* Effect.exit(spawn("spared").pipe(Effect.provide(layer)));
			assert.deepStrictEqual(defectsOf(spared), ["spawn refused"]);
			const picked = yield* Effect.exit(spawn("picked").pipe(Effect.provide(layer)));
			assert.deepStrictEqual(defectsOf(picked), ["spawn refused", "finalizer defect"]);
		}),
	);
});

describe("SpawnFaults.dyingFinalizer's before", () => {
	it.effect("runs in the finalizer before it dies", () =>
		Effect.gen(function* () {
			const order: Array<string> = [];
			const inner = failing("spawn refused");
			const layer = SpawnFaults.dyingFinalizer(inner.layer, {
				before: Effect.sync(() => {
					order.push("before");
				}),
			});
			const exit = yield* Effect.exit(spawn("tool").pipe(Effect.provide(layer)));
			assert.deepStrictEqual(order, ["before"]);
			assert.deepStrictEqual(defectsOf(exit), ["spawn refused", "finalizer defect"]);
		}),
	);
});
