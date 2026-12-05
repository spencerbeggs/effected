import { assert, describe, it } from "@effect/vitest";
import type { LogLevel } from "effect";
import {
	Cause,
	ConfigProvider,
	Console,
	Context,
	Deferred,
	Effect,
	Exit,
	Fiber,
	Layer,
	Logger,
	Runtime,
	Schema,
	Stdio,
	Tracer,
} from "effect";
import type { CliEnvOptions } from "../src/CliEnv.js";
import { CliExit } from "../src/CliExit.js";
import { CliRuntime } from "../src/CliRuntime.js";
import { inertTerminal } from "./helpers/inertTerminal.js";

/** One span the capturing tracer saw end. */
interface Ended {
	readonly name: string;
	readonly sampled: boolean;
	readonly failed: boolean;
}

/**
 * A telemetry layer as an application would write one: a tracer, and a finalizer standing in for the exporter's
 * flush, which records how many spans had ended when it ran.
 */
const telemetryDouble = (events: Array<string> = []) => {
	const spans: Array<Ended> = [];
	const flushes: Array<number> = [];
	const tracer = Tracer.make({
		span: (options) => {
			const span = new Tracer.NativeSpan(options);
			const end = span.end.bind(span);
			span.end = (endTime, exit) => {
				end(endTime, exit);
				spans.push({ name: span.name, sampled: span.sampled, failed: exit._tag === "Failure" });
			};
			return span;
		},
	});
	const layer = Layer.mergeAll(
		Layer.succeed(Tracer.Tracer, tracer),
		Layer.effectDiscard(
			Effect.addFinalizer(() =>
				Effect.sync(() => {
					flushes.push(spans.length);
					events.push("telemetry flushed");
				}),
			),
		),
	);
	return { layer, spans, flushes };
};

const capturing = () => {
	const out: Array<string> = [];
	const err: Array<string> = [];
	const double: Console.Console = Object.assign(Object.create(console) as Console.Console, {
		log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
		error: (...args: ReadonlyArray<unknown>) => err.push(args.map(String).join(" ")),
	});
	return { double, out, err };
};

const codeOf = <A>(exit: Exit.Exit<A, unknown>): number | undefined =>
	Exit.isFailure(exit) ? Runtime.getErrorExitCode(Cause.squash(exit.cause)) : undefined;

/** Run `main` over a capturing console and an environment of `vars`; what was written, and the exit. */
const runMain = <A, E>(
	program: Effect.Effect<A, E>,
	options: {
		readonly telemetry?: Layer.Layer<never, unknown>;
		readonly exitCode?: number;
		readonly exitCodes?: Readonly<Record<string, number>>;
	},
	vars: Record<string, string> = {},
) =>
	Effect.gen(function* () {
		const { double, out, err } = capturing();
		const exit = yield* CliRuntime.main(program, { platform: Layer.empty, ...options }).pipe(
			Effect.exit,
			Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(vars)),
			Effect.provideService(Console.Console, double),
		);
		return { out, err, exit };
	});

/** The platform `env` needs: a piped `Stdio` and a `Terminal` that never reads. */
const envPlatform = Layer.mergeAll(
	Stdio.layerTest({ stdinIsTerminal: Effect.succeed(false), stdoutIsTerminal: Effect.succeed(false) }),
	inertTerminal(),
);

/** Run `main` with `env` over the test platform. */
const runWithEnv = <A, E>(
	program: Effect.Effect<A, E>,
	env: Omit<CliEnvOptions, "log">,
	telemetry: Layer.Layer<never, unknown>,
	vars: Record<string, string> = {},
) =>
	Effect.gen(function* () {
		const { double, out, err } = capturing();
		const exit = yield* CliRuntime.main(program, { platform: envPlatform, env, telemetry }).pipe(
			Effect.exit,
			Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown(vars)),
			Effect.provideService(Console.Console, double),
		);
		return { out, err, exit };
	});

