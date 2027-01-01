import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpawnFaults } from "@effected/testing";
import type { Duration } from "effect";
import { Cause, Data, Deferred, Effect, Exit, Fiber, Layer, Schema, Sink, Stdio, Tracer } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";
import * as CommandError from "../src/CommandError.js";
import * as LocalExec from "../src/LocalExec.js";
import * as OutputVeil from "../src/OutputVeil.js";
import * as Run from "../src/Run.js";
import * as RunOnce from "../src/RunOnce.js";
import * as Tool from "../src/Tool.js";
import * as ToolDiscovery from "../src/ToolDiscovery.js";
import { ScriptedSpawner } from "../src/testing.js";

/*
 * A finalizer of the spawn's scope that dies while the scope closes puts a `Die` beside the run's failure, and core
 * elects that failure to a defect. The run's internal carriers (the signalled child, the deadline, the cap) are still
 * classified, the dying finalizer's defect stays beside the classified error, and no span exit holds the child's output.
 */

const MARK = "MARKER-FROM-THE-CHILD";
const FINALIZER_DEFECT = "finalizer defect";
const command = ChildProcess.make("tool", ["--version"]);

/** The scripted spawner, wrapped so the spawn's scope holds one more finalizer, which dies. */
const dyingFinalizer = (result: ScriptedSpawner.ScriptResult) =>
	SpawnFaults.dyingFinalizer(ScriptedSpawner.make(() => result).layer, { defect: FINALIZER_DEFECT });

/** Every rendering of `exit` a tracer could make, joined. */
const rendered = (exit: Exit.Exit<unknown, unknown>): string =>
	[
		inspect(exit, { depth: null, showHidden: true }),
		JSON.stringify(exit) ?? "",
		Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "",
	].join("\n");

/** The internal carriers by tag: none may leave `Run`. */
const CARRIERS = ["ChildSignaledError", "DeadlineExceededError", "OutputTooLargeError"];

/** Every failure value and defect in `cause`. */
const values = (cause: Cause.Cause<unknown>): ReadonlyArray<unknown> =>
	cause.reasons.flatMap((reason) =>
		Cause.isFailReason(reason) ? [reason.error] : Cause.isDieReason(reason) ? [reason.defect] : [],
	);

const tagOf = (value: unknown): unknown =>
	typeof value === "object" && value !== null && "_tag" in value ? value._tag : undefined;

/** A recording tracer and the spans it started. */
const recorder = () => {
	const started: Array<Tracer.NativeSpan> = [];
	const tracer = Tracer.make({
		span: (options) => {
			const span = new Tracer.NativeSpan(options);
			started.push(span);
			return span;
		},
	});
	return { started, tracer };
};

/** Runs `program` under a recording tracer: its exit, and the exit of the span named `name`. */
const record = <A, E>(name: string, program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const { started, tracer } = recorder();
		const exit = yield* Effect.exit(program.pipe(Effect.withTracer(tracer)));
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { exit, spanExit: span.status.exit };
	});

/** The caller's classified error and the finalizer's defect beside it, and no carrier anywhere. */
const classifiedBesideTheDefect = (exit: Exit.Exit<unknown, unknown>): unknown => {
	if (!Exit.isFailure(exit)) return assert.fail("expected the run to fail");
	const found = values(exit.cause);
	assert.include(found, FINALIZER_DEFECT);
	for (const value of found) assert.notInclude(CARRIERS, tagOf(value));
	const classified = found.find(
		(value) => value instanceof CommandError.CommandFailedError || value instanceof CommandError.CommandOutputError,
	);
	if (classified === undefined) return assert.fail(`no classified error in ${inspect(found)}`);
	return classified;
};

const signaled: ScriptedSpawner.ScriptResult = { stdout: MARK, stderr: MARK, signal: "SIGKILL" };

