import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Exit, Fiber, Metric, PlatformError, Sink, Stream } from "effect";
import { ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import * as SpawnMetrics from "../src/SpawnMetrics.js";

const { isolated, series, histogram } = MetricSnapshot;

const spawns = {
	count: Metric.counter("test.spawn.count", { attributes: { unit: "{process}" }, incremental: true }),
	duration: Metric.histogram("test.spawn.duration", { attributes: { unit: "s" }, boundaries: [1, 10] }),
} satisfies SpawnMetrics.Instruments;

const counted = (exitClass: string, count = 1) => [
	{ attributes: { unit: "{process}", exit_class: exitClass }, state: { count, incremental: true } },
];

const platformError = PlatformError.systemError({ _tag: "Unknown", module: "ChildProcess", method: "exitCode" });

type Ends = Pick<ChildProcessSpawner.ChildProcessHandle, "exitCode" | "exitStatus">;

/** A handle that ends as `ends` says and does nothing else. */
const handle = (ends: Ends): ChildProcessSpawner.ChildProcessHandle =>
	ChildProcessSpawner.makeHandle({
		pid: ChildProcessSpawner.ProcessId(1),
		isRunning: Effect.succeed(false),
		kill: () => Effect.void,
		stdin: Sink.drain,
		stdout: Stream.empty,
		stderr: Stream.empty,
		all: Stream.empty,
		getInputFd: () => Sink.drain,
		getOutputFd: () => Stream.empty,
		unref: Effect.succeed(Effect.void),
		...ends,
	});

const exited = (code: number): Ends => ({
	exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(code)),
	exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(code) }),
});
const signaled: Ends = {
	exitCode: Effect.fail(platformError),
	exitStatus: Effect.succeed({ _tag: "Signaled", signal: "SIGKILL" }),
};
const broken: Ends = { exitCode: Effect.fail(platformError), exitStatus: Effect.fail(platformError) };
const running: Ends = { exitCode: Effect.never, exitStatus: Effect.never };

type Observe = (
	handle: ChildProcessSpawner.ChildProcessHandle,
	start: bigint,
) => Effect.Effect<unknown, PlatformError.PlatformError>;

const observers: ReadonlyArray<readonly [string, Observe]> = [
	["observeExit", (child, start) => SpawnMetrics.observeExit(spawns, child, start)],
	["observeExitStatus", (child, start) => SpawnMetrics.observeExitStatus(spawns, child, start)],
];

for (const [name, observe] of observers) {
	describe(name, () => {
		for (const [ends, exitClass] of [
			[exited(0), "zero"],
			[exited(3), "nonzero"],
			[signaled, "signal"],
		] as const) {
			it.effect(`counts and times a ${exitClass} end`, () =>
				isolated(
					Effect.gen(function* () {
						yield* TestClock.adjust("2 seconds");
						yield* Effect.exit(observe(handle(ends), 0n));
						assert.deepStrictEqual(yield* series("test.spawn.count"), counted(exitClass));
						const { count, sum } = yield* histogram("test.spawn.duration");
						assert.deepStrictEqual([count, sum], [1, 2]);
					}),
				),
			);
		}

		it.effect("counts an interrupted wait as cancelled", () =>
			isolated(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(observe(handle(running), 0n));
					yield* Effect.yieldNow;
					yield* TestClock.adjust("4 seconds");
					yield* Fiber.interrupt(fiber);
					assert.deepStrictEqual(yield* series("test.spawn.count"), counted("cancelled"));
					assert.strictEqual((yield* histogram("test.spawn.duration")).sum, 4);
				}),
			),
		);

		it.effect("keeps a failure that ended nothing observable, and does not count it", () =>
			isolated(
				Effect.gen(function* () {
					const error = yield* Effect.flip(observe(handle(broken), 0n));
					assert.strictEqual(error, platformError);
					assert.deepStrictEqual(yield* series("test.spawn.count"), []);
				}),
			),
		);
	});
}

describe("observeSpawn", () => {
	it.effect("counts a spawn that produced no process once, with no duration, and keeps its error", () =>
		isolated(
			Effect.gen(function* () {
				assert.strictEqual(
					yield* Effect.flip(SpawnMetrics.observeSpawn(spawns, Effect.fail(platformError))),
					platformError,
				);
				assert.deepStrictEqual(yield* series("test.spawn.count"), counted("spawn_failed"));
				assert.deepStrictEqual(yield* series("test.spawn.duration"), []);
			}),
		),
	);

	it.effect("answers the handle of a process that started, and counts neither it nor a defect", () =>
		isolated(
			Effect.gen(function* () {
				const started = handle(exited(0));
				assert.strictEqual(yield* SpawnMetrics.observeSpawn(spawns, Effect.succeed(started)), started);
				assert.isTrue(Exit.isFailure(yield* Effect.exit(SpawnMetrics.observeSpawn(spawns, Effect.die("boom")))));
				assert.deepStrictEqual(yield* series("test.spawn.count"), []);
			}),
		),
	);
});
