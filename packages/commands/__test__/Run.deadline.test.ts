// The run's deadline and kill grace, on the Effect Clock: a scripted child whose kill is honoured or trapped, driven
// by TestClock. Real processes are in e2e/Run.e2e.test.ts.

import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Duration, Effect, Fiber } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

const cmd = (options?: ChildProcess.CommandOptions) => ChildProcess.make("tool", [], options);

/** A scripted spawner answering every spawn with `result`, and the program run against it. */
const scripted = <A, E>(
	result: ScriptedSpawner.ScriptResult,
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
) => {
	const spawner = ScriptedSpawner.make(() => result);
	return { spawner, run: Effect.provide(program, spawner.layer) };
};

/** The one spawn's kill log. */
const killsOf = (spawner: ScriptedSpawner.ScriptedSpawner) => spawner.spawns[0]?.kills ?? [];

/** The timeout error a run failed with, or a failed assertion. */
const timedOut = (error: unknown): CommandError.CommandFailedError => {
	if (!(error instanceof CommandError.CommandFailedError))
		return assert.fail(`expected CommandFailedError, got ${String(error)}`);
	assert.strictEqual(error.kind, "timeout");
	return error;
};

describe("Run.Options.timeout with killGrace", () => {
	it.effect("does nothing before the deadline", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true },
				Run.collect(cmd(), { timeout: "10 seconds", killGrace: "2 seconds" }),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("9 seconds");
			assert.strictEqual(fiber.pollUnsafe(), undefined);
			assert.deepStrictEqual(killsOf(spawner), []);
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("a child that ends on SIGTERM fails timeout with the signal, not escalated", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true },
				Run.collect(cmd(), { timeout: "10 seconds", killGrace: "2 seconds" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("10 seconds");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.strictEqual(error.signal, "SIGTERM");
			assert.strictEqual(error.escalated, false);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);

	it.effect("a child that ignores SIGTERM is sent SIGKILL once the grace elapses, and not before", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"] },
				Run.collect(cmd(), { timeout: "10 seconds", killGrace: "2 seconds" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("10 seconds");
			yield* TestClock.adjust("1 second");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "still inside the grace");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* TestClock.adjust("1 second");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.strictEqual(error.signal, "SIGKILL");
			assert.strictEqual(error.escalated, true);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
			assert.include(error.message, "killed after the grace");
		}),
	);

	it.effect("the first signal is the command's killSignal", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true },
				Run.collect(Run.setKillOptions(cmd(), { killSignal: "SIGINT" }), {
					timeout: "1 second",
					killGrace: "1 second",
				}),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			assert.strictEqual(timedOut(yield* Fiber.join(fiber)).signal, "SIGINT");
			assert.deepStrictEqual(killsOf(spawner), ["SIGINT"]);
		}),
	);

	it.effect("a run that finishes inside the deadline succeeds and signals nothing", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: "done", exit: 3 },
				Run.collect(cmd(), { timeout: "10 seconds", killGrace: "2 seconds" }),
			);
			const output = yield* run;
			assert.instanceOf(output, Run.CommandOutput);
			assert.strictEqual(output.exitCode, 3);
			yield* TestClock.adjust("1 minute");
			assert.deepStrictEqual(killsOf(spawner), []);
		}),
	);

	it.effect("the timeout error carries none of the child's output, in its fields or its message", () =>
		Effect.gen(function* () {
			const { run } = scripted(
				{ hang: true, stdout: "stdout-text", stderr: "stderr-text" },
				Run.collect(cmd(), { timeout: "1 second", killGrace: "1 second" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.isUndefined(error.stdout);
			assert.isUndefined(error.stderr);
			assert.notInclude(error.message, "stdout-text");
			assert.notInclude(error.message, "stderr-text");
			assert.include(error.message, "(timed out)");
		}),
	);

	it.effect("applies to the interpreting helpers too", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"] },
				Run.text(cmd(), { timeout: "1 second", killGrace: "1 second" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			yield* TestClock.adjust("1 second");
			assert.strictEqual(timedOut(yield* Fiber.join(fiber)).escalated, true);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);
});

describe("Run.Options.timeout without killGrace", () => {
	it.effect("a child that ends on SIGTERM reports the signal, not escalated", () =>
		Effect.gen(function* () {
			const { run } = scripted({ hang: true }, Run.collect(cmd(), { timeout: "1 second" }));
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.strictEqual(error.signal, "SIGTERM");
			assert.strictEqual(error.escalated, false);
		}),
	);

	it.effect("a child that ignores SIGTERM is sent SIGKILL at the five-second default, and not before", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted({ hang: true, trap: ["SIGTERM"] }, Run.collect(cmd(), { timeout: "1 second" }));
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			yield* TestClock.adjust("4999 millis");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "still inside the default grace");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* TestClock.adjust("1 millis");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.strictEqual(error.signal, "SIGKILL");
			assert.strictEqual(error.escalated, true);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);

	it.effect("the default is KILL_GRACE, five seconds", () =>
		Effect.sync(() => {
			assert.strictEqual(Run.KILL_GRACE, "5 seconds");
			assert.strictEqual(Run.KILL_GRACE, Run.KILL_GRACE);
		}),
	);

	it.effect("killGrace: Duration.infinity waits without limit and sends no SIGKILL", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"] },
				Run.collect(cmd(), { timeout: "1 second", killGrace: Duration.infinity }),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("1 second");
			yield* TestClock.adjust("1 hour");
			assert.strictEqual(fiber.pollUnsafe(), undefined);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("a command's own forceKillAfter replaces the default: passed to the kill, no SIGKILL sent by the run", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"] },
				Run.collect(Run.setKillOptions(cmd(), { forceKillAfter: "3 seconds" }), { timeout: "1 second" }),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("1 minute");
			// The double ignores forceKillAfter (the real spawner escalates on native time), so the trap holds.
			assert.strictEqual(fiber.pollUnsafe(), undefined);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* Fiber.interrupt(fiber);
		}),
	);

	it.effect("leaves escalated absent when the command's own forceKillAfter decides", () =>
		Effect.gen(function* () {
			const { run } = scripted(
				{ hang: true },
				Run.collect(Run.setKillOptions(cmd(), { forceKillAfter: "3 seconds" }), { timeout: "1 second" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			const error = timedOut(yield* Fiber.join(fiber));
			assert.strictEqual(error.signal, "SIGTERM");
			assert.isUndefined(error.escalated);
		}),
	);

	it.effect("an overflow under a timeout stops a child that ignores SIGTERM through the default grace", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"], stdout: "0123456789" },
				Run.collect(cmd(), { timeout: "1 minute", maxOutputBytes: 4 }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("4 seconds");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "still inside the default grace");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* TestClock.adjust("1 second");
			assert.instanceOf(yield* Fiber.join(fiber), CommandError.CommandOutputError);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);
});

describe("Run.Options.killGrace on the spawned command", () => {
	it.effect("is copied onto a command with no forceKillAfter, for the scope's own release", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted({}, Run.collect(cmd(), { killGrace: "4 seconds" }));
			yield* run;
			assert.strictEqual(spawner.spawns[0]?.options.forceKillAfter, "4 seconds");
		}),
	);

	it.effect("never replaces a command's own forceKillAfter", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{},
				Run.collect(cmd({ forceKillAfter: "9 seconds" }), { killGrace: "4 seconds" }),
			);
			yield* run;
			assert.strictEqual(spawner.spawns[0]?.options.forceKillAfter, "9 seconds");
		}),
	);

	it.effect("copies the default grace under a timeout", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted({}, Run.collect(cmd(), { timeout: "4 seconds" }));
			yield* run;
			assert.strictEqual(spawner.spawns[0]?.options.forceKillAfter, Run.KILL_GRACE);
		}),
	);

	it.effect("is not set on the command with neither a grace nor a timeout", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted({}, Run.collect(cmd()));
			yield* run;
			assert.isUndefined(spawner.spawns[0]?.options.forceKillAfter);
		}),
	);
});