describe("Run when a finalizer of the spawn's scope dies", () => {
	it.effect("a signalled child reaches the caller classified, output whole, and the span without it", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"effected.commands.Run.collect",
				Run.collect(command).pipe(Effect.provide(dyingFinalizer(signaled))),
			);
			assert.notInclude(rendered(spanExit), MARK);
			const classified = classifiedBesideTheDefect(exit);
			if (!(classified instanceof CommandError.CommandFailedError)) return assert.fail("expected a CommandFailedError");
			assert.strictEqual(classified.kind, "signaled");
			assert.strictEqual(classified.stdout, MARK);
			// The span's exit holds the same reasons, the classified error as its stand-in.
			if (!Exit.isFailure(spanExit)) return assert.fail("expected the span to end as a failure");
			assert.include(values(spanExit.cause), FINALIZER_DEFECT);
			for (const value of values(spanExit.cause)) assert.notInclude(CARRIERS, tagOf(value));
		}),
	);

	it.effect("every member that collects keeps the output out of its span", () =>
		Effect.gen(function* () {
			const members: ReadonlyArray<
				readonly [string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>]
			> = [
				["effected.commands.Run.text", Run.text(command)],
				["effected.commands.Run.lines", Run.lines(command)],
				["effected.commands.Run.bytes", Run.bytes(command)],
				["effected.commands.Run.exitCode", Run.exitCode(command)],
				["effected.commands.Run.succeeds", Run.succeeds(command)],
				["effected.commands.Run.json", Run.json(command, Schema.Unknown)],
				["effected.commands.Run.jsonLine", Run.jsonLine(command, Schema.Unknown)],
			];
			for (const [name, program] of members) {
				const { exit, spanExit } = yield* record(name, program.pipe(Effect.provide(dyingFinalizer(signaled))));
				assert.notInclude(rendered(spanExit), MARK, name);
				classifiedBesideTheDefect(exit);
			}
		}),
	);

	it.effect("the cap reaches the caller as a tooLarge CommandOutputError beside the defect", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"effected.commands.Run.collect",
				Run.collect(command, { maxOutputBytes: 8 }).pipe(
					Effect.provide(dyingFinalizer({ stdout: `${MARK}${MARK}`, exit: 0 })),
				),
			);
			assert.notInclude(rendered(spanExit), MARK);
			const classified = classifiedBesideTheDefect(exit);
			if (!(classified instanceof CommandError.CommandOutputError)) return assert.fail("expected a CommandOutputError");
			assert.strictEqual(classified.kind, "tooLarge");
		}),
	);

	it.effect("the deadline reaches the caller as a timeout CommandFailedError beside the defect", () =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(
				record(
					"effected.commands.Run.collect",
					Run.collect(command, { timeout: "1 second", killGrace: "1 second" }).pipe(
						Effect.provide(dyingFinalizer({ hang: true, stdout: MARK, stderr: MARK })),
					),
				),
			);
			yield* TestClock.adjust("5 seconds");
			const { exit, spanExit } = yield* Fiber.join(fiber);
			assert.notInclude(rendered(spanExit), MARK);
			const classified = classifiedBesideTheDefect(exit);
			if (!(classified instanceof CommandError.CommandFailedError)) return assert.fail("expected a CommandFailedError");
			assert.strictEqual(classified.kind, "timeout");
		}),
	);
});

/** Runs `program` under a recording tracer and answers every span's rendered exit, by name. */
const everySpan = <A, E>(program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const { started, tracer } = recorder();
		const exit = yield* Effect.exit(program.pipe(Effect.withTracer(tracer)));
		const spans = started.map((span) => {
			if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
			return [span.name, rendered(span.status.exit)] as const;
		});
		return { exit, spans };
	});

