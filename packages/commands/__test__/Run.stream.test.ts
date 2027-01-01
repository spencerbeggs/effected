// Run.stream over a scripted spawner: its lines, its exit, its line bound, and the child's end however the stream
// ends, with the timeout and kill grace driven by TestClock. Real processes are in e2e/Run.e2e.test.ts.

import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Effect, Fiber, Redacted, Stream } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import { OutputTooLargeError } from "../src/internal/capture.js";
import { boundedLines } from "../src/internal/lines.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

const command = ChildProcess.make("tool", ["--watch"]);

/** A scripted spawner answering every spawn with `result`, and `program` run against it. */
const scripted = <A, E>(
	result: ScriptedSpawner.ScriptResult,
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
) => {
	const spawner = ScriptedSpawner.make(() => result);
	return { spawner, run: Effect.provide(program, spawner.layer) };
};

/** The one spawn's kill log. */
const killsOf = (spawner: ScriptedSpawner.ScriptedSpawner) => spawner.spawns[0]?.kills ?? [];

/** Every line a stream emits before it ends, and how it ended. */
const drain = <E, R>(stream: Stream.Stream<string, E, R>) =>
	Effect.gen(function* () {
		const seen: Array<string> = [];
		const error = yield* Effect.flip(Stream.runForEach(stream, (line) => Effect.sync(() => seen.push(line))));
		return { seen, error };
	});

const failedKind = (error: unknown): CommandError.CommandFailedError => {
	if (!(error instanceof CommandError.CommandFailedError))
		return assert.fail(`expected CommandFailedError, got ${String(error)}`);
	return error;
};

describe("Run.stream's exit", () => {
	it.effect("a zero exit ends the stream after every line", () =>
		Effect.gen(function* () {
			const { run } = scripted({ stdout: "one\ntwo\n", stderr: "noise\n" }, Stream.runCollect(Run.stream(command)));
			assert.deepStrictEqual([...(yield* run)], ["one", "two"]);
		}),
	);

	it.effect('a non-zero exit fails kind "nonZero" after every line, with no captured output', () =>
		Effect.gen(function* () {
			const { run } = scripted({ stdout: "one\ntwo", stderr: "why\n", exit: 3 }, drain(Run.stream(command)));
			const { seen, error } = yield* run;
			assert.deepStrictEqual(seen, ["one", "two"]);
			const failed = failedKind(error);
			assert.strictEqual(failed.kind, "nonZero");
			assert.strictEqual(failed.exitCode, 3);
			assert.isUndefined(failed.stdout);
			assert.isUndefined(failed.stderr);
			assert.strictEqual(failed.message, 'Command "tool --watch" failed (exit 3)');
		}),
	);

	it.effect("a consumer for whom a non-zero exit is a result recovers it on the stream", () =>
		Effect.gen(function* () {
			const { run } = scripted(
				{ stdout: "one\n", exit: 1 },
				Stream.runCollect(
					Run.stream(command).pipe(
						Stream.catchIf(
							(error) => error._tag === "CommandFailedError" && error.kind === "nonZero",
							() => Stream.empty,
						),
					),
				),
			);
			assert.deepStrictEqual([...(yield* run)], ["one"]);
		}),
	);

	it.effect('a missing executable fails kind "spawn"', () =>
		Effect.gen(function* () {
			const { run } = scripted(ScriptedSpawner.notFound("tool"), drain(Run.stream(command)));
			const failed = failedKind((yield* run).error);
			assert.strictEqual(failed.kind, "spawn");
			assert.isTrue(failed.notFound);
		}),
	);

	it.effect("includeStderr emits stderr's lines; without it stderr is never emitted", () =>
		Effect.gen(function* () {
			const result = { stdout: "out\n", stderr: "err\n" };
			const merged = yield* scripted(result, Stream.runCollect(Run.stream(command, { includeStderr: true }))).run;
			assert.sameMembers([...merged], ["out", "err"]);
			const plain = yield* scripted(result, Stream.runCollect(Run.stream(command))).run;
			assert.deepStrictEqual([...plain], ["out"]);
		}),
	);

	it.effect("redact scrubs every emitted line and the error's arguments", () =>
		Effect.gen(function* () {
			const secret = Redacted.make("hunter2");
			const { run } = scripted(
				{ stdout: "token=hunter2\nclean\n", exit: 2 },
				drain(Run.stream(ChildProcess.make("tool", ["hunter2"]), { redact: [secret] })),
			);
			const { seen, error } = yield* run;
			assert.deepStrictEqual(seen, ["token=***", "clean"]);
			assert.deepStrictEqual(failedKind(error).args, ["***"]);
		}),
	);
});

