import { assert, describe, it, vi } from "@effect/vitest";
import { Cause, Console, Context, Deferred, Effect, Exit, Fiber, Layer, Logger, Schema, Scope, Tracer } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { HttpClient, HttpClientResponse } from "effect/http";
import { Otlp, OtlpExporter } from "effect/observability";
import { McpStdio, McpTelemetry, McpToolkit } from "../src/index.js";
import { McpHarness } from "../src/testing.js";

/** Stands in for an exporter: what the application's `flush` drains. */
class Exporter extends Context.Service<Exporter, { readonly flush: Effect.Effect<void> }>()(
	"test/McpTelemetry/Exporter",
) {}

interface DoubleState {
	builds: number;
	releases: number;
	flushes: number;
	readonly spans: Array<string>;
}

interface DoubleOptions {
	/** Log a warning while building, flushing and releasing. */
	readonly warn?: boolean;
	/** Fail the build. */
	readonly failBuild?: boolean;
	/** Signal `entered` once the build starts, then hold it until `gate` completes. */
	readonly holdBuild?: { readonly entered: Deferred.Deferred<void>; readonly gate: Deferred.Deferred<void> };
	/** Fork a fiber from the build that logs a warning, then completes `logged`. */
	readonly forkedWarning?: Deferred.Deferred<void>;
}

/** A telemetry layer double: a capturing tracer and an exporter that counts its builds, flushes and releases. */
const makeDouble = (options: DoubleOptions = {}) => {
	const state: DoubleState = { builds: 0, releases: 0, flushes: 0, spans: [] };
	const tracer = Tracer.make({
		span: (spanOptions) => {
			const span = new Tracer.NativeSpan(spanOptions);
			const end = span.end.bind(span);
			span.end = (endTime, exit) => {
				end(endTime, exit);
				state.spans.push(span.name);
			};
			return span;
		},
	});
	const exporter = Layer.effect(
		Exporter,
		Effect.gen(function* () {
			state.builds++;
			if (options.holdBuild !== undefined) {
				yield* Deferred.succeed(options.holdBuild.entered, undefined);
				yield* Deferred.await(options.holdBuild.gate);
			}
			if (options.forkedWarning !== undefined) {
				const logged = options.forkedWarning;
				yield* Effect.forkScoped(
					Effect.logWarning("telemetry double: worker").pipe(Effect.andThen(Deferred.succeed(logged, undefined))),
				);
			}
			if (options.warn === true) yield* Effect.logWarning("telemetry double: building");
			if (options.failBuild === true) return yield* Effect.fail("collector unreachable");
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => void state.releases++).pipe(
					Effect.andThen(options.warn === true ? Effect.logWarning("telemetry double: releasing") : Effect.void),
				),
			);
			return {
				flush: Effect.sync(() => void state.flushes++).pipe(
					Effect.andThen(options.warn === true ? Effect.logWarning("telemetry double: flushing") : Effect.void),
				),
			};
		}),
	);
	const layer = Layer.merge(Layer.succeed(Tracer.Tracer, tracer), exporter);
	return { state, layer };
};

const flushExporter = Exporter.use((exporter) => exporter.flush);

const Echo = Tool.make("echo", {
	description: "Echo the text back.",
	parameters: Schema.Struct({ text: Schema.String }),
	success: Schema.String,
});
const EchoKit = Toolkit.make(Echo);
const EchoTools = McpToolkit.layer(EchoKit).pipe(
	Layer.provide(
		EchoKit.toLayer({ echo: ({ text }) => Effect.succeed(text).pipe(Effect.withSpan("test.Echo.handle")) }),
	),
);
const server = () => McpStdio.layer({ name: "telemetry", version: "0.0.0", registrations: EchoTools });

/**
 * Spies on the default console for the length of `use`: `log` is stdout, `error` is stderr. The test fiber gets the
 * real console in place of `it.effect`'s `TestConsole`, as a server's fiber has: a release runs on the fiber that
 * closes the scope.
 */
const withConsoleSpies = <A, E, R>(
	use: (spies: { readonly stdout: Array<string>; readonly stderr: Array<string> }) => Effect.Effect<A, E, R>,
) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const stdout: Array<string> = [];
			const stderr: Array<string> = [];
			const log = vi.spyOn(globalThis.console, "log").mockImplementation((...args) => {
				stdout.push(args.map(String).join(" "));
			});
			const error = vi.spyOn(globalThis.console, "error").mockImplementation((...args) => {
				stderr.push(args.map(String).join(" "));
			});
			return { stdout, stderr, log, error };
		}),
		(spies) => use(spies).pipe(Effect.provideService(Console.Console, globalThis.console)),
		(spies) =>
			Effect.sync(() => {
				spies.log.mockRestore();
				spies.error.mockRestore();
			}),
	);

