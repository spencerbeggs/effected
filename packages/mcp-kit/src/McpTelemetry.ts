import { ProcessTelemetry } from "@effected/kit";
import type * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import type * as Logger from "effect/Logger";

/**
 * Options for {@link McpTelemetry.make}.
 *
 * @public
 */
export interface McpTelemetryOptions<ROut, E> {
	/**
	 * The application's telemetry layer: a tracer and any exporter behind it, with nothing left to provide. Supply
	 * what the exporter needs, such as its `HttpClient`, with `Layer.provide` before passing it.
	 */
	readonly layer: Layer.Layer<ROut, E>;
	/**
	 * Forces the exporter to send what it holds. Requires only what {@link McpTelemetryOptions.layer} provides: write
	 * it with the exporter's own flusher.
	 */
	readonly flush: Effect.Effect<void, unknown, NoInfer<ROut>>;
	/**
	 * The server's own loggers, installed beneath {@link McpTelemetryOptions.layer} while it builds. Omitted, the layer
	 * is built over Effect's default loggers.
	 *
	 * @remarks
	 * The layer is built outside the server's launch, so a logger it adds by merging with the loggers already
	 * installed (core's OTLP logger does, by default) merges with Effect's default logger and its tracer logger, never
	 * the server's. Provided beneath `McpStdio.layer`, that set then replaces a logger the server installs below it:
	 * with `OTEL_LOGS_EXPORTER=otlp` set, the server's own stderr logger is gone, and the tracer logger turns each line
	 * logged inside a span into a span event. Pass the server's loggers here and the layer's set is those loggers and
	 * the ones it adds. A layer that adds no logger provides none, so the server's own set stays in force either way.
	 * Every logger must write to stderr: stdout is the wire.
	 */
	readonly loggers?: ReadonlyArray<Logger.Logger<unknown, unknown>> | undefined;
}

/**
 * One build of an application's telemetry layer, shared by an MCP stdio server and the crash guard's flush.
 *
 * @remarks
 * A server under `McpGuard.run` ends one of two ways. A normal shutdown (stdin closed, or a signal) closes the
 * server's scope, which releases a telemetry layer in it and drains its exporter. A guard exit (a crash the policy
 * exits on, or a startup failure after `load` has resolved) runs no finalizer: the guard calls
 * `McpGuardedServer.beforeExit`, a plain `() => Promise<void>`, and exits. Both must reach the same exporter, because a
 * second build is a second exporter whose flush drains nothing the server's spans went to.
 *
 * {@link McpTelemetry.make} builds the layer once, on the first build of {@link McpTelemetry.layer}, and hands both
 * outputs that one build:
 *
 * - {@link McpTelemetry.layer} goes into the server's layer, beneath `McpStdio.layer`. The telemetry layer is released
 *   when the server's scope closes.
 * - {@link McpTelemetry.beforeExit} goes to `McpGuardedServer.beforeExit`. It runs `flush` on the shared build.
 *
 * Nothing it runs writes to stdout, the JSON-RPC wire. The telemetry layer is built outside the server's launch, so
 * the logs an exporter writes while it builds, exports, flushes or shuts down would otherwise reach the default
 * logger without `References.LogToStderr` and land on stdout. The helper provides `LogToStderr` to the layer's
 * build, to `flush`, and to its own reports. {@link McpTelemetry.layer} also provides `LogToStderr` to every layer
 * composed over it. A logger the layer installs itself must write to stderr too: `Logger.consoleJson`,
 * `Logger.consoleLogFmt` and `Logger.consoleStructured` write through `console.log` whatever `LogToStderr` says.
 *
 * A logger the layer adds by merging with the installed ones, as core's OTLP logger does, merges with Effect's default
 * loggers, not the server's: pass the server's own as {@link McpTelemetryOptions.loggers}.
 *
 * The layer's tracer is handed no live value in the exit a span ends with, whichever library opened the span: a success
 * is empty, and a failure holds each error's text in place of the error. Wrap the layer in `TelemetryRedaction.layer`
 * from `@effected/kit` to redact that text too.
 *
 * One helper serves one server: bind the result to a `const` once, at module level. A second build of
 * {@link McpTelemetry.layer}, while the first is open (in a second memo map, as `Layer.fresh` or a second harness
 * makes), after it was released, or after it failed, dies with a defect that says to call {@link McpTelemetry.make}
 * once per server. The carrier-neutral helper is `ProcessTelemetry` in `@effected/kit`, which this delegates to. A failed build is not retried and its runtime is not disposed, which is harmless at process scope:
 * the process is ending.
 *
 * @example
 * ```ts
 * import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
 * import * as NodeStdio from "@effect/platform-node/NodeStdio"
 * import { McpStdio, McpTelemetry } from "@effected/mcp-kit"
 * import { McpGuard } from "@effected/mcp-kit/guard"
 * import type { Effect } from "effect"
 * import { Layer } from "effect"
 *
 * // The application's own: its exporter layer, with the exporter's HttpClient provided; the effect that
 * // flushes it, written with that exporter's flusher; and its tool registrations.
 * declare const Telemetry: Layer.Layer<never>
 * declare const flush: Effect.Effect<void>
 * declare const Tools: Layer.Layer<never>
 *
 * const telemetry = McpTelemetry.make({ layer: Telemetry, flush })
 * const Main = McpStdio.layer({ name: "my-server", version: "1.0.0", registrations: Tools }).pipe(
 *   Layer.provide(NodeStdio.layer),
 *   Layer.provide(telemetry.layer),
 * )
 *
 * await McpGuard.run({
 *   label: "my-server",
 *   host: process,
 *   load: async () => ({ layer: Main, runMain: NodeRuntime.runMain, beforeExit: telemetry.beforeExit }),
 * })
 * ```
 *
 * @public
 */
export class McpTelemetry<ROut, E> {
	/**
	 * The shared telemetry build, as a layer for the server: provide it beneath `McpStdio.layer`.
	 *
	 * @remarks
	 * Its one build builds the telemetry layer, and a build failure fails it with the layer's own error, or dies with its
	 * defect, so the server does not start: `McpStdio.launch` reports the failure on stderr. Core's
	 * `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse: to serve without export instead, recover in the
	 * layer you pass, with `Layer.catchCause` falling back to `OtlpExporter.layerFlusher`.
	 *
	 * Closing that build's scope releases the telemetry layer, which drains the exporter: a release that fails is logged
	 * at `Debug` on stderr and never fails the scope. Any other build of it dies, as {@link McpTelemetry} describes.
	 */
	readonly layer: Layer.Layer<ROut, E>;

	/**
	 * Pass this as `McpGuardedServer.beforeExit`: runs `flush` on the shared build. It never rejects and never throws.
	 *
	 * @remarks
	 * - It does nothing when {@link McpTelemetry.layer} has not started building, since no span can have reached a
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
	 * Shares one build of `options.layer` between an MCP stdio server's layer and the crash guard's flush.
	 *
	 * @remarks
	 * `ProcessTelemetry.make` from `@effected/kit` with the MCP guard's wiring: its reports and its defect are
	 * `ProcessTelemetry`'s.
	 *
	 * @param options - the application's telemetry layer, the effect that flushes its exporter, and the server's own
	 *   loggers
	 */
	static readonly make = <ROut, E>(options: McpTelemetryOptions<ROut, E>): McpTelemetry<ROut, E> => {
		const shared = ProcessTelemetry.make(options);
		return new McpTelemetry(shared.layer, shared.beforeExit);
	};
}
