import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { SpawnFaults } from "@effected/testing";
import { Cause, Data, Effect, Exit, Fiber, Layer, Schema, Tracer } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { ChildProcess } from "effect/process";
import { TestClock } from "effect/testing";
import { ExecContext, LocalExec } from "../src/LocalExec.js";
import { OutputVeil } from "../src/OutputVeil.js";
import { CommandFailedError, CommandOutputError, Run } from "../src/Run.js";
import { ProcessLiveness, RunOnce } from "../src/RunOnce.js";
import type { ScriptResult } from "../src/ScriptedSpawner.js";
import { ScriptedSpawner } from "../src/ScriptedSpawner.js";
import { Tool } from "../src/Tool.js";
import { ToolDiscovery } from "../src/ToolDiscovery.js";

/*
 * A finalizer of the spawn's scope that dies while the scope closes puts a `Die` beside the run's failure, and core
 * elects that failure to a defect. The run's internal carriers (the signalled child, the deadline, the cap) are still
 * classified, the dying finalizer's defect stays beside the classified error, and no span exit holds the child's output.
 */

const MARK = "MARKER-FROM-THE-CHILD";
const FINALIZER_DEFECT = "finalizer defect";
const command = ChildProcess.make("tool", ["--version"]);

/** The scripted spawner, wrapped so the spawn's scope holds one more finalizer, which dies. */
const dyingFinalizer = (result: ScriptResult) =>
	SpawnFaults.dyingFinalizer(ScriptedSpawner.make(() => result).layer, { defect: FINALIZER_DEFECT });

/** Every rendering of `exit` a tracer could make, joined. */
const rendered = (exit: Exit.Exit<unknown, unknown>): string =>
	[
		inspect(exit, { depth: null, showHidden: true }),
		JSON.stringify(exit) ?? "",
		Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "",
	].join("\n");

/** The internal carriers by tag: none may leave `Run`. */
const CARRIERS = ["ChildSignaled", "DeadlineExceeded", "OutputTooLarge"];

/** Every failure value and defect in `cause`. */
const values = (cause: Cause.Cause<unknown>): ReadonlyArray<unknown> =>
	cause.reasons.flatMap((reason) =>
		Cause.isFailReason(reason) ? [reason.error] : Cause.isDieReason(reason) ? [reason.defect] : [],
	);

const tagOf = (value: unknown): unknown =>
	typeof value === "object" && value !== null && "_tag" in value ? value._tag : undefined;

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

/** The caller's classified error and the finalizer's defect beside it, and no carrier anywhere. */
const classifiedBesideTheDefect = (exit: Exit.Exit<unknown, unknown>): unknown => {
	if (!Exit.isFailure(exit)) return assert.fail("expected the run to fail");
	const found = values(exit.cause);
	assert.include(found, FINALIZER_DEFECT);
	for (const value of found) assert.notInclude(CARRIERS, tagOf(value));
	const classified = found.find((value) => value instanceof CommandFailedError || value instanceof CommandOutputError);
	if (classified === undefined) return assert.fail(`no classified error in ${inspect(found)}`);
	return classified;
};

const signaled: ScriptResult = { stdout: MARK, stderr: MARK, signal: "SIGKILL" };

describe("Run when a finalizer of the spawn's scope dies", () => {
	it.effect("a signalled child reaches the caller classified, output whole, and the span without it", () =>
		Effect.gen(function* () {
			const { exit, spanExit } = yield* record(
				"effected.commands.Run.collect",
				Run.collect(command).pipe(Effect.provide(dyingFinalizer(signaled))),
			);
			assert.notInclude(rendered(spanExit), MARK);
			const classified = classifiedBesideTheDefect(exit);
			if (!(classified instanceof CommandFailedError)) return assert.fail("expected a CommandFailedError");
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
			if (!(classified instanceof CommandOutputError)) return assert.fail("expected a CommandOutputError");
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
			if (!(classified instanceof CommandFailedError)) return assert.fail("expected a CommandFailedError");
			assert.strictEqual(classified.kind, "timeout");
		}),
	);
});

/** Runs `program` under a recording tracer and answers every span's rendered exit, by name. */
const everySpan = <A, E>(program: Effect.Effect<A, E>) =>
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
		const spans = started.map((span) => {
			if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
			return [span.name, rendered(span.status.exit)] as const;
		});
		return { exit, spans };
	});

describe("the package's other spans when a probe's or a work's run dies", () => {
	const pnpmLocal = LocalExec.layerContext(
		ExecContext.make({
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
			const tool = Tool.named("biome");
			const programs: ReadonlyArray<Effect.Effect<unknown, unknown, ToolDiscovery>> = [
				Effect.flatMap(ToolDiscovery, (service) => service.resolve(tool)),
				Effect.flatMap(ToolDiscovery, (service) => service.isAvailable(tool)),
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
				ProcessLiveness.layerFrom({ pid: 7, host: "here", isAlive: () => true }),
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
			const failed = CommandFailedError.signaled(command, { signal: "SIGKILL", stdout: MARK, stderr: MARK });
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
				assert.instanceOf(classified, CommandFailedError);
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