describe("the package's other spans when a probe's or a work's run dies", () => {
	const pnpmLocal = LocalExec.layerFromContext(
		LocalExec.ExecContext.make({
			label: "pnpm",
			prefix: ["pnpm", "exec"],
			dlxPrefix: ["pnpm", "dlx"],
			scriptPrefix: ["pnpm", "run"],
			directory: "/repo",
		}),
	);
	const discovery = ToolDiscovery.layer.pipe(Layer.provide(Layer.mergeAll(dyingFinalizer(signaled), pnpmLocal)));

	it.effect("ToolDiscovery.resolve and isAvailable", () =>
		Effect.gen(function* () {
			const tool = Tool.make("biome");
			const programs: ReadonlyArray<Effect.Effect<unknown, unknown, ToolDiscovery.ToolDiscovery>> = [
				Effect.flatMap(ToolDiscovery.ToolDiscovery, (service) => service.resolve(tool)),
				Effect.flatMap(ToolDiscovery.ToolDiscovery, (service) => service.isAvailable(tool)),
			];
			for (const program of programs) {
				const { exit, spans } = yield* everySpan(program.pipe(Effect.provide(discovery)));
				assert.isTrue(Exit.isFailure(exit));
				assert.isAbove(spans.length, 1);
				for (const [name, text] of spans) assert.notInclude(text, MARK, name);
			}
		}),
	);

	it.effect("RunOnce.run", () =>
		Effect.gen(function* () {
			const once = Layer.mergeAll(
				MemoryFileSystem.layer,
				RunOnce.layerLiveness({ pid: 7, host: "here", isAlive: () => true }),
				dyingFinalizer(signaled),
			);
			const { exit, spans } = yield* everySpan(
				RunOnce.run({ key: "k", dir: "/locks" }, Run.collect(command)).pipe(Effect.provide(once)),
			);
			assert.isTrue(Exit.isFailure(exit));
			assert.isTrue(spans.some(([name]) => name === "effected.commands.RunOnce.run"));
			for (const [name, text] of spans) assert.notInclude(text, MARK, name);
		}),
	);
});

describe("OutputVeil over a defect", () => {
	it.effect("a defect the stand-in recognises reaches the span as its stand-in and the caller whole", () =>
		Effect.gen(function* () {
			const failed = CommandError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });
			const program = Effect.die(failed).pipe(OutputVeil.veil(), Effect.withSpan("Own.die"), OutputVeil.unveil);
			const { exit, spanExit } = yield* record("Own.die", program);
			assert.notInclude(rendered(spanExit), MARK);
			if (!Exit.isFailure(exit)) return assert.fail("expected a defect");
			assert.strictEqual(values(exit.cause)[0], failed);
			assert.isTrue(Cause.hasDies(exit.cause));
		}),
	);

	it.effect(
		"a caller's own span: the mapError never runs, and only a stand-in that falls back to commandStandIn holds",
		() =>
			Effect.gen(function* () {
				class LintError extends Data.TaggedError("LintError")<{ readonly cause?: unknown }> {}
				const ownSpan = (fallback: (error: unknown) => unknown) =>
					OutputVeil.unveiled(
						Effect.fn("Lint.run")(
							function* () {
								return yield* Run.collect(command).pipe(Effect.mapError((cause) => new LintError({ cause })));
							},
							OutputVeil.veil((error) =>
								error instanceof LintError
									? new LintError({ cause: OutputVeil.commandStandIn(error.cause) })
									: fallback(error),
							),
						),
					)().pipe(Effect.provide(dyingFinalizer(signaled)));
				// The hazard: the command error arrives as a defect, so no LintError is built and its stand-in never runs.
				const unguarded = yield* record(
					"Lint.run",
					ownSpan((error) => error),
				);
				assert.include(rendered(unguarded.spanExit), MARK);
				const guarded = yield* record("Lint.run", ownSpan(OutputVeil.commandStandIn));
				assert.notInclude(rendered(guarded.spanExit), MARK);
				const classified = classifiedBesideTheDefect(guarded.exit);
				assert.instanceOf(classified, CommandError.CommandFailedError);
			}),
	);

	it.effect("a foreign defect passes the veil as it is", () =>
		Effect.gen(function* () {
			const foreign = new Error("not a command error");
			const program = Effect.die(foreign).pipe(OutputVeil.veil(), Effect.withSpan("Own.foreign"), OutputVeil.unveil);
			const { exit, spanExit } = yield* record("Own.foreign", program);
			if (!Exit.isFailure(spanExit) || !Exit.isFailure(exit)) return assert.fail("expected a defect");
			assert.strictEqual(values(spanExit.cause)[0], foreign);
			assert.strictEqual(values(exit.cause)[0], foreign);
		}),
	);

	it.effect("an interruption passes the veil as an interruption", () =>
		Effect.gen(function* () {
			const program = Effect.interrupt.pipe(OutputVeil.veil(), Effect.withSpan("Own.interrupt"), OutputVeil.unveil);
			const { exit } = yield* record("Own.interrupt", program);
			assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
		}),
	);
});