class Boom extends Schema.TaggedError<Boom>()("Boom", { message: Schema.String }) {}

/** A span at `level`, beside the Info span every level test also opens as its control. */
const leveled = (level: LogLevel.LogLevel) =>
	Effect.void.pipe(
		Effect.withSpan("app.detail", { level }),
		Effect.andThen(Effect.void.pipe(Effect.withSpan("app.step", { level: "Info" }))),
	);

describe("CliRuntime.main telemetry", () => {
	it.effect("a succeeding program's span reaches the tracer, and the layer is released before main returns", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { exit, err } = yield* runMain(Effect.void.pipe(Effect.withSpan("app.run")), {
				telemetry: telemetry.layer,
			});
			assert.isTrue(Exit.isSuccess(exit));
			assert.deepStrictEqual(err, []);
			assert.deepStrictEqual(telemetry.spans, [{ name: "app.run", sampled: true, failed: false }]);
			// The flush ran once, after the program's span had ended: nothing it would export was still open.
			assert.deepStrictEqual(telemetry.flushes, [1]);
		}),
	);

	it.effect("a failing program's span is captured as failed, flushed, and the report and code are unchanged", () =>
		Effect.gen(function* () {
			const program = Effect.fail(Boom.make({ message: "the store is gone" })).pipe(Effect.withSpan("app.fail"));
			const plain = yield* runMain(program, { exitCodes: { Boom: 4 } });
			const telemetry = telemetryDouble();
			const traced = yield* runMain(program, { exitCodes: { Boom: 4 }, telemetry: telemetry.layer });
			assert.strictEqual(codeOf(plain.exit), 4, "control: the code without telemetry");
			assert.strictEqual(codeOf(traced.exit), 4);
			assert.isAbove(plain.err.length, 0, "control: the failure is reported");
			assert.deepStrictEqual(traced.err, plain.err);
			assert.deepStrictEqual(traced.out, plain.out);
			if (Exit.isFailure(traced.exit)) {
				assert.strictEqual(Runtime.getErrorReported(Cause.squash(traced.exit.cause)), false, "reported once");
			}
			assert.deepStrictEqual(telemetry.spans, [{ name: "app.fail", sampled: true, failed: true }]);
			assert.deepStrictEqual(telemetry.flushes, [1]);
		}),
	);

	it.effect("a program that exits through CliExit with a non-zero code releases the layer and keeps its code", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { double, err } = capturing();
			const exit = yield* CliRuntime.main(CliExit.set(3).pipe(Effect.withSpan("app.findings")), {
				platform: Layer.empty,
				telemetry: telemetry.layer,
			}).pipe(Effect.exit, Effect.provideService(Console.Console, double));
			assert.strictEqual(codeOf(exit), 3);
			assert.deepStrictEqual(err, []);
			assert.deepStrictEqual(telemetry.spans, [{ name: "app.findings", sampled: true, failed: false }]);
			assert.deepStrictEqual(telemetry.flushes, [1]);
		}),
	);

	it.effect("a telemetry layer that adds a logger merges with the CLI's logger instead of replacing it", () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			const extra = Logger.make(({ message }) => {
				seen.push(String(Array.isArray(message) ? message.join(" ") : message));
			});
			const telemetry = Layer.mergeAll(telemetryDouble().layer, Logger.layer([extra], { mergeWithExisting: true }));
			const program = Effect.logWarning("careful now");
			const plain = yield* runMain(program, {});
			const traced = yield* runMain(program, { telemetry });
			assert.isAbove(plain.err.length, 0, "control: the CLI's logger writes the warning");
			assert.deepStrictEqual(traced.err, plain.err, "the CLI's own warning line still appears");
			assert.deepStrictEqual(seen, ["careful now"], "and the telemetry logger saw it too");
		}),
	);

	it.effect("the failure report is written inside the telemetry layer, before its release", () =>
		Effect.gen(function* () {
			const events: Array<string> = [];
			const extra = Logger.make(({ message }) => {
				events.push(`logged ${String(Array.isArray(message) ? message.join(" ") : message)}`);
			});
			const telemetry = Layer.mergeAll(
				telemetryDouble(events).layer,
				Logger.layer([extra], { mergeWithExisting: true }),
			);
			const { err } = yield* runMain(Effect.fail(new Error("boom")), { telemetry });
			assert.deepStrictEqual(err, ["[FAIL] Error: boom"]);
			// The report reaches a logger the telemetry layer added, and the layer's release comes after it.
			assert.deepStrictEqual(events, ["logged [FAIL] Error: boom", "telemetry flushed"]);
		}),
	);

	it.effect("the platform is built once, under the telemetry layer and the program alike, and released after it", () =>
		Effect.gen(function* () {
			class Platform extends Context.Service<Platform, { readonly builds: number }>()("test/Platform") {}
			const events: Array<string> = [];
			let builds = 0;
			const platform = Layer.effect(
				Platform,
				Effect.acquireRelease(
					Effect.sync(() => {
						builds += 1;
						return { builds };
					}),
					() => Effect.sync(() => events.push("platform released")),
				),
			);
			const telemetry = telemetryDouble(events);
			// The telemetry layer reads the platform, as an exporter reads an HttpClient.
			const needsPlatform = Layer.mergeAll(telemetry.layer, Layer.effectDiscard(Effect.service(Platform)));
			const { double } = capturing();
			const exit = yield* CliRuntime.main(
				Effect.gen(function* () {
					return (yield* Platform).builds;
				}),
				{ platform, telemetry: needsPlatform },
			).pipe(Effect.exit, Effect.provideService(Console.Console, double));
			assert.isTrue(Exit.isSuccess(exit));
			assert.strictEqual(builds, 1, "one build of the platform serves the telemetry layer and the program");
			assert.deepStrictEqual(events, ["telemetry flushed", "platform released"]);
		}),
	);

	it.effect("a telemetry layer whose build fails with a typed error is rendered, and exitCodes by tag applies", () =>
		Effect.gen(function* () {
			let ran = false;
			const program = Effect.sync(() => {
				ran = true;
			});
			const broken = Layer.effectDiscard(Effect.fail(Boom.make({ message: "the collector refused" })));
			const plain = yield* runMain(Effect.fail(Boom.make({ message: "the collector refused" })), {
				exitCodes: { Boom: 4 },
			});
			const { out, err, exit } = yield* runMain(program, { telemetry: broken, exitCodes: { Boom: 4 }, exitCode: 3 });
			assert.strictEqual(codeOf(exit), 4, "the tag's code, not the fallback");
			assert.isAbove(plain.err.length, 0, "control: a program failing with it is reported");
			assert.deepStrictEqual(err, plain.err, "rendered as the same failure from a program would be");
			assert.deepStrictEqual(out, []);
			assert.isFalse(ran);
		}),
	);

	it.effect("the telemetry layer is released when the program is interrupted", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const started = yield* Deferred.make<void>();
			const program = Deferred.succeed(started, undefined).pipe(Effect.andThen(Effect.never));
			const { double } = capturing();
			const fiber = yield* CliRuntime.main(program, { platform: Layer.empty, telemetry: telemetry.layer }).pipe(
				Effect.provideService(Console.Console, double),
				Effect.forkChild,
			);
			yield* Deferred.await(started);
			assert.deepStrictEqual(telemetry.flushes, [], "control: not released while the program runs");
			const exit = yield* Fiber.interrupt(fiber).pipe(Effect.andThen(Fiber.await(fiber)));
			assert.isTrue(Exit.hasInterrupts(exit));
			assert.deepStrictEqual(telemetry.flushes, [0]);
		}),
	);

	it.effect("with env.log, the platform is still built once for the logger, the telemetry layer and the program", () =>
		Effect.gen(function* () {
			let builds = 0;
			const counted = Layer.effectDiscard(
				Effect.sync(() => {
					builds += 1;
				}),
			);
			const platform = Layer.mergeAll(envPlatform, counted);
			const { double } = capturing();
			const exit = yield* CliRuntime.main(Effect.void, {
				platform,
				env: { log: { level: "Info" } },
				telemetry: telemetryDouble().layer,
			}).pipe(Effect.exit, Effect.provideService(Console.Console, double));
			assert.isTrue(Exit.isSuccess(exit));
			assert.strictEqual(builds, 1);
		}),
	);

	it.effect("a telemetry layer whose build fails is reported as a program failure is, and the program never runs", () =>
		Effect.gen(function* () {
			let ran = false;
			const program = Effect.sync(() => {
				ran = true;
			});
			const broken = Layer.effectDiscard(Effect.die(new Error("exporter unreachable")));
			const { out, err, exit } = yield* runMain(program, { telemetry: broken, exitCode: 3 });
			assert.strictEqual(codeOf(exit), 3);
			assert.strictEqual(err[0], "[FAIL] Error: exporter unreachable");
			assert.deepStrictEqual(out, []);
			assert.isFalse(ran);
			if (Exit.isFailure(exit)) {
				assert.strictEqual(Runtime.getErrorReported(Cause.squash(exit.cause)), false, "never reported twice");
			}
		}),
	);

	it.effect("a platform that fails to build under a telemetry layer still renders its one line", () =>
		Effect.gen(function* () {
			class Platform extends Context.Service<Platform, { readonly name: string }>()("test/Platform") {}
			const broken = Layer.effect(Platform, Effect.fail(new Error("HOME is not set")));
			const { double, out, err } = capturing();
			const exit = yield* CliRuntime.main(Effect.service(Platform), {
				platform: broken,
				telemetry: telemetryDouble().layer,
				exitCode: 3,
			}).pipe(Effect.exit, Effect.provideService(Console.Console, double));
			assert.strictEqual(codeOf(exit), 3);
			assert.strictEqual(err[0], "[FAIL] Error: HOME is not set");
			assert.strictEqual(err.filter((line) => line.includes("HOME is not set")).length, 1, err.join("\n"));
			assert.deepStrictEqual(out, []);
		}),
	);

	it("a telemetry layer needing a service the platform lacks does not type-check", () => {
		class Http extends Context.Service<Http, { readonly fetch: string }>()("test/Http") {}
		const exporter: Layer.Layer<never, never, Http> = Layer.effectDiscard(Effect.service(Http));
		const fits = () =>
			CliRuntime.main(Effect.void, { platform: Layer.succeed(Http, { fetch: "" }), telemetry: exporter });
		// @ts-expect-error the platform does not provide the exporter's Http
		const misses = () => CliRuntime.main(Effect.void, { platform: Layer.empty, telemetry: exporter });
		assert.isFunction(fits);
		assert.isFunction(misses);
	});

	it.effect("a telemetry finalizer that fails does not change the exit", () =>
		Effect.gen(function* () {
			const dying = Layer.effectDiscard(Effect.addFinalizer(() => Effect.die(new Error("flush failed"))));
			const ok = yield* runMain(Effect.void, { telemetry: dying });
			assert.isTrue(Exit.isSuccess(ok.exit), "a successful run stays successful");
			assert.deepStrictEqual(ok.out, []);
			const failed = yield* runMain(Effect.fail(Boom.make({ message: "x" })), {
				telemetry: dying,
				exitCodes: { Boom: 4 },
			});
			assert.strictEqual(codeOf(failed.exit), 4, "a failing run keeps its own code");
		}),
	);
});