describe("maxOutputBytes with killGrace", () => {
	it.effect("an overflow stops a child that ignores SIGTERM through the same grace, then fails tooLarge", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"], stdout: "0123456789" },
				Run.collect(cmd(), { maxOutputBytes: 4, killGrace: "2 seconds" }),
			);
			const fiber = yield* Effect.forkChild(Effect.flip(run));
			yield* TestClock.adjust("1 second");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "still inside the grace");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* TestClock.adjust("1 second");
			const error = yield* Fiber.join(fiber);
			assert.instanceOf(error, CommandError.CommandOutputError);
			if (error instanceof CommandError.CommandOutputError) assert.strictEqual(error.kind, "tooLarge");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);

	it.effect("without a grace an overflow signals nothing itself and leaves the stop to the scope", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, stdout: "0123456789" },
				Run.collect(cmd(), { maxOutputBytes: 4 }),
			);
			const error = yield* Effect.flip(run);
			assert.instanceOf(error, CommandError.CommandOutputError);
			assert.deepStrictEqual(killsOf(spawner), []);
		}),
	);
});

describe("the stop span", () => {
	it.effect("records why the child was stopped and whether it was escalated", () =>
		Effect.gen(function* () {
			const spawner = ScriptedSpawner.make(() => ({ hang: true, trap: ["SIGTERM"] }));
			const fiber = yield* Effect.forkChild(
				SpanCapture.run(
					Effect.flip(Run.collect(cmd(), { timeout: "1 second", killGrace: "1 second" })).pipe(
						Effect.provide(spawner.layer),
					),
				),
			);
			yield* TestClock.adjust("1 second");
			yield* TestClock.adjust("1 second");
			const { spans } = yield* Fiber.join(fiber);
			const stop = spans.find((span) => span.name === "effected.commands.deadline.stopChild");
			if (stop === undefined) return assert.fail("no stopChild span");
			assert.strictEqual(stop.attributes.get("effected.commands.stop_reason"), "deadline");
			assert.strictEqual(stop.attributes.get("effected.commands.escalated"), true);
		}),
	);
});
