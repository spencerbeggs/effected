import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Data, Effect, Exit, Option, Tracer } from "effect";
import { ChildProcess } from "effect/process";
import { OutputVeil } from "../src/OutputVeil.js";
import { CommandFailedError, CommandOutputError, Run } from "../src/Run.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";

/*
 * A span of the caller's own that encloses a `Run` call keeps what the child printed out of its exit under
 * `OutputVeil`, and the caller still receives the very value and error its code produced.
 */

const MARK = "CHLD-MARK";
const command = ChildProcess.make("tool", ["check"]);

/** The caller's own failure, carrying the command error and the output the way kit errors do. */
class LintError extends Data.TaggedError("LintError")<{
	readonly report?: string;
	readonly cause?: unknown;
}> {}

const withoutOutput = (error: unknown): unknown =>
	error instanceof LintError
		? new LintError(error.cause === undefined ? {} : { cause: OutputVeil.commandStandIn(error.cause) })
		: OutputVeil.commandStandIn(error);

const lint = OutputVeil.unveiled(
	Effect.fn("Lint.run")(function* () {
		const output = yield* Run.collect(command).pipe(Effect.mapError((cause) => new LintError({ cause })));
		if (!output.succeeded) return yield* new LintError({ report: output.stdout });
		return { report: output.stdout };
	}, OutputVeil.veil(withoutOutput)),
);

/** Every rendering of `exit` a tracer could make, joined: inspect with hidden fields, JSON and the pretty cause. */
const rendered = (exit: Exit.Exit<unknown, unknown>): string =>
	[
		inspect(exit, { depth: null, showHidden: true }),
		JSON.stringify(exit) ?? "",
		Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "",
	].join("\n");

/** Runs `program` under a recording tracer: its exit, and the exit of the span named `name`. */
const record = <A, E>(name: string, program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const started: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				started.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(program.pipe(Effect.withTracer(tracer)));
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { exit, spanExit: span.status.exit };
	});

const scripted = (result: Parameters<typeof ScriptedSpawner.make>[0]) => ScriptedSpawner.make(result).layer;

const failureOf = (exit: Exit.Exit<unknown, unknown>): unknown =>
	Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;

describe("OutputVeil", () => {
	it.effect("a failure carrying the output reaches the caller whole and the span as its stand-in", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"Lint.run",
				lint().pipe(Effect.provide(scripted(() => ({ stdout: MARK, stderr: MARK, exit: 1 })))),
			);
			assert.notInclude(rendered(spanExit), MARK);
			const ours = failureOf(spanExit);
			assert.instanceOf(ours, LintError);
			const theirs = failureOf(exit);
			if (!(theirs instanceof LintError)) return assert.fail("expected the caller's LintError");
			assert.strictEqual(theirs.report, MARK);
		}),
	);

	it.effect("a command error cause becomes its output-free stand-in in the span only", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"Lint.run",
				lint().pipe(Effect.provide(scripted(() => ({ stdout: MARK, stderr: MARK, signal: "SIGKILL" })))),
			);
			assert.notInclude(rendered(spanExit), MARK);
			const ours = failureOf(spanExit);
			if (!(ours instanceof LintError && ours.cause instanceof CommandFailedError)) {
				return assert.fail("expected a LintError over a command error in the span");
			}
			assert.strictEqual(ours.cause.kind, "signaled");
			assert.isUndefined(ours.cause.stdout);
			const theirs = failureOf(exit);
			if (!(theirs instanceof LintError && theirs.cause instanceof CommandFailedError)) {
				return assert.fail("expected the caller's LintError over a command error");
			}
			assert.strictEqual(theirs.cause.stderr, MARK);
			assert.strictEqual(ours.cause.message, theirs.cause.message);
		}),
	);

	it.effect("the success value is withheld from the span and is the same object for the caller", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"Lint.run",
				lint().pipe(Effect.provide(scripted(() => ({ stdout: MARK })))),
			);
			assert.isTrue(Exit.isSuccess(spanExit));
			assert.notInclude(rendered(spanExit), MARK);
			if (!Exit.isSuccess(exit)) return assert.fail("expected the caller's success");
			assert.strictEqual(exit.value.report, MARK);
		}),
	);

	it.effect("the caller's error is the very object the code failed with", () =>
		Effect.gen(function* () {
			const original = new LintError({ report: MARK });
			const veiled = OutputVeil.unveiled(
				Effect.fn("Lint.fail")(function* () {
					return yield* original;
				}, OutputVeil.veil(withoutOutput)),
			);
			const { exit, spanExit } = yield* record("Lint.fail", veiled());
			assert.strictEqual(failureOf(exit), original);
			assert.notStrictEqual(failureOf(spanExit), original);
		}),
	);

	it.effect("a failure the stand-in returns unchanged, and a defect, reach the span as they are", () =>
		Effect.gen(function* () {
			const plain = new Error("no output here");
			const failing = Effect.fail(plain).pipe(OutputVeil.veil(), Effect.withSpan("Plain.fail"), OutputVeil.unveil);
			const failed = yield* record("Plain.fail", failing);
			assert.strictEqual(failureOf(failed.spanExit), plain);
			assert.strictEqual(failureOf(failed.exit), plain);

			const dying = Effect.die(plain).pipe(OutputVeil.veil(), Effect.withSpan("Plain.die"), OutputVeil.unveil);
			const died = yield* record("Plain.die", dying);
			assert.isTrue(Exit.isFailure(died.spanExit) && Cause.hasDies(died.spanExit.cause));
		}),
	);

	it("commandStandIn drops a command error's output and passes anything else through", () => {
		const failed = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });
		const stood = OutputVeil.commandStandIn(failed);
		if (!(stood instanceof CommandFailedError)) return assert.fail("expected a CommandFailedError");
		assert.notInclude(inspect(stood, { depth: null, showHidden: true }), MARK);
		assert.strictEqual(stood.kind, "signaled");
		assert.strictEqual(stood.message, failed.message);

		const output = CommandOutputError.make({
			kind: "notJson",
			command: "tool",
			exitCode: 0,
			stderr: MARK,
			cause: MARK,
		});
		const outputStood = OutputVeil.commandStandIn(output);
		if (!(outputStood instanceof CommandOutputError)) return assert.fail("expected a CommandOutputError");
		assert.notInclude(inspect(outputStood, { depth: null, showHidden: true }), MARK);
		assert.strictEqual(outputStood.kind, "notJson");

		const other = new Error(MARK);
		assert.strictEqual(OutputVeil.commandStandIn(other), other);
	});
});
