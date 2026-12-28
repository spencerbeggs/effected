import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Logger from "effect/Logger";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as References from "effect/References";
import { TelemetryRedaction } from "./TelemetryRedaction.js";

const SECOND_SERVER =
	"ProcessTelemetry: this helper's layer was built again after its first build, which is open, released or failed. One helper serves one server and builds once: call make once per server (ProcessTelemetry.make, or McpTelemetry.make in @effected/mcp-kit), and again after a failed build.";

/**
 * Options for {@link ProcessTelemetry.make}.
 *
 * @public
 */
export interface ProcessTelemetryOptions<ROut, E> {
	/**
	 * The application's telemetry layer: a tracer and any exporter behind it, with nothing left to provide. Supply
	 * what the exporter needs, such as its `HttpClient`, with `Layer.provide` before passing it.
	 */
	readonly layer: Layer.Layer<ROut, E>;
	/**
	 * Forces the exporter to send what it holds. Requires only what {@link ProcessTelemetryOptions.layer} provides:
	 * write it with the exporter's own flusher.
	 */
	readonly flush: Effect.Effect<void, unknown, NoInfer<ROut>>;
	/**
	 * The server's own loggers, installed beneath {@link ProcessTelemetryOptions.layer} while it builds. Omitted, the
	 * layer is built over Effect's default loggers.
	 *
	 * @remarks
	 * The layer is built on a runtime of its own, not inside the server's program, so a logger it adds by merging with
	 * the loggers already installed (core's OTLP logger does, by default) merges with what that runtime has: Effect's
	 * default logger and its tracer logger, never the server's. Provided to the program, that set then replaces the
	 * server's own: a server that installs `Logger.layer([Logger.consolePretty()])` loses its logger once
	 * `OTEL_LOGS_EXPORTER=otlp` is set, and the tracer logger turns each line logged inside a span into a span event.
	 * Pass the server's loggers here and the layer's set is those loggers and the ones it adds. A layer that adds no
	 * logger provides none, so the server's own set stays in force either way.
	 */
	readonly loggers?: ReadonlyArray<Logger.Logger<unknown, unknown>> | undefined;
}

/**
 * One build of an application's telemetry layer, shared by a long-running server and the crash guard's flush. The
 * server may speak any protocol over stdio (a Language Server, an MCP server, a custom JSON-RPC peer) under
 * `ProcessGuard.run` from `@effected/kit/guard`.
 *
 * @remarks
 * A server under `ProcessGuard.run` ends one of two ways. A normal shutdown (stdin closed, the protocol's own exit, or
 * a signal) closes the server's scope, which releases a telemetry layer in it and drains its exporter. A guard exit (a
 * crash the policy exits on, or a startup failure) runs no finalizer: the guard awaits the hook set with
 * `guard.useBeforeExit`, a plain `() => Promise<void>`, and exits. Both must reach the same exporter, because a second
 * build is a second exporter whose flush drains nothing the server's spans went to.
 *
 * {@link ProcessTelemetry.make} builds the layer once, on the first build of {@link ProcessTelemetry.layer}, and
 * hands both outputs that one build:
 *
 * - {@link ProcessTelemetry.layer} goes into the server's program, provided beneath everything that emits spans. The
 *   telemetry layer is released when the server's scope closes.
 * - {@link ProcessTelemetry.beforeExit} goes to `guard.useBeforeExit`. It runs `flush` on the shared build.
 *
 * Nothing it runs writes to stdout, which a stdio server's protocol owns. The telemetry layer is built on a runtime of
 * its own, so the logs an exporter writes while it builds, exports, flushes or shuts down would otherwise reach the
 * default logger without `References.LogToStderr` and land on stdout, whatever the server's own launch provides. The
 * helper provides `LogToStderr` to the layer's build, to `flush`, and to its own reports.
 * {@link ProcessTelemetry.layer} also provides `LogToStderr` to every layer composed over it. A logger the layer
 * installs itself must write to stderr too: `Logger.consoleJson`, `Logger.consoleLogFmt` and
 * `Logger.consoleStructured` write through `console.log` whatever `LogToStderr` says.
 *
 * A logger the layer adds by merging with the installed ones, as core's OTLP logger does, merges with the loggers of
 * that runtime, Effect's defaults, not the server's: pass the server's own as {@link ProcessTelemetryOptions.loggers}.
 *
 * The layer's tracer is handed no live value in the exit a span ends with, whichever library opened the span: a success
 * is empty, and a failure holds each error's text in place of the error ({@link TelemetryRedaction.withoutValues}). Wrap
 * the layer in {@link TelemetryRedaction.layer} to redact that text too.
 *
 * One helper serves one server: bind the result to a `const` once, at module level. A second build of
 * {@link ProcessTelemetry.layer}, while the first is open (in a second memo map, as `Layer.fresh` or a second harness
 * makes), after it was released, or after it failed, dies with a defect that says to call `make` once per server. A
 * failed build is not retried and its runtime is not disposed, which is harmless at process scope: the process is
 * ending.
 *
 * `@effected/mcp-kit`'s `McpTelemetry` is this helper, for a server under `McpGuard.run`.
 *
 * @example
 * ```ts
 * import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
 * import { ProcessTelemetry } from "@effected/kit"
 * import { ProcessGuard } from "@effected/kit/guard"
 * import { LspStdio, type LspSessionEnd } from "@effected/lsp"
 * import { Effect, type Layer } from "effect"
 *
 * // The application's own: its exporter layer, with the exporter's HttpClient provided; the effect that
 * // flushes it, written with that exporter's flusher; and the server's program.
 * declare const Telemetry: Layer.Layer<never>
 * declare const flush: Effect.Effect<void>
 * declare const serve: Effect.Effect<LspSessionEnd>
 *
 * const telemetry = ProcessTelemetry.make({ layer: Telemetry, flush })
 *
 * await ProcessGuard.run({
 *   label: "my-lsp",
 *   host: process,
 *   load: async (guard) => {
 *     guard.useBeforeExit(telemetry.beforeExit)
 *     NodeRuntime.runMain(LspStdio.launch(serve.pipe(Effect.provide(telemetry.layer))), {
 *       teardown: LspStdio.teardown(process),
 *     })
 *     guard.markConnected()
 *   },
 * })
 * ```
 *
 * @public
 */
