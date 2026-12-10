import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Schema, Sink, Stdio, Tracer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { CommandFailedError, CommandOutputError, Run } from "../src/Run.js";
import type { ScriptResult } from "../src/ScriptedSpawner.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";

/**
 * A child's captured output never reaches what a span records. Every `Run` member is a span, and a span ends with the
 * run's exit, so an error whose `message` repeats the child's output would hand that output to an exporter before any
 * caller could catch the error. The output stays on the error's `stdout` and `stderr` fields.
 */

const OUT = "SECRET-OUT";
const ERR = "SECRET-ERR";

const command = ChildProcess.make("tool", ["--version"]);

/**
 * What an exporter writes for a span's exit, one string per rendering: the message and stack of each error core's
 * `Cause.prettyErrors` makes (what the OTLP exporter records as the status message, `exception.message` and
 * `exception.stacktrace`), and the whole `Cause.pretty` text.
 */
const rendered = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	if (Exit.isSuccess(exit)) return [];
	const errors = Cause.prettyErrors(exit.cause);
	return [...errors.flatMap((error) => [error.message, error.stack ?? ""]), Cause.pretty(exit.cause)];
};

/** Runs `program` over a scripted child and answers its failure with the rendered exit of the span named `name`. */
const spanExit = <A, E>(
	name: string,
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result: ScriptResult,
) =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const error = yield* Effect.flip(
			program.pipe(Effect.provide(ScriptedSpawner.make(() => result).layer), Effect.withTracer(tracer)),
		);
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { error, texts: rendered(span.status.exit) };
	});

const Payload = Schema.Struct({ ok: Schema.Boolean });

const quietStdio = Stdio.layerTest({ stdout: () => Sink.drain, stderr: () => Sink.drain });

const signaled: ScriptResult = { stdout: OUT, stderr: ERR, signal: "SIGKILL" };
const nonZero: ScriptResult = { stdout: OUT, stderr: ERR, exit: 3 };

const cases: ReadonlyArray<
	readonly [string, string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>, ScriptResult]
> = [
	["collect, a signal exit", "effected.commands.Run.collect", Run.collect(command), signaled],
	[
		"collectTee, a signal exit",
		"effected.commands.Run.collectTee",
		Run.collectTee(command).pipe(Effect.provide(quietStdio)),
		signaled,
	],
	["exitCode, a signal exit", "effected.commands.Run.exitCode", Run.exitCode(command), signaled],
	["text, a non-zero exit", "effected.commands.Run.text", Run.text(command), nonZero],
	["lines, a non-zero exit", "effected.commands.Run.lines", Run.lines(command), nonZero],
	["bytes, a non-zero exit", "effected.commands.Run.bytes", Run.bytes(command), nonZero],
	["json, a non-zero exit", "effected.commands.Run.json", Run.json(command, Payload), nonZero],
	// No stdout line at all, so the failure's `cause` quotes nothing either: a line that is not JSON or does not decode
	// leaves the parse or decode failure as the `cause`, whose own text can quote that line.
	[
		"jsonLine, no payload",
		"effected.commands.Run.jsonLine",
		Run.jsonLine(command, Payload),
		{ stdout: "", stderr: ERR, exit: 3 },
	],
	["jsonLine, a signal exit", "effected.commands.Run.jsonLine", Run.jsonLine(command, Payload), signaled],
];

describe("a child's output stays out of the span's exit", () => {
	for (const [label, name, program, result] of cases) {
		it.effect(`Run.${label}`, () =>
			Effect.gen(function* () {
				const { error, texts } = yield* spanExit(name, program, result);
				// The control: the span did end with the failure, and the output is still on the error's fields.
				assert.isAbove(texts.length, 0);
				assert.isTrue(texts.some((text) => text.includes('Command "tool')));
				if (!(error instanceof CommandFailedError || error instanceof CommandOutputError)) {
					return assert.fail(`expected a command error, got ${String(error)}`);
				}
				assert.strictEqual(error.stderr, ERR);
				for (const text of texts) {
					assert.notInclude(text, OUT);
					assert.notInclude(text, ERR);
				}
			}),
		);
	}
});

describe("messageWithOutput renders the tail on request", () => {
	it("a CommandFailedError adds the stderr tail to its message", () => {
		const error = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: OUT, stderr: ERR });
		assert.notInclude(error.message, ERR);
		assert.strictEqual(error.messageWithOutput(), `${error.message}:\n${ERR}`);
	});

	it("falls back to stdout when stderr is empty, and adds nothing when neither stream has text", () => {
		const quietErr = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: OUT, stderr: "  " });
		assert.strictEqual(quietErr.messageWithOutput(), `${quietErr.message}:\n${OUT}`);
		const silent = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: "", stderr: "" });
		assert.strictEqual(silent.messageWithOutput(), silent.message);
	});

	it("bounds the tail to its last 2000 characters", () => {
		const long = `${"a".repeat(500)}${"b".repeat(2000)}`;
		const error = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: "", stderr: long });
		const rendered = error.messageWithOutput();
		assert.include(rendered, "500 chars truncated from head");
		assert.isTrue(rendered.endsWith("b".repeat(2000)));
		assert.notInclude(rendered, "aaaa");
	});

	it("a CommandOutputError adds its stderr tail", () => {
		const error = CommandOutputError.make({ kind: "notJson", command: "tool", exitCode: 7, stderr: ERR });
		assert.notInclude(error.message, ERR);
		assert.include(error.message, "(exit 7)");
		assert.strictEqual(error.messageWithOutput(), `${error.message}:\n${ERR}`);
	});
});
