// `Run.exitCode` and `Run.succeeds` answer how the child ended, so what it printed never decides the answer: output past
// `maxOutputBytes` is read and dropped. A signal and the run's deadline still fail as they do for `Run.collect`.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Redacted } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

const command = ChildProcess.make("tool", ["--token", "s3cret"]);

const CAP: Run.Options = { maxOutputBytes: 4 };

/** One byte more than `CAP` on the named stream. */
const noisy = (
	stream: "stdout" | "stderr",
	rest: Omit<ScriptedSpawner.ScriptResult, "stdout" | "stderr"> = {},
): ScriptedSpawner.ScriptResult => ({ [stream]: "12345", ...rest });

const run = <A, E>(
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result: ScriptedSpawner.ScriptResult,
): Effect.Effect<A, E> => Effect.provide(program, ScriptedSpawner.make(() => result).layer);

/** The fields of a `CommandFailedError`, whole, so a pin sees a field that appears as well as one that goes. */
const fieldsOf = (error: unknown): Record<string, unknown> => {
	if (!(error instanceof CommandError.CommandFailedError))
		return assert.fail(`expected CommandFailedError, got ${String(error)}`);
	return { _tag: error._tag, message: error.message, ...Object.fromEntries(Object.entries(error)) };
};

describe("Run.exitCode and Run.succeeds over a child that prints more than the cap", () => {
	for (const stream of ["stdout", "stderr"] as const) {
		it.effect(`a zero exit is true and 0, one byte past the cap on ${stream}`, () =>
			Effect.gen(function* () {
				assert.isTrue(yield* run(Run.succeeds(command, CAP), noisy(stream)));
				assert.strictEqual(yield* run(Run.exitCode(command, CAP), noisy(stream)), 0);
			}),
		);

		it.effect(`a non-zero exit is false and its code, one byte past the cap on ${stream}`, () =>
			Effect.gen(function* () {
				assert.isFalse(yield* run(Run.succeeds(command, CAP), noisy(stream, { exit: 3 })));
				assert.strictEqual(yield* run(Run.exitCode(command, CAP), noisy(stream, { exit: 3 })), 3);
			}),
		);
	}

	it.effect("the default cap decides nothing either", () =>
		Effect.gen(function* () {
			// One buffer, emitted until the default is passed, so the test itself holds a mebibyte.
			const chunk = new Uint8Array(1024 * 1024);
			const stdout = Array.from({ length: Run.MAX_OUTPUT_BYTES / chunk.length + 1 }, () => chunk);
			assert.isTrue(yield* run(Run.succeeds(command), { stdout }));
			assert.strictEqual(yield* run(Run.exitCode(command), { stdout }), 0);
		}),
	);

	it.effect(
		"output still to come once the cap is passed is read to its end, and the child is signalled by nothing",
		() =>
			Effect.gen(function* () {
				const spawner = ScriptedSpawner.make(() => ({
					stdout: ["12345", { data: "more", delay: "1 second" }],
				}));
				const fiber = yield* Effect.forkChild(
					Run.exitCode(command, { ...CAP, timeout: "10 seconds", killGrace: "1 second" }).pipe(
						Effect.provide(spawner.layer),
					),
				);
				yield* TestClock.adjust("1 second");
				assert.strictEqual(yield* Fiber.join(fiber), 0);
				assert.deepStrictEqual(spawner.spawns[0]?.kills, []);
			}),
	);

	it.effect('a signal past the cap is "signaled", and the stream that passed it is dropped whole', () =>
		Effect.gen(function* () {
			// A head cut at the cap could end inside a secret, which redaction by value would then miss.
			const error = yield* Effect.flip(
				run(Run.exitCode(command, { maxOutputBytes: 8, redact: [Redacted.make("s3cret")] }), {
					stdout: ["key s3cr", "et"],
					stderr: "s3cret",
					signal: "SIGKILL",
				}),
			);
			assert.deepStrictEqual(fieldsOf(error), {
				_tag: "CommandFailedError",
				message: 'Command "tool --token ***" failed (ended by a signal) (SIGKILL)',
				kind: "signaled",
				command: "tool",
				args: ["--token", "***"],
				signal: "SIGKILL",
				stdout: "",
				stderr: "***",
			});
		}),
	);

	it.effect('a deadline past the cap is "timeout"', () =>
		Effect.gen(function* () {
			const options: Run.Options = { ...CAP, timeout: "1 second", killGrace: "1 second" };
			const fiber = yield* Effect.forkChild(
				Effect.flip(run(Run.exitCode(command, options), noisy("stdout", { hang: true }))),
			);
			yield* TestClock.adjust("1 second");
			assert.include(fieldsOf(yield* Fiber.join(fiber)), { kind: "timeout", signal: "SIGTERM", escalated: false });
		}),
	);

	it.effect("a child past the cap that a signal ended is false for succeeds", () =>
		Effect.gen(function* () {
			assert.isFalse(yield* run(Run.succeeds(command, CAP), noisy("stdout", { signal: "SIGKILL" })));
		}),
	);

	it.effect("a child past the cap that outlives its deadline is false for succeeds", () =>
		Effect.gen(function* () {
			const options: Run.Options = { ...CAP, timeout: "1 second", killGrace: "1 second" };
			const spawner = ScriptedSpawner.make(() => noisy("stdout", { hang: true }));
			const fiber = yield* Effect.forkChild(Run.succeeds(command, options).pipe(Effect.provide(spawner.layer)));
			yield* TestClock.adjust("1 second");
			assert.isFalse(yield* Fiber.join(fiber));
			assert.deepStrictEqual(spawner.spawns[0]?.kills, ["SIGTERM"]);
		}),
	);

	it.effect("a child past the cap that ignores SIGTERM is killed after the grace", () =>
		Effect.gen(function* () {
			const options: Run.Options = { ...CAP, timeout: "10 seconds", killGrace: "2 seconds" };
			const spawner = ScriptedSpawner.make(() => noisy("stdout", { hang: true, trap: ["SIGTERM"] }));
			const fiber = yield* Effect.forkChild(
				Effect.flip(Run.exitCode(command, options)).pipe(Effect.provide(spawner.layer)),
			);
			yield* TestClock.adjust("10 seconds");
			assert.deepStrictEqual(spawner.spawns[0]?.kills, ["SIGTERM"]);
			yield* TestClock.adjust("2 seconds");
			assert.include(fieldsOf(yield* Fiber.join(fiber)), { kind: "timeout", signal: "SIGKILL", escalated: true });
			assert.deepStrictEqual(spawner.spawns[0]?.kills, ["SIGTERM", "SIGKILL"]);
		}),
	);
});