/*
 * The same dying finalizer, with an interruption of the caller pending while the spawn's scope closes. Core then runs no
 * recovery handler of an interruptible region: it pops every failure continuation, drops the `Fail` reasons, keeps the
 * `Die` reasons and adds the interruption. `Run` classifies and veils in an uninterruptible region, so the span ends with
 * the classified stand-in; the unveil outside the span is skipped, so the caller receives the stand-in too, and neither
 * holds the child's output.
 */

/** `spawner`, wrapped so the spawn's scope holds one more finalizer, which runs `before` and does not die. */
const gatedClose = (
	spawner: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
	before: Effect.Effect<void>,
): Layer.Layer<ChildProcessSpawner.ChildProcessSpawner> =>
	Layer.effect(
		ChildProcessSpawner.ChildProcessSpawner,
		Effect.map(ChildProcessSpawner.ChildProcessSpawner, (inner) =>
			ChildProcessSpawner.make((spawned) =>
				Effect.andThen(
					Effect.addFinalizer(() => before),
					inner.spawn(spawned),
				),
			),
		),
	).pipe(Layer.provide(spawner));

interface Interrupted {
	/** Whether the gated finalizer also dies. */
	readonly dies: boolean;
	/** How far to move the `TestClock` before the scope closes, for a deadline. */
	readonly advance?: Duration.Input;
}

/**
 * Runs `program` over a scripted child, holds the spawn's scope closing at a gate, interrupts the caller there, and
 * answers what the caller and the span named `name` ended with. No clock is read: the gate is a `Deferred` pair.
 */
