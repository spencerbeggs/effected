import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Data, Deferred, Effect, Exit, Fiber, Option, References, Tracer } from "effect";
import { ChildProcess } from "effect/process";
import * as CommandError from "../src/CommandError.js";
import * as OutputVeil from "../src/OutputVeil.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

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
			if (!(ours instanceof LintError && ours.cause instanceof CommandError.CommandFailedError)) {
				return assert.fail("expected a LintError over a command error in the span");
			}
			assert.strictEqual(ours.cause.kind, "signaled");
			assert.isUndefined(ours.cause.stdout);
			const theirs = failureOf(exit);
			if (!(theirs instanceof LintError && theirs.cause instanceof CommandError.CommandFailedError)) {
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
		const failed = CommandError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });
		const stood = OutputVeil.commandStandIn(failed);
		if (!(stood instanceof CommandError.CommandFailedError)) return assert.fail("expected a CommandFailedError");
		assert.notInclude(inspect(stood, { depth: null, showHidden: true }), MARK);
		assert.strictEqual(stood.kind, "signaled");
		assert.strictEqual(stood.message, failed.message);

		const output = CommandError.CommandOutputError.make({
			kind: "notJson",
			command: "tool",
			exitCode: 0,
			stderr: MARK,
			cause: MARK,
		});
		const outputStood = OutputVeil.commandStandIn(output);
		if (!(outputStood instanceof CommandError.CommandOutputError)) return assert.fail("expected a CommandOutputError");
		assert.notInclude(inspect(outputStood, { depth: null, showHidden: true }), MARK);
		assert.strictEqual(outputStood.kind, "notJson");

		const other = new Error(MARK);
		assert.strictEqual(OutputVeil.commandStandIn(other), other);
	});
});

/*
 * `OutputVeil.catchCauseAlways` against the forms it is not: a plain `Effect.catchCause`, which core skips once an
 * interruption of the fiber is pending, and `Effect.onExit` / `Effect.onError`, which run but cannot replace the cause.
 * No clock is read: the interruption is staged at a `Deferred` gate.
 */

const real = CommandError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });

/** The reasons of `exit` in order, each defect named `real`, `stand-in` or `other`. */
const reasons = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> =>
	Exit.isFailure(exit)
		? exit.cause.reasons.map((reason) => {
				if (Cause.isInterruptReason(reason)) return "Interrupt";
				const value = Cause.isDieReason(reason) ? reason.defect : reason.error;
				const name = value === real ? "real" : value instanceof CommandError.CommandFailedError ? "stand-in" : "other";
				return `${reason._tag}(${name})`;
			})
		: ["Success"];

/**
 * Forks `build(gate)`, interrupts the fiber while it waits at the gate, then opens the gate. With the gate inside an
 * uninterruptible region, the interruption is pending when the work goes on.
 */
const interruptedAtGate = <A, E>(build: (gate: Effect.Effect<void>) => Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const reached = yield* Deferred.make<void>();
		const release = yield* Deferred.make<void>();
		const gate = Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(release));
		const fiber = yield* Effect.forkChild(build(gate));
		yield* Deferred.await(reached);
		fiber.interruptUnsafe();
		yield* Deferred.succeed(release, undefined);
		return yield* Fiber.await(fiber);
	});

/** Dies with the real command error once the gate opens, uninterruptibly: the shape of a failure as a scope closes. */
const diesAfter = (gate: Effect.Effect<void>) => Effect.uninterruptible(Effect.andThen(gate, Effect.die(real)));

/** A handler that maps the cause to its stand-ins and records each cause it was given. */
const mapping = () => {
	const seen: Array<ReadonlyArray<string>> = [];
	const handler = <E>(cause: Cause.Cause<E>) => {
		seen.push(reasons(Exit.failCause(cause)));
		return Effect.failCause(OutputVeil.commandStandInCause(cause));
	};
	return { seen, handler };
};