describe("Run.stream's line bound", () => {
	it.effect('a line past maxLineBytes fails "tooLarge" after the lines before it, and stops the child', () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: `short\n${"x".repeat(64)}\nnever\n`, hang: true },
				drain(Run.stream(command, { maxLineBytes: 16 })),
			);
			const { seen, error } = yield* run;
			assert.deepStrictEqual(seen, ["short"]);
			if (!(error instanceof CommandError.CommandOutputError))
				return assert.fail(`expected CommandOutputError, got ${String(error)}`);
			assert.strictEqual(error.kind, "tooLarge");
			assert.isUndefined(error.stdout);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);

	it.effect("a line exactly maxLineBytes long passes; the bound counts bytes, not characters", () =>
		Effect.gen(function* () {
			const fits = yield* scripted(
				{ stdout: `${"y".repeat(16)}\n` },
				Stream.runCollect(Run.stream(command, { maxLineBytes: 16 })),
			).run;
			assert.deepStrictEqual([...fits], ["y".repeat(16)]);
			// Six characters, twelve bytes.
			const wide = yield* scripted({ stdout: `${"é".repeat(6)}\n` }, drain(Run.stream(command, { maxLineBytes: 11 })))
				.run;
			assert.instanceOf(wide.error, CommandError.CommandOutputError);
		}),
	);

	it.effect("the default bound is the collected members' 16 MiB", () =>
		Effect.gen(function* () {
			const { run } = scripted(
				{ stdout: "z".repeat(Run.MAX_OUTPUT_BYTES + 1), hang: true },
				drain(Run.stream(command)),
			);
			assert.instanceOf((yield* run).error, CommandError.CommandOutputError);
		}),
	);
});

describe("Run.stream across chunk boundaries", () => {
	it.effect("joins a line split across chunks, a character split mid-sequence, and a CRLF split between two", () =>
		Effect.gen(function* () {
			const wide = new TextEncoder().encode("é\n");
			const { run } = scripted(
				{ stdout: ["on", "e\ntw", "o\r", "\n", wide.subarray(0, 1), wide.subarray(1)] },
				Stream.runCollect(Run.stream(command)),
			);
			assert.deepStrictEqual([...(yield* run)], ["one", "two", "é"]);
		}),
	);

	it.effect("counts a line's bytes across its chunks against maxLineBytes", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: ["ok\n", "x".repeat(10), `${"x".repeat(10)}\n`], hang: true },
				drain(Run.stream(command, { maxLineBytes: 16 })),
			);
			const { seen, error } = yield* run;
			assert.deepStrictEqual(seen, ["ok"]);
			if (!(error instanceof CommandError.CommandOutputError))
				return assert.fail(`expected CommandOutputError, got ${String(error)}`);
			assert.strictEqual(error.kind, "tooLarge");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);
});

describe("Run.stream's splitter", () => {
	const split = (chunks: ReadonlyArray<string | Uint8Array>, limit = 1024) =>
		Stream.runCollect(
			Stream.fromIterable(
				chunks.map((chunk) => (typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk)),
			).pipe(boundedLines(limit)),
		);

	it.effect("splits as core's Stream.splitLines does", () =>
		Effect.gen(function* () {
			const input = ["a\nb\r\nc\rd\n\ne", "f\r", "\ng"];
			const ours = yield* split(input);
			const core = yield* Stream.runCollect(Stream.splitLines(Stream.fromIterable(input)));
			assert.deepStrictEqual([...ours], [...core]);
			assert.deepStrictEqual([...ours], ["a", "b", "c", "d", "", "ef", "g"]);
		}),
	);

	it.effect("keeps a character split across chunks whole, and drops only the stream's own BOM", () =>
		Effect.gen(function* () {
			const bytes = new TextEncoder().encode("﻿é\n﻿x\n");
			const lines = yield* split([bytes.subarray(0, 4), bytes.subarray(4)]);
			assert.deepStrictEqual([...lines], ["é", "﻿x"]);
		}),
	);

	it.effect("holds no more than the limit for a line that never ends", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(split(["ok\n", "a".repeat(8), "a".repeat(8), "a"], 16));
			assert.instanceOf(error, OutputTooLargeError);
			assert.strictEqual(error.limit, 16);
			assert.isTrue(error.line);
		}),
	);
});

describe("Run.stream's child never outlives the stream", () => {
	it.effect("a consumer that stops reading early stops the child and waits for its exit", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: "one\ntwo\nthree\n", hang: true },
				Stream.runCollect(Stream.take(Run.stream(command), 1)),
			);
			assert.deepStrictEqual([...(yield* run)], ["one"]);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);

	it.effect("a consumer that stops on a line still arriving stops the child without waiting for the rest", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{
					hang: true,
					stdout: ["one\n", { data: "two\n", delay: "1 second" }, { data: "three\n", delay: "1 hour" }],
				},
				Stream.runCollect(Stream.take(Run.stream(command), 2)),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("999 millis");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "the second line has not arrived");
			assert.deepStrictEqual(killsOf(spawner), []);
			yield* TestClock.adjust("1 milli");
			assert.deepStrictEqual([...(yield* Fiber.join(fiber))], ["one", "two"]);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);

	it.effect("a child that ignores SIGTERM is sent SIGKILL after the kill grace, on the Clock", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: "one\ntwo\n", hang: true, trap: ["SIGTERM"] },
				Stream.runCollect(Stream.take(Run.stream(command, { killGrace: "2 seconds" }), 1)),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("1 second");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "the close waits out the grace");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
			yield* TestClock.adjust("1 second");
			assert.deepStrictEqual([...(yield* Fiber.join(fiber))], ["one"]);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);

	it.effect("a stream read to its zero exit sends no signal", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted({ stdout: "one\n" }, Stream.runDrain(Run.stream(command)));
			yield* run;
			assert.deepStrictEqual(killsOf(spawner), []);
		}),
	);
});