const interruptedWhileClosing = <A, E>(
	name: string,
	program: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>,
	result: ScriptedSpawner.ScriptResult,
	options: Interrupted,
) =>
	Effect.gen(function* () {
		const closing = yield* Deferred.make<void>();
		const release = yield* Deferred.make<void>();
		const gate = Effect.andThen(Deferred.succeed(closing, undefined), Deferred.await(release));
		const scripted = ScriptedSpawner.make(() => result).layer;
		const layer = options.dies
			? SpawnFaults.dyingFinalizer(scripted, { defect: FINALIZER_DEFECT, before: gate })
			: gatedClose(scripted, gate);
		const { started, tracer } = recorder();
		const fiber = yield* Effect.forkChild(program.pipe(Effect.provide(layer), Effect.withTracer(tracer)));
		if (options.advance !== undefined) yield* TestClock.adjust(options.advance);
		yield* Deferred.await(closing);
		fiber.interruptUnsafe();
		yield* Deferred.succeed(release, undefined);
		const exit = yield* Fiber.await(fiber);
		const span = started.find((candidate) => candidate.name === name);
		if (span === undefined) return assert.fail(`no ${name} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
		return { exit, spanExit: span.status.exit };
	});

/** The reasons of `exit` by kind, in order: `Fail`, `Die` or `Interrupt`. */
const kinds = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> =>
	Exit.isFailure(exit) ? exit.cause.reasons.map((reason) => reason._tag) : [];

/**
 * Under the three conditions: the classified stand-in, of `tag` and `kind`, beside the finalizer's defect and the
 * interruption, with no captured stream and no carrier, in `exit`.
 */
const standInBesideTheInterruption = (exit: Exit.Exit<unknown, unknown>, tag: string, kind: string, label: string) => {
	assert.notInclude(rendered(exit), MARK, label);
	if (!Exit.isFailure(exit)) return assert.fail(`${label}: expected a failure`);
	assert.isTrue(Cause.hasInterrupts(exit.cause), `${label}: no interruption`);
	const found = values(exit.cause);
	assert.include(found, FINALIZER_DEFECT, label);
	for (const value of found) assert.notInclude(CARRIERS, tagOf(value), label);
	const classified = found.find(
		(value) => value instanceof CommandError.CommandFailedError || value instanceof CommandError.CommandOutputError,
	);
	if (classified === undefined) return assert.fail(`${label}: no classified error in ${inspect(found)}`);
	assert.strictEqual(classified._tag, tag, label);
	assert.strictEqual(classified.kind, kind, label);
	assert.isUndefined(classified.stdout, label);
	assert.isUndefined(classified.stderr, label);
};

const quietStdio = Stdio.layerTest({ stdout: () => Sink.drain, stderr: () => Sink.drain });

/** The members that answer how the child ended and never fail for what it printed. */
const EXIT_ONLY = ["effected.commands.Run.exitCode", "effected.commands.Run.succeeds"];

/** Every member that drains a child, by span name, built over `options`. */
const drainingMembers = (
	options: Run.Options | undefined,
): ReadonlyArray<readonly [string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>]> => [
	["effected.commands.Run.collect", Run.collect(command, options)],
	["effected.commands.Run.collectTee", Run.collectTee(command, options).pipe(Effect.provide(quietStdio))],
	["effected.commands.Run.text", Run.text(command, options)],
	["effected.commands.Run.lines", Run.lines(command, options)],
	["effected.commands.Run.bytes", Run.bytes(command, options)],
	["effected.commands.Run.exitCode", Run.exitCode(command, options)],
	["effected.commands.Run.succeeds", Run.succeeds(command, options)],
	["effected.commands.Run.json", Run.json(command, Schema.Unknown, options)],
	["effected.commands.Run.jsonLine", Run.jsonLine(command, Schema.Unknown, options)],
];

/** Each carrier: the run options and child that produce it, what it classifies to, and any clock to move. */
const carriers: ReadonlyArray<{
	readonly carrier: string;
	readonly options: Run.Options | undefined;
	readonly result: ScriptedSpawner.ScriptResult;
	readonly tag: string;
	readonly kind: string;
	readonly advance?: Duration.Input;
}> = [
	{ carrier: "ChildSignaledError", options: undefined, result: signaled, tag: "CommandFailedError", kind: "signaled" },
	{
		carrier: "OutputTooLargeError",
		options: { maxOutputBytes: 8 },
		result: { stdout: `${MARK}${MARK}`, exit: 0 },
		tag: "CommandOutputError",
		kind: "tooLarge",
	},
	{
		carrier: "DeadlineExceededError",
		options: { timeout: "1 second", killGrace: "1 second" },
		result: { hang: true, stdout: MARK, stderr: MARK },
		tag: "CommandFailedError",
		kind: "timeout",
		advance: "5 seconds",
	},
];

describe("Run when a finalizer dies while an interruption of the caller is pending", () => {
	for (const { carrier, options, result, tag, kind, advance } of carriers) {
		it.effect(`${carrier}: every draining member's span and caller get the classified stand-in, no output`, () =>
			Effect.gen(function* () {
				for (const [name, program] of drainingMembers(options)) {
					if (kind === "tooLarge" && EXIT_ONLY.includes(name)) continue;
					const { exit, spanExit } = yield* interruptedWhileClosing(name, program, result, {
						dies: true,
						...(advance === undefined ? {} : { advance }),
					});
					standInBesideTheInterruption(spanExit, tag, kind, `${name} span`);
					standInBesideTheInterruption(exit, tag, kind, `${name} caller`);
				}
			}),
		);
	}

	it.effect("the caller's cause reads Die, Die, Interrupt", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* interruptedWhileClosing(
				"effected.commands.Run.collect",
				Run.collect(command),
				signaled,
				{
					dies: true,
				},
			);
			assert.deepStrictEqual(kinds(exit), ["Die", "Die", "Interrupt"]);
			assert.deepStrictEqual(kinds(spanExit), ["Die", "Die", "Interrupt"]);
		}),
	);

	it.effect("control: with no finalizer defect the span keeps the stand-in and the caller the interruption alone", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* interruptedWhileClosing(
				"effected.commands.Run.collect",
				Run.collect(command),
				signaled,
				{
					dies: false,
				},
			);
			// The veil ran, so the span reads why the run failed; the unveil was skipped, which drops the typed failure.
			assert.deepStrictEqual(kinds(spanExit), ["Fail", "Interrupt"]);
			const standIn = Exit.isFailure(spanExit) ? values(spanExit.cause)[0] : undefined;
			if (!(standIn instanceof CommandError.CommandFailedError))
				return assert.fail("expected the stand-in in the span");
			assert.strictEqual(standIn.kind, "signaled");
			assert.isUndefined(standIn.stdout);
			assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
			assert.notInclude(rendered(exit), MARK);
			assert.notInclude(rendered(spanExit), MARK);
		}),
	);

	it.effect("an interruption that ends a running child: the run never fails, span and caller end interrupted", () =>
		Effect.gen(function* () {
			const { started, tracer } = recorder();
			const scripted = ScriptedSpawner.make(() => ({ stdout: MARK, stderr: MARK, hang: true }));
			const fiber = yield* Effect.forkChild(
				Run.collect(command).pipe(Effect.provide(scripted.layer), Effect.withTracer(tracer)),
			);
			while (scripted.spawns.length === 0) yield* Effect.yieldNow;
			const exit = yield* Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber)));
			const span = started.find((candidate) => candidate.name === "effected.commands.Run.collect");
			if (span?.status._tag !== "Ended") return assert.fail("the span did not end");
			assert.deepStrictEqual(kinds(span.status.exit), ["Interrupt"]);
			assert.deepStrictEqual(kinds(exit), ["Interrupt"]);
			assert.notInclude(rendered(span.status.exit), MARK);
			assert.notInclude(rendered(exit), MARK);
		}),
	);

	it.effect("an interruption after the run returned its defect leaves the real error beside the Interrupt", () =>
		Effect.gen(function* () {
			const run = (map: boolean) =>
				Effect.gen(function* () {
					const reached = yield* Deferred.make<void>();
					const release = yield* Deferred.make<void>();
					const gate = Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(release));
					const failing = Run.collect(command).pipe(Effect.provide(dyingFinalizer(signaled)), Effect.ensuring(gate));
					const fiber = yield* Effect.forkChild(
						map
							? OutputVeil.catchCauseAlways(failing, (cause) => Effect.failCause(OutputVeil.commandStandInCause(cause)))
							: failing,
					);
					yield* Deferred.await(reached);
					fiber.interruptUnsafe();
					yield* Deferred.succeed(release, undefined);
					return yield* Fiber.await(fiber);
				});
			// The caller's own finalizer was running when the interruption arrived: the un-veiling was already done.
			const unmapped = yield* run(false);
			assert.deepStrictEqual(kinds(unmapped), ["Die", "Die", "Interrupt"]);
			assert.include(rendered(unmapped), MARK);
			const mapped = yield* run(true);
			assert.deepStrictEqual(kinds(mapped), ["Die", "Die", "Interrupt"]);
			assert.notInclude(rendered(mapped), MARK);
		}),
	);

	it.effect("ToolDiscovery.resolve and RunOnce.run keep the output out of every span and the caller", () =>
		Effect.gen(function* () {
			const pnpmLocal = LocalExec.layerFromContext(
				LocalExec.ExecContext.make({
					label: "pnpm",
					prefix: ["pnpm", "exec"],
					dlxPrefix: ["pnpm", "dlx"],
					scriptPrefix: ["pnpm", "run"],
					directory: "/repo",
				}),
			);
			const liveness = RunOnce.layerLiveness({ pid: 7, host: "here", isAlive: () => true });
			const programs: ReadonlyArray<
				readonly [string, Effect.Effect<unknown, unknown, ChildProcessSpawner.ChildProcessSpawner>]
			> = [
				[
					"effected.commands.ToolDiscovery.resolve",
					Effect.flatMap(ToolDiscovery.ToolDiscovery, (service) => service.resolve(Tool.make("biome"))).pipe(
						Effect.provide(ToolDiscovery.layer.pipe(Layer.provide(pnpmLocal))),
					),
				],
				[
					"effected.commands.RunOnce.run",
					RunOnce.run({ key: "k", dir: "/locks" }, Run.collect(command)).pipe(
						Effect.provide(Layer.mergeAll(MemoryFileSystem.layer, liveness)),
					),
				],
			];
			for (const [name, program] of programs) {
				const { exit, spanExit } = yield* interruptedWhileClosing(name, program, signaled, { dies: true });
				assert.notInclude(rendered(spanExit), MARK, `${name} span`);
				assert.notInclude(rendered(exit), MARK, `${name} caller`);
				assert.isTrue(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause), name);
			}
		}),
	);
});