describe("CliRuntime.main trace level", () => {
	/** A telemetry layer that sets its own level, as an application may beside its exporter. */
	const atInfo = (telemetry: ReturnType<typeof telemetryDouble>) =>
		Layer.mergeAll(telemetry.layer, Layer.succeed(Tracer.MinimumTraceLevel, "Info"));

	it.effect("with no env.trace, a level the telemetry layer sets is left in force", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			yield* runMain(leveled("Debug"), { telemetry: atInfo(telemetry) });
			assert.deepStrictEqual(
				telemetry.spans.map(({ sampled }) => sampled),
				[false, true],
				"the Debug span is unsampled at the layer's Info",
			);
		}),
	);

	it.effect("env.trace beats a level the telemetry layer sets", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			yield* runWithEnv(leveled("Debug"), { trace: { level: "All" } }, atInfo(telemetry));
			assert.deepStrictEqual(
				telemetry.spans.map(({ sampled }) => sampled),
				[true, true],
			);
		}),
	);

	it.effect("an invalid env.trace.envVar value warns and leaves the ambient level", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { err } = yield* runWithEnv(leveled("Debug"), { trace: { envVar: "TOOL_TRACE" } }, atInfo(telemetry), {
				TOOL_TRACE: "bogus",
			});
			assert.lengthOf(
				err.filter((line) => line.includes("TOOL_TRACE=bogus")),
				1,
				err.join("\n"),
			);
			assert.deepStrictEqual(
				telemetry.spans.map(({ sampled }) => sampled),
				[false, true],
			);
		}),
	);

	it.effect("env.trace.level leaves a span below it unsampled", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			yield* runWithEnv(leveled("Debug"), { trace: { level: "Info" } }, telemetry.layer);
			assert.deepStrictEqual(
				telemetry.spans.map(({ name, sampled }) => ({ name, sampled })),
				[
					{ name: "app.detail", sampled: false },
					{ name: "app.step", sampled: true },
				],
			);
		}),
	);

	it.effect("the default level is All: every span is sampled", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			yield* runWithEnv(leveled("Trace"), {}, telemetry.layer);
			assert.isTrue(telemetry.spans.every((span) => span.sampled));
			assert.lengthOf(telemetry.spans, 2);
		}),
	);

	it.effect("env.trace.envVar sets the level at run time, in any spelling a log level accepts", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { err } = yield* runWithEnv(leveled("Debug"), { trace: { envVar: "TOOL_TRACE" } }, telemetry.layer, {
				TOOL_TRACE: "WARNING",
			});
			assert.deepStrictEqual(err, []);
			assert.deepStrictEqual(
				telemetry.spans.map(({ sampled }) => sampled),
				[false, false],
				"Warn leaves both the Debug and the Info span out",
			);
		}),
	);

	it.effect("an invalid env.trace.envVar value warns once and the level stays All", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { err, out } = yield* runWithEnv(leveled("Debug"), { trace: { envVar: "TOOL_TRACE" } }, telemetry.layer, {
				TOOL_TRACE: "bogus",
			});
			const warnings = err.filter((line) => line.includes("TOOL_TRACE=bogus"));
			assert.lengthOf(warnings, 1, err.join("\n"));
			assert.include(warnings[0], "is not a trace level (all|trace|debug|info|warn|warning|error|fatal|none)");
			assert.include(warnings[0], "ignoring it");
			assert.deepStrictEqual(out, []);
			assert.isTrue(telemetry.spans.every((span) => span.sampled));
			assert.lengthOf(telemetry.spans, 2);
		}),
	);

	it.effect("env.trace.level beats env.trace.envVar, which is then not read at all", () =>
		Effect.gen(function* () {
			const telemetry = telemetryDouble();
			const { err } = yield* runWithEnv(
				leveled("Debug"),
				{ trace: { level: "Info", envVar: "TOOL_TRACE" } },
				telemetry.layer,
				{ TOOL_TRACE: "bogus" },
			);
			assert.deepStrictEqual(err, [], "the invalid value is never read, so it does not warn");
			assert.deepStrictEqual(
				telemetry.spans.map(({ sampled }) => sampled),
				[false, true],
			);
		}),
	);
});