export class ProcessTelemetry<ROut, E> {
	/**
	 * The shared telemetry build, as a layer for the server: provide it beneath everything that emits spans.
	 *
	 * @remarks
	 * Its one build builds the telemetry layer, and a build failure fails it with the layer's own error, or dies with its
	 * defect, so the server does not start. Core's `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse: to
	 * serve without export instead, recover in the layer you pass, with `Layer.catchCause` falling back to
	 * `OtlpExporter.layerFlusher`. Closing that build's scope releases the telemetry layer, which drains the exporter: a
	 * release that fails is logged at `Debug` on stderr and never fails the scope. Any other build of it dies, as
	 * {@link ProcessTelemetry} describes.
	 */
	readonly layer: Layer.Layer<ROut, E>;

	/**
	 * Pass this to `guard.useBeforeExit`: runs `flush` on the shared build. It never rejects and never throws.
	 *
	 * @remarks
	 * - It does nothing when {@link ProcessTelemetry.layer} has not started building, since no span can have reached a
	 *   telemetry layer that was never built, and nothing once that build has been released, since the release
	 *   drained the exporter. It never builds the telemetry layer itself.
	 * - While the build is still running it waits for it, inside the guard's 2-second bound.
	 * - A failed build, or a `flush` that fails or dies, resolves it all the same and is reported once, on stderr.
	 * - Calls made while a flush is running share that flush; a call after it settles flushes again.
	 * - It never releases the telemetry layer: the server keeps serving while the guard waits, and the process is
	 *   about to exit.
	 * - A guard exit while a normal shutdown is releasing the layer does not wait for that release: the release has
	 *   begun, so this resolves at once and the guard exits, well inside its 2-second bound, and the release's drain
	 *   may be cut short.
	 */
	readonly beforeExit: () => Promise<void>;

	private constructor(layer: Layer.Layer<ROut, E>, beforeExit: () => Promise<void>) {
		this.layer = layer;
		this.beforeExit = beforeExit;
	}

	/**
	 * Shares one build of `options.layer` between a server's program and the crash guard's flush.
	 *
	 * @param options - the application's telemetry layer, the effect that flushes its exporter, and the server's own
	 *   loggers
	 */
	static readonly make = <ROut, E>(options: ProcessTelemetryOptions<ROut, E>): ProcessTelemetry<ROut, E> => {
		// The build runs on a root fiber of its own, outside the server's launch: everything it starts logs to stderr, and
		// a logger it merges with the installed ones merges with the server's, when the caller names them.
		// Its tracer is handed no live value or error in the exit a span ends with.
		const guarded = TelemetryRedaction.withoutValues(options.layer);
		const telemetry = options.loggers === undefined ? guarded : Layer.provide(guarded, Logger.layer(options.loggers));
		const runtime = ManagedRuntime.make(
			telemetry.pipe(Layer.provideMerge(Layer.succeed(References.LogToStderr, true))),
		);
		let state: "idle" | "started" | "released" = "idle";
		let inFlight: Promise<void> | undefined;

		// Only the one acquire that succeeds registers this release, so it runs once.
		const release = Effect.suspend(() => {
			state = "released";
			return runtime.disposeEffect;
		}).pipe(
			Effect.catchCause((cause) => Effect.logDebug("ProcessTelemetry: releasing the telemetry layer failed", cause)),
			Effect.provideService(References.LogToStderr, true),
		);

		const layer = Layer.effectContext(
			Effect.acquireRelease(
				Effect.suspend(() => {
					// A second server would share this build, and the first release would stop its exporter under it.
					if (state !== "idle") return Effect.die(new Error(SECOND_SERVER));
					state = "started";
					return runtime.contextEffect;
				}),
				() => release,
			),
		);

		const flushNow = Effect.suspend(() =>
			state === "started"
				? runtime.contextEffect.pipe(Effect.flatMap((context) => Effect.provideContext(options.flush, context)))
				: Effect.void,
		).pipe(
			Effect.catchCause((cause) => Effect.logError("ProcessTelemetry: flushing telemetry before exit failed", cause)),
			Effect.provideService(References.LogToStderr, true),
		);

		// `runPromiseExit` never rejects, and its `then` runs after the assignment, so a settled flush clears the slot.
		const beforeExit = (): Promise<void> =>
			(inFlight ??= Effect.runPromiseExit(flushNow).then(() => {
				inFlight = undefined;
			}));

		return new ProcessTelemetry(layer, beforeExit);
	};
}