describe("OutputVeil.commandStandInCause", () => {
	it.effect(
		"maps every Fail and Die through commandStandIn, keeping kinds and annotations, and leaves interrupts",
		() =>
			Effect.gen(function* () {
				const failed = CommandError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });
				const tooLarge = CommandError.CommandOutputError.make({ kind: "tooLarge", command: "tool", stdout: MARK });
				const foreign = new Error("not a command error");
				// Each reason as the runtime annotates it, in one cause.
				const reasons: Array<Cause.Reason<unknown>> = [];
				for (const failing of [Effect.fail(failed), Effect.die(tooLarge), Effect.die(foreign), Effect.interrupt]) {
					const one = yield* Effect.exit(failing.pipe(Effect.withSpan("Own.reason")));
					if (Exit.isFailure(one)) reasons.push(...one.cause.reasons);
				}
				const exit = Exit.failCause(Cause.fromReasons(reasons));
				if (!Exit.isFailure(exit)) return assert.fail("expected a failure");
				assert.isAbove(exit.cause.reasons[0]?.annotations.size ?? 0, 0);
				const mapped = OutputVeil.commandStandInCause(exit.cause);
				assert.notInclude(rendered(Exit.failCause(mapped)), MARK);
				assert.deepStrictEqual(
					mapped.reasons.map((reason) => reason._tag),
					exit.cause.reasons.map((reason) => reason._tag),
				);
				assert.deepStrictEqual(
					mapped.reasons.map((reason) => [...reason.annotations.keys()]),
					exit.cause.reasons.map((reason) => [...reason.annotations.keys()]),
				);
				const found = values(mapped);
				const signaledStandIn = found.find((value) => value instanceof CommandError.CommandFailedError);
				if (!(signaledStandIn instanceof CommandError.CommandFailedError))
					return assert.fail("no CommandFailedError stand-in");
				assert.strictEqual(signaledStandIn.kind, "signaled");
				assert.strictEqual(signaledStandIn.signal, "SIGKILL");
				assert.include(found, foreign);
				assert.isTrue(Cause.hasInterrupts(mapped));
			}),
	);

	it("answers the same cause when nothing in it holds output", () => {
		const cause = Cause.die(new Error("not a command error"));
		assert.strictEqual(OutputVeil.commandStandInCause(cause), cause);
	});
});