describe("Run.exitCode and Run.succeeds over a child that did not exit by itself", () => {
	const killed: ScriptedSpawner.ScriptResult = { stdout: "out s3cret", stderr: "err s3cret", signal: "SIGKILL" };

	it.effect("a signal the run did not send fails exitCode with both redacted streams, and is false for succeeds", () =>
		Effect.gen(function* () {
			const options: Run.Options = { redact: [Redacted.make("s3cret")] };
			assert.deepStrictEqual(fieldsOf(yield* Effect.flip(run(Run.exitCode(command, options), killed))), {
				_tag: "CommandFailedError",
				message: 'Command "tool --token ***" failed (ended by a signal) (SIGKILL)',
				kind: "signaled",
				command: "tool",
				args: ["--token", "***"],
				signal: "SIGKILL",
				stdout: "out ***",
				stderr: "err ***",
			});
			assert.isFalse(yield* run(Run.succeeds(command, options), killed));
		}),
	);

	it.effect("decodes what a signalled child printed across its chunks, a cut character included", () =>
		Effect.gen(function* () {
			const stdout = [new Uint8Array([0xe2, 0x82]), new Uint8Array([0xac, 0xff, 0xe2])];
			const error = yield* Effect.flip(run(Run.exitCode(command), { stdout, signal: "SIGKILL" }));
			const collected = yield* Effect.flip(run(Run.collect(command), { stdout, signal: "SIGKILL" }));
			assert.deepStrictEqual(fieldsOf(error), fieldsOf(collected));
		}),
	);

	it.effect("the deadline stops the child through the same grace and fails timeout", () =>
		Effect.gen(function* () {
			const options: Run.Options = { timeout: "10 seconds", killGrace: "2 seconds" };
			const spawner = ScriptedSpawner.make(() => ({ hang: true, trap: ["SIGTERM"], stdout: "out", stderr: "err" }));
			const code = yield* Effect.forkChild(
				Effect.flip(Run.exitCode(command, options)).pipe(Effect.provide(spawner.layer)),
			);
			const ok = yield* Effect.forkChild(Run.succeeds(command, options).pipe(Effect.provide(spawner.layer)));
			yield* TestClock.adjust("10 seconds");
			assert.deepStrictEqual(
				spawner.spawns.map((spawn) => spawn.kills),
				[["SIGTERM"], ["SIGTERM"]],
			);
			yield* TestClock.adjust("2 seconds");
			assert.deepStrictEqual(fieldsOf(yield* Fiber.join(code)), {
				_tag: "CommandFailedError",
				message: 'Command "tool --token ***" failed (timed out; killed after the grace) (SIGKILL)',
				kind: "timeout",
				command: "tool",
				args: ["--token", "***"],
				signal: "SIGKILL",
				escalated: true,
			});
			assert.isFalse(yield* Fiber.join(ok));
			assert.deepStrictEqual(
				spawner.spawns.map((spawn) => spawn.kills),
				[
					["SIGTERM", "SIGKILL"],
					["SIGTERM", "SIGKILL"],
				],
			);
		}),
	);
});