/** The exit is a defect, not a typed failure, whose message tells the reader to call `McpTelemetry.make` per server. */
const assertDiesNamingMake = (exit: Exit.Exit<unknown, unknown>): void => {
	if (Exit.isSuccess(exit)) {
		assert.fail("expected the second build to die");
		return;
	}
	assert.isTrue(Cause.hasDies(exit.cause));
	assert.isFalse(Cause.hasFails(exit.cause));
	assert.include(String(Cause.squash(exit.cause)), "McpTelemetry.make");
};

/** Builds the helper's server layer in a scope of its own, and closes it after `use`. */
const withServerLayer = <ROut, E, A, E2, R>(
	layer: Layer.Layer<ROut, E>,
	use: Effect.Effect<A, E2, R>,
): Effect.Effect<A, E | E2, R> => Effect.scoped(Layer.build(layer).pipe(Effect.andThen(use)));

describe("McpTelemetry", () => {
	it.effect("a handler's span under the server's layer reaches the application's tracer", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* Effect.scoped(
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(server().pipe(Layer.provide(telemetry.layer)));
					yield* harness.initialize;
					yield* harness.callTool("echo", { text: "hi" });
					assert.include(state.spans, "test.Echo.handle");
				}),
			);
		}),
	);

	it.effect("control: a server without the helper's layer never reaches that tracer", () =>
		Effect.gen(function* () {
			const { state } = makeDouble();
			yield* Effect.scoped(
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(server());
					yield* harness.initialize;
					yield* harness.callTool("echo", { text: "hi" });
					assert.notInclude(state.spans, "test.Echo.handle");
				}),
			);
		}),
	);

	it.effect("the server's layer builds once and releases once, when the server's scope closes", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* Effect.scoped(
				Effect.gen(function* () {
					const harness = yield* McpHarness.make(server().pipe(Layer.provide(telemetry.layer)));
					yield* harness.initialize;
					assert.strictEqual(state.builds, 1);
					assert.strictEqual(state.releases, 0);
				}),
			);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("server first, then beforeExit: one build, the flush runs on it, and nothing is released early", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* withServerLayer(
				telemetry.layer,
				Effect.gen(function* () {
					yield* Effect.promise(telemetry.beforeExit);
					assert.strictEqual(state.builds, 1);
					assert.strictEqual(state.flushes, 1);
					assert.strictEqual(state.releases, 0);
				}),
			);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("beforeExit before the server's layer was built builds nothing and flushes nothing", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* Effect.promise(telemetry.beforeExit);
			assert.strictEqual(state.builds, 0);
			assert.strictEqual(state.flushes, 0);
			// The server's layer, built afterwards, is still the one build.
			yield* withServerLayer(
				telemetry.layer,
				Effect.sync(() => assert.strictEqual(state.builds, 1)),
			);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("beforeExit after the server's scope closed does nothing: the release already flushed", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const { state, layer } = makeDouble();
				const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
				yield* withServerLayer(telemetry.layer, Effect.void);
				yield* Effect.promise(telemetry.beforeExit);
				assert.strictEqual(state.builds, 1);
				assert.strictEqual(state.flushes, 0);
				assert.deepStrictEqual(spies.stderr, []);
			}),
		),
	);

	it.effect("logs from building, flushing and releasing go to stderr, never stdout", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const { state, layer } = makeDouble({ warn: true });
				const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
				yield* withServerLayer(telemetry.layer, Effect.promise(telemetry.beforeExit));
				assert.strictEqual(state.flushes, 1);
				assert.deepStrictEqual(spies.stdout, []);
				const stderr = spies.stderr.join("\n");
				assert.include(stderr, "telemetry double: building");
				assert.include(stderr, "telemetry double: flushing");
				assert.strictEqual(state.releases, 1);
				assert.include(stderr, "telemetry double: releasing");
			}),
		),
	);

	it.effect("a failing flush resolves beforeExit and is reported once, on stderr", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const { layer } = makeDouble();
				const telemetry = McpTelemetry.make({ layer, flush: Effect.fail("export refused") });
				yield* withServerLayer(telemetry.layer, Effect.promise(telemetry.beforeExit));
				assert.deepStrictEqual(spies.stdout, []);
				assert.strictEqual(spies.stderr.length, 1);
				assert.include(spies.stderr[0], "export refused");
			}),
		),
	);

	it.effect("a dying flush resolves beforeExit and is reported once, on stderr", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const { layer } = makeDouble();
				const telemetry = McpTelemetry.make({
					layer,
					flush: Effect.sync(() => {
						throw new Error("flusher threw");
					}),
				});
				yield* withServerLayer(telemetry.layer, Effect.promise(telemetry.beforeExit));
				assert.deepStrictEqual(spies.stdout, []);
				assert.strictEqual(spies.stderr.length, 1);
				assert.include(spies.stderr[0], "flusher threw");
			}),
		),
	);

	it.effect("a failed build fails the server's layer, and beforeExit resolves, reporting it once on stderr", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const { state, layer } = makeDouble({ failBuild: true });
				const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
				const exit = yield* Effect.exit(withServerLayer(telemetry.layer, Effect.void));
				assert.isTrue(Exit.isFailure(exit));
				yield* Effect.promise(telemetry.beforeExit);
				assert.strictEqual(state.builds, 1);
				assert.deepStrictEqual(spies.stdout, []);
				assert.strictEqual(spies.stderr.length, 1);
				assert.include(spies.stderr[0], "collector unreachable");
			}),
		),
	);

	it.effect("a build retried after a failed first build dies, saying the first build failed", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble({ failBuild: true });
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			assert.isTrue(Exit.isFailure(yield* Effect.exit(withServerLayer(telemetry.layer, Effect.void))));
			const retry = yield* Effect.exit(withServerLayer(telemetry.layer, Effect.void));
			assertDiesNamingMake(retry);
			if (Exit.isFailure(retry)) assert.include(String(Cause.squash(retry.cause)), "failed");
			assert.strictEqual(state.builds, 1);
		}),
	);

	it.effect("two concurrent beforeExit calls share one flush; a later call flushes again", () =>
		Effect.gen(function* () {
			const { layer } = makeDouble();
			const entered = yield* Deferred.make<void>();
			const gate = yield* Deferred.make<void>();
			let started = 0;
			const telemetry = McpTelemetry.make({
				layer,
				flush: Effect.gen(function* () {
					started++;
					yield* Deferred.succeed(entered, undefined);
					yield* Deferred.await(gate);
				}),
			});
			yield* withServerLayer(
				telemetry.layer,
				Effect.gen(function* () {
					const first = telemetry.beforeExit();
					yield* Deferred.await(entered);
					const second = telemetry.beforeExit();
					assert.strictEqual(started, 1);
					yield* Deferred.succeed(gate, undefined);
					yield* Effect.promise(() => Promise.all([first, second]));
					assert.strictEqual(started, 1);
					yield* Effect.promise(telemetry.beforeExit);
					assert.strictEqual(started, 2);
				}),
			);
		}),
	);

	it.effect("a release that fails does not fail the server's scope", () =>
		Effect.gen(function* () {
			const telemetry = McpTelemetry.make({
				layer: Layer.effectDiscard(Effect.addFinalizer(() => Effect.die(new Error("shutdown died")))),
				flush: Effect.void,
			});
			const exit = yield* Effect.exit(withServerLayer(telemetry.layer, Effect.void));
			assert.isTrue(Exit.isSuccess(exit));
		}),
	);

	it.effect("beforeExit during the build waits for it, then flushes the one build", () =>
		Effect.gen(function* () {
			const entered = yield* Deferred.make<void>();
			const gate = yield* Deferred.make<void>();
			const finished = yield* Deferred.make<void>();
			const { state, layer } = makeDouble({ holdBuild: { entered, gate } });
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			const server = yield* Effect.forkChild(withServerLayer(telemetry.layer, Deferred.await(finished)));
			yield* Deferred.await(entered);
			const flushed = telemetry.beforeExit();
			assert.strictEqual(state.flushes, 0);
			yield* Deferred.succeed(gate, undefined);
			yield* Effect.promise(() => flushed);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.flushes, 1);
			yield* Deferred.succeed(finished, undefined);
			yield* Fiber.join(server);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("a log from a fiber the telemetry layer forks goes to stderr, never stdout", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const logged = yield* Deferred.make<void>();
				const { layer } = makeDouble({ forkedWarning: logged });
				const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
				yield* withServerLayer(telemetry.layer, Deferred.await(logged));
				assert.deepStrictEqual(spies.stdout, []);
				assert.include(spies.stderr.join("\n"), "telemetry double: worker");
			}),
		),
	);

	it.effect("a second server building at the same time dies, naming McpTelemetry.make, and the first is kept", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* withServerLayer(
				telemetry.layer,
				Effect.gen(function* () {
					// A second memo map, as Layer.fresh or a second harness gives.
					const second = yield* Effect.exit(
						Effect.scoped(
							Effect.flatMap(Effect.scope, (scope) =>
								Layer.buildWithMemoMap(telemetry.layer, Layer.makeMemoMapUnsafe(), scope),
							),
						),
					);
					assertDiesNamingMake(second);
					assert.strictEqual(state.builds, 1);
					assert.strictEqual(state.releases, 0);
					yield* Effect.promise(telemetry.beforeExit);
					assert.strictEqual(state.flushes, 1);
				}),
			);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("a server building after the first one's release dies, naming McpTelemetry.make", () =>
		Effect.gen(function* () {
			const { state, layer } = makeDouble();
			const telemetry = McpTelemetry.make({ layer, flush: flushExporter });
			yield* withServerLayer(telemetry.layer, Effect.void);
			const second = yield* Effect.exit(withServerLayer(telemetry.layer, Effect.void));
			assertDiesNamingMake(second);
			assert.strictEqual(state.builds, 1);
			assert.strictEqual(state.releases, 1);
		}),
	);

	it.effect("with a real OTLP layer, the flush exports the handler's span through the application's client", () =>
		Effect.gen(function* () {
			const posted: Array<string> = [];
			const client = HttpClient.make((request) =>
				Effect.sync(() => {
					posted.push(request.url);
					return HttpClientResponse.fromWeb(request, new Response("{}", { status: 200 }));
				}),
			);
			// The application supplies the exporter's HttpClient before handing the layer over.
			const Telemetry = Otlp.layerJson({
				baseUrl: "http://collector.test",
				resource: { serviceName: "telemetry" },
			}).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)));
			const telemetry = McpTelemetry.make({
				layer: Telemetry,
				flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
			});
			const scope = yield* Scope.make();
			const harness = yield* McpHarness.make(server().pipe(Layer.provide(telemetry.layer))).pipe(Scope.provide(scope));
			yield* harness.initialize;
			yield* harness.callTool("echo", { text: "hi" });
			assert.isFalse(posted.some((url) => url.endsWith("/v1/traces")));
			yield* Effect.promise(telemetry.beforeExit);
			assert.isTrue(posted.some((url) => url.endsWith("/v1/traces")));
			yield* Scope.close(scope, Exit.void);
		}),
	);

	it.effect("with loggers, a real OTLP logger keeps the server's logger and adds no tracer logger", () =>
		Effect.gen(function* () {
			const client = HttpClient.make((request) =>
				Effect.succeed(HttpClientResponse.fromWeb(request, new Response("{}", { status: 200 }))),
			);
			const Telemetry = Otlp.layerJson({
				baseUrl: "http://collector.test",
				resource: { serviceName: "telemetry" },
			}).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client)));
			const serverLogger = Logger.make(() => undefined);
			const loggersOf = (telemetry: McpTelemetry<OtlpExporter.Flusher, never>) =>
				Effect.gen(function* () {
					const scope = yield* Scope.make();
					const context = yield* Layer.buildWithScope(telemetry.layer, scope);
					const loggers = Context.get(context, Logger.CurrentLoggers);
					yield* Scope.close(scope, Exit.void);
					return loggers;
				});
			const flush = OtlpExporter.Flusher.use((flusher) => flusher.flush);
			// Control: built over Effect's defaults, the set holds the default and tracer loggers, not the server's.
			const unnamed = yield* loggersOf(McpTelemetry.make({ layer: Telemetry, flush }));
			assert.isTrue(unnamed.has(Logger.tracerLogger));
			assert.isFalse(unnamed.has(serverLogger));
			const named = yield* loggersOf(McpTelemetry.make({ layer: Telemetry, flush, loggers: [serverLogger] }));
			assert.strictEqual(named.size, 2);
			assert.isTrue(named.has(serverLogger));
			assert.isFalse(named.has(Logger.tracerLogger));
			assert.isFalse(named.has(Logger.defaultLogger));
		}),
	);
});