describe("Run.stream's timeout", () => {
	it.effect('fails "timeout" from the spawn, after the lines already read, with how the child ended', () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: "one\n", hang: true },
				drain(Run.stream(command, { timeout: "10 seconds" })),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("9 seconds");
			assert.strictEqual(fiber.pollUnsafe(), undefined);
			assert.deepStrictEqual(killsOf(spawner), []);
			yield* TestClock.adjust("1 second");
			const { seen, error } = yield* Fiber.join(fiber);
			assert.deepStrictEqual(seen, ["one"]);
			const failed = failedKind(error);
			assert.strictEqual(failed.kind, "timeout");
			assert.strictEqual(failed.signal, "SIGTERM");
			assert.strictEqual(failed.escalated, false);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
		}),
	);

	it.effect("escalates a child that ignores SIGTERM after the default grace", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ hang: true, trap: ["SIGTERM"] },
				drain(Run.stream(command, { timeout: "1 second" })),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("1 second");
			yield* TestClock.adjust(Run.KILL_GRACE);
			const failed = failedKind((yield* Fiber.join(fiber)).error);
			assert.strictEqual(failed.kind, "timeout");
			assert.strictEqual(failed.escalated, true);
			assert.strictEqual(failed.signal, "SIGKILL");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);

	it.effect('a long line that arrives after the timeout fired, while its stop waits, reports "timeout"', () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{
					hang: true,
					trap: ["SIGTERM"],
					stdout: ["one\n", { data: `${"x".repeat(64)}\n`, delay: "2 seconds" }],
				},
				drain(Run.stream(command, { timeout: "1 second", maxLineBytes: 16 })),
			);
			const fiber = yield* Effect.forkChild(run);
			yield* TestClock.adjust("1 second");
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"], "the timeout's stop has begun");
			yield* TestClock.adjust("1 second");
			assert.strictEqual(fiber.pollUnsafe(), undefined, "the long line waits for the timeout's stop");
			yield* TestClock.adjust(Run.KILL_GRACE);
			const { seen, error } = yield* Fiber.join(fiber);
			assert.deepStrictEqual(seen, ["one"]);
			const failed = failedKind(error);
			assert.strictEqual(failed.kind, "timeout");
			assert.strictEqual(failed.escalated, true);
			assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
		}),
	);

	it.effect(
		"a consumer that stops reading while the timeout's stop waits closes on that stop, with no second signal",
		() =>
			Effect.gen(function* () {
				const { spawner, run } = scripted(
					{ hang: true, trap: ["SIGTERM"], stdout: ["one\n", { data: "two\n", delay: "2 seconds" }, "three\n"] },
					Stream.runCollect(Stream.take(Run.stream(command, { timeout: "1 second" }), 2)),
				);
				const fiber = yield* Effect.forkChild(run);
				yield* TestClock.adjust("2 seconds");
				assert.strictEqual(fiber.pollUnsafe(), undefined, "the close waits for the timeout's stop");
				assert.deepStrictEqual(killsOf(spawner), ["SIGTERM"]);
				yield* TestClock.adjust(Run.KILL_GRACE);
				assert.deepStrictEqual([...(yield* Fiber.join(fiber))], ["one", "two"]);
				assert.deepStrictEqual(killsOf(spawner), ["SIGTERM", "SIGKILL"]);
			}),
	);

	it.effect("a child that exits before the deadline ends the stream with its own exit", () =>
		Effect.gen(function* () {
			const { spawner, run } = scripted(
				{ stdout: "one\n", exit: 4 },
				drain(Run.stream(command, { timeout: "1 second" })),
			);
			const failed = failedKind((yield* run).error);
			assert.strictEqual(failed.kind, "nonZero");
			yield* TestClock.adjust("5 seconds");
			assert.deepStrictEqual(killsOf(spawner), []);
		}),
	);
});

describe("Run.stream's spawn metrics", () => {
	const { isolated, series } = MetricSnapshot;
	const spawns = (exitClass: string, count: number) => ({
		attributes: { unit: "{process}", exit_class: exitClass },
		state: { count, incremental: true },
	});

	it.effect("counts a streamed child once by its exit, and an abandoned one once by how its stop ended it", () =>
		isolated(
			Effect.gen(function* () {
				yield* scripted({ stdout: "one\n", exit: 2 }, Effect.exit(Stream.runDrain(Run.stream(command)))).run;
				yield* scripted({ stdout: "one\ntwo\n", hang: true }, Stream.runDrain(Stream.take(Run.stream(command), 1))).run;
				assert.deepStrictEqual(yield* series("effected.commands.spawn.count"), [
					spawns("nonzero", 1),
					spawns("signal", 1),
				]);
			}),
		),
	);
});
