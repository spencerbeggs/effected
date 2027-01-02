import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber, Redacted, Schema, Sink, Stdio, Stream } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

/**
 * A child a signal ended, which the run did not stop itself: kind `"signaled"` with the signal, across every `Run`
 * member that reports a failure, kept apart from `"spawn"` (it never started), `"timeout"` (the run stopped it) and
 * `"tooLarge"` (its output overflowed).
 */

const command = ChildProcess.make("tool", ["--token", "s3cret"]);

const killed: ScriptedSpawner.ScriptResult = { stdout: "partial out", stderr: "partial err", signal: "SIGKILL" };

const run = <A, E>(
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result: ScriptedSpawner.ScriptResult = killed,
): Effect.Effect<A, E> => Effect.provide(program, ScriptedSpawner.make(() => result).layer);

/** The failure of `program`, which must be a `CommandFailedError`. */
const failed = <A, E>(
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result?: ScriptedSpawner.ScriptResult,
) =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(run(program, result));
		if (!(error instanceof CommandError.CommandFailedError))
			return assert.fail(`expected CommandFailedError, got ${String(error)}`);
		return error;
	});

const Payload = Schema.Struct({ ok: Schema.Boolean });

const quietStdio = Stdio.layerTest({ stdout: () => Sink.drain, stderr: () => Sink.drain });

const members: ReadonlyArray<
	readonly [string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>]
> = [
	["collect", Run.collect(command)],
	["collectTee", Run.collectTee(command).pipe(Effect.provide(quietStdio))],
	["text", Run.text(command)],
	["lines", Run.lines(command)],
	["bytes", Run.bytes(command)],
	["json", Run.json(command, Payload)],
	["jsonLine", Run.jsonLine(command, Payload)],
	["exitCode", Run.exitCode(command)],
];

describe("a child a signal ended", () => {
	for (const [name, program] of members) {
		it.effect(`Run.${name} fails kind "signaled" with the signal, not "spawn"`, () =>
			Effect.gen(function* () {
				const error = yield* failed(program);
				assert.strictEqual(error.kind, "signaled");
				assert.strictEqual(error.signal, "SIGKILL");
				assert.isUndefined(error.exitCode);
				assert.isUndefined(error.cause);
				assert.isFalse(error.notFound);
			}),
		);
	}

	it.effect("Run.succeeds answers false", () =>
		Effect.gen(function* () {
			assert.isFalse(yield* run(Run.succeeds(command)));
		}),
	);

	it.effect("carries both captured streams and redacts them, and the argv", () =>
		Effect.gen(function* () {
			const secret = Redacted.make("s3cret");
			const error = yield* failed(Run.collect(command, { redact: [secret] }), {
				stdout: "token s3cret out",
				stderr: "token s3cret err",
				signal: "SIGTERM",
			});
			assert.strictEqual(error.signal, "SIGTERM");
			assert.strictEqual(error.stdout, "token *** out");
			assert.strictEqual(error.stderr, "token *** err");
			assert.notInclude(error.args.join(" "), "s3cret");
			assert.notInclude(error.message, "s3cret");
		}),
	);

	it.effect("Run.bytes carries stdout as text", () =>
		Effect.gen(function* () {
			const error = yield* failed(Run.bytes(command), {
				stdout: new TextEncoder().encode("raw"),
				signal: "SIGSEGV",
			});
			assert.strictEqual(error.kind, "signaled");
			assert.strictEqual(error.signal, "SIGSEGV");
			assert.strictEqual(error.stdout, "raw");
		}),
	);

	it.effect("the message names the signal and leaves what the child wrote on the fields", () =>
		Effect.gen(function* () {
			const error = yield* failed(Run.text(command));
			assert.include(error.message, "(ended by a signal)");
			assert.include(error.message, "(SIGKILL)");
			assert.notInclude(error.message, "partial err");
			assert.strictEqual(error.stderr, "partial err");
			assert.include(error.messageWithOutput(), "partial err");
			assert.notInclude(error.message, "timed out");
		}),
	);

	it.effect('a signal before the run\'s own deadline is still "signaled", not "timeout"', () =>
		Effect.gen(function* () {
			const error = yield* failed(Run.collect(command, { timeout: "10 seconds" }));
			assert.strictEqual(error.kind, "signaled");
			assert.strictEqual(error.signal, "SIGKILL");
		}),
	);

	it.effect('a child the run\'s deadline stopped is "timeout", with the signal it sent', () =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(
				Effect.flip(run(Run.collect(command, { timeout: "1 second" }), { hang: true })),
			);
			yield* Effect.yieldNow;
			yield* TestClock.adjust("1 second");
			const error = yield* Fiber.join(fiber);
			if (!(error instanceof CommandError.CommandFailedError)) return assert.fail("expected CommandFailedError");
			assert.strictEqual(error.kind, "timeout");
			assert.strictEqual(error.signal, "SIGTERM");
		}),
	);

	it.effect('an overflow is "tooLarge" even when a signal then ended the child', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(Run.collect(command, { maxOutputBytes: 4 }), { stdout: "too much output", signal: "SIGKILL" }),
			);
			assert.instanceOf(error, CommandError.CommandOutputError);
			if (error instanceof CommandError.CommandOutputError) assert.strictEqual(error.kind, "tooLarge");
		}),
	);

	it.effect('a missing executable and a refused spawn stay "spawn"', () =>
		Effect.gen(function* () {
			const missing = yield* failed(Run.collect(command), ScriptedSpawner.notFound("tool"));
			assert.strictEqual(missing.kind, "spawn");
			assert.isTrue(missing.notFound);
			assert.isUndefined(missing.signal);
			const refused = yield* failed(Run.collect(command), ScriptedSpawner.permissionDenied("tool"));
			assert.strictEqual(refused.kind, "spawn");
			assert.isUndefined(refused.signal);
		}),
	);

	it.effect('Run.stream emits every line, then fails kind "signaled" with the signal', () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			const error = yield* failed(
				Stream.runForEach(Run.stream(command), (line) => Effect.sync(() => seen.push(line))),
				{ stdout: "one\ntwo\n", signal: "SIGKILL" },
			);
			assert.deepStrictEqual(seen, ["one", "two"]);
			assert.strictEqual(error.kind, "signaled");
			assert.strictEqual(error.signal, "SIGKILL");
			assert.isUndefined(error.exitCode);
			assert.isUndefined(error.stdout);
			assert.isUndefined(error.stderr);
			assert.deepStrictEqual(error.args, ["--token", "***"]);
		}),
	);
});