describe("OutputVeil.catchCauseAlways", () => {
	it.effect("runs under a pending interruption, where a plain catchCause is skipped", () =>
		Effect.gen(function* () {
			const plain = mapping();
			const skipped = yield* interruptedAtGate((gate) => Effect.catchCause(diesAfter(gate), plain.handler));
			assert.deepStrictEqual(plain.seen, []);
			assert.deepStrictEqual(reasons(skipped), ["Die(real)", "Interrupt"]);
			assert.include(rendered(skipped), MARK);

			const always = mapping();
			const mapped = yield* interruptedAtGate((gate) =>
				diesAfter(gate).pipe(OutputVeil.catchCauseAlways(always.handler)),
			);
			assert.deepStrictEqual(always.seen, [["Die(real)", "Interrupt"]]);
			assert.deepStrictEqual(reasons(mapped), ["Die(stand-in)", "Interrupt"]);
			assert.notInclude(rendered(mapped), MARK);
		}),
	);

	it.effect("Effect.onExit and Effect.onError run but leave the real defect in the cause", () =>
		Effect.gen(function* () {
			const observer = mapping();
			const pending = yield* interruptedAtGate((gate) =>
				Effect.onExit(diesAfter(gate), (exit) => (Exit.isFailure(exit) ? observer.handler(exit.cause) : Effect.void)),
			);
			assert.deepStrictEqual(reasons(pending), ["Die(real)", "Interrupt", "Die(stand-in)"]);
			assert.include(rendered(pending), MARK);

			const onExit = yield* Effect.exit(
				Effect.onExit(Effect.die(real), (exit) => (Exit.isFailure(exit) ? observer.handler(exit.cause) : Effect.void)),
			);
			assert.deepStrictEqual(reasons(onExit), ["Die(real)", "Die(stand-in)"]);
			const onError = yield* Effect.exit(Effect.onError(Effect.die(real), observer.handler));
			assert.deepStrictEqual(reasons(onError), ["Die(real)", "Die(stand-in)"]);
			// Each finalizer did run; it could not take the real defect out.
			assert.deepStrictEqual(observer.seen, [["Die(real)", "Interrupt"], ["Die(real)"], ["Die(real)"]]);
		}),
	);

	it.effect("recovers as catchCause does with no interruption, in both call forms", () =>
		Effect.gen(function* () {
			const piped = yield* Effect.die(real).pipe(OutputVeil.catchCauseAlways(() => Effect.succeed("recovered")));
			assert.strictEqual(piped, "recovered");
			const direct = yield* Effect.exit(OutputVeil.catchCauseAlways(Effect.fail(real), mapping().handler));
			assert.deepStrictEqual(reasons(direct), ["Fail(stand-in)"]);
			assert.strictEqual(yield* OutputVeil.catchCauseAlways(Effect.succeed(1), () => Effect.succeed(2)), 1);
		}),
	);

	it.effect("leaves the work interruptible, and the fiber ends interrupted whatever the handler returns", () =>
		Effect.gen(function* () {
			const always = mapping();
			const started = yield* Deferred.make<void>();
			const fiber = yield* Effect.forkChild(
				Effect.andThen(Deferred.succeed(started, undefined), Effect.never).pipe(
					OutputVeil.catchCauseAlways(always.handler),
				),
			);
			yield* Deferred.await(started);
			fiber.interruptUnsafe();
			assert.deepStrictEqual(reasons(yield* Fiber.await(fiber)), ["Interrupt"]);
			assert.deepStrictEqual(always.seen, [["Interrupt"]]);

			const recovered = yield* interruptedAtGate((gate) =>
				diesAfter(gate).pipe(OutputVeil.catchCauseAlways(() => Effect.succeed("recovered"))),
			);
			assert.deepStrictEqual(reasons(recovered), ["Interrupt"]);
		}),
	);
});

/*
 * When a caller's own plain `catchCause`, outside the un-veiling, can be skipped while the cause holds the real error.
 */
describe("a caller's catchCause after OutputVeil.unveil", () => {
	const unveiledDie = (work: Effect.Effect<never>) =>
		work.pipe(OutputVeil.veil(), Effect.withSpan("Own.die"), OutputVeil.unveil);

	it.effect("an interruption pending at the un-veiling skips both, and the cause holds stand-ins", () =>
		Effect.gen(function* () {
			const caller = mapping();
			const exit = yield* interruptedAtGate((gate) =>
				unveiledDie(diesAfter(gate)).pipe(Effect.catchCause(caller.handler)),
			);
			assert.deepStrictEqual(caller.seen, []);
			assert.deepStrictEqual(reasons(exit), ["Die(stand-in)", "Interrupt"]);
			assert.notInclude(rendered(exit), MARK);
		}),
	);

	it.effect("an interruption in a finalizer between the two skips the plain handler with the real error held", () =>
		Effect.gen(function* () {
			const between = (gate: Effect.Effect<void>) => unveiledDie(Effect.die(real)).pipe(Effect.ensuring(gate));

			// No mapping at all: an Interrupt beside the real error, so an interruption does not mean stand-ins.
			const unmapped = yield* interruptedAtGate(between);
			assert.deepStrictEqual(reasons(unmapped), ["Die(real)", "Interrupt"]);

			const plain = mapping();
			const skipped = yield* interruptedAtGate((gate) => between(gate).pipe(Effect.catchCause(plain.handler)));
			assert.deepStrictEqual(plain.seen, []);
			assert.deepStrictEqual(reasons(skipped), ["Die(real)", "Interrupt"]);
			assert.include(rendered(skipped), MARK);

			const always = mapping();
			const mapped = yield* interruptedAtGate((gate) =>
				between(gate).pipe(OutputVeil.catchCauseAlways(always.handler)),
			);
			assert.deepStrictEqual(always.seen, [["Die(real)", "Interrupt"]]);
			assert.deepStrictEqual(reasons(mapped), ["Die(stand-in)", "Interrupt"]);
			assert.notInclude(rendered(mapped), MARK);
		}),
	);

	it.effect("with nothing between the two, no interruption point leaves the real error unmapped", () =>
		Effect.gen(function* () {
			// The fiber yields after every `budget` operations, and the interruption lands at the `offset`th turn.
			let handled = 0;
			let unhandled = 0;
			for (const budget of [1, 2, 3]) {
				for (let offset = 0; offset < 60; offset++) {
					const caller = mapping();
					const fiber = yield* Effect.forkChild(
						unveiledDie(Effect.andThen(Effect.yieldNow, Effect.die(real))).pipe(
							Effect.catchCause(caller.handler),
							Effect.provideService(References.MaxOpsBeforeYield, budget),
						),
					);
					for (let turn = 0; turn < offset; turn++) yield* Effect.yieldNow;
					fiber.interruptUnsafe();
					const exit = yield* Fiber.await(fiber);
					assert.notInclude(rendered(exit), MARK, `budget ${budget}, offset ${offset}: ${reasons(exit).join(", ")}`);
					if (caller.seen.length === 0) unhandled++;
					else handled++;
				}
			}
			// Controls: the sweep reached interruptions that skipped the handler and ones that came after it.
			assert.isAbove(unhandled, 0);
			assert.isAbove(handled, 0);
		}),
	);
});
