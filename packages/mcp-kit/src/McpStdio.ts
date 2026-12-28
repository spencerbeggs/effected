import type * as Arr from "effect/Array";
import type { McpSchema } from "effect/ai";
import { McpProtocol, McpServer } from "effect/ai";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as References from "effect/References";
import * as Runtime from "effect/Runtime";
import type * as Scope from "effect/Scope";
import type * as Stdio from "effect/Stdio";
import { LaunchFailed } from "./internal/LaunchFailed.js";
import { makeGuardedStdio } from "./internal/StdinFrames.js";

/**
 * Options for {@link McpStdio.layer}.
 *
 * @public
 */
export interface McpStdioOptions<RA = never, RE = never, RR = never> {
	/** The server name reported to the client. */
	readonly name: string;
	/** The server version reported to the client. */
	readonly version: string;
	/** Surfaced in `initialize` and `server/discover`; tell the agent how to use the tools. */
	readonly instructions?: string | undefined;
	/** A one-line description of the server, reported to the client. */
	readonly description?: string | undefined;
	/** The server's website, reported in `server/discover` and `initialize`. */
	readonly websiteUrl?: string | undefined;
	/** Icons for the server, reported to the client. */
	readonly icons?: ReadonlyArray<McpSchema.Icon> | undefined;
	/** Capability extensions the server advertises, keyed `vendor/name`. */
	readonly extensions?: (typeof McpSchema.ServerCapabilities)["Type"]["extensions"] | undefined;
	/**
	 * How long a client may treat each list result as fresh, per result kind.
	 *
	 * @remarks
	 * Core's `cacheHints`, forwarded unchanged. Only the stateless `2026-07-28` revision carries them; earlier
	 * revisions ignore the option. Omitted kinds keep a zero `ttl`. A positive `ttl` lets a client keep showing a list
	 * after registrations change, until it expires: raise it only for a list that is fixed for the server's lifetime.
	 */
	readonly cacheHints?: McpServer.CacheHints | undefined;
	/** Defaults to {@link McpStdio.protocols}. Read its ordering rules before overriding. */
	readonly protocols?: Arr.NonEmptyReadonlyArray<McpProtocol.ProtocolAdapter> | undefined;
	/**
	 * The server's registration layers (toolkits, resources, prompts), built
	 * before the server reads its first request and under `LogToStderr`.
	 *
	 * @remarks
	 * Core's `registrations` option of `McpServer.layerStdio`. The transport
	 * discharges each `McpServer.McpRequest<"Requires", Scope>` marker; any
	 * other request-level marker stays in the layer's requirements, to be met
	 * by MCP middleware. A registration that needs `Stdio` when it is built
	 * gets the guarded one this layer serves over.
	 */
	readonly registrations?: Layer.Layer<RA, RE, RR> | undefined;
}

/**
 * The services a registration layer needs that {@link McpStdio.layer} does
 * not supply: everything but `McpServer` and `Stdio` (which the layer
 * requires itself), with each request-level marker but
 * `McpServer.McpRequest<"Requires", Scope>`, which the transport discharges.
 *
 * @public
 */
export type McpStdioRegistrationServices<RR> =
	| Exclude<McpServer.McpRequest.Without<RR>, McpServer.McpServer>
	| McpServer.McpRequest.From<"Requires", Exclude<McpServer.McpRequest.Only<"Requires", RR>, Scope.Scope>>;

/**
 * Options for {@link McpStdio.launch}.
 *
 * @public
 */
export interface McpLaunchOptions {
	/**
	 * Runs once the whole layer has built, and before the launch waits
	 * forever. By then the stdio protocol is reading stdin: the server is
	 * serving, although no client may have sent `initialize` yet.
	 *
	 * @remarks
	 * `McpGuard.run` (`@effected/mcp-kit/guard`) uses it as its "connected"
	 * signal. A layer built after the server layer, as in
	 * `Layer.effectDiscard(ready).pipe(Layer.provide(Main))`, gives the same
	 * signal, but only if every consumer re-derives that `Layer.provide`
	 * builds its dependency first.
	 */
	readonly onReady?: Effect.Effect<void> | undefined;
}

/**
 * Serve an MCP server over stdio without ever writing a log line or a failure
 * report onto stdout, which is the JSON-RPC wire.
 *
 * @remarks
 * The one-line `main.ts`:
 *
 * ```ts
 * NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })
 * ```
 *
 * - {@link McpStdio.layer} is `McpServer.layerStdio` with `LogToStderr`
 *   provided and merged into its output, and a bad `protocols` list
 *   turned into a defect. It answers a
 *   stdin line that is not JSON with a JSON-RPC `-32700` parse error, and
 *   JSON that is not a JSON-RPC message with `-32600`, and keeps serving.
 * - {@link McpStdio.launch} reports a launch failure itself, on stderr, and
 *   hides it from `runMain`, whose own report is written outside anything
 *   the program can provide.
 * - {@link McpStdio.teardown} maps an interrupt-only exit to 0, so SIGINT
 *   and SIGTERM end a session with 0 instead of 130, like stdin EOF.
 *
 * Never `NodeRuntime.runMain(Layer.launch(Main).pipe(Effect.provideService(References.LogToStderr, true)))`:
 * it typechecks and serves, but a launch failure is still reported by
 * `runMain` through `console.log`, straight onto the wire, where the client
 * reads it as a malformed frame instead of an error.
 *
 * @public
 */
export class McpStdio {
	private constructor() {}

	/**
	 * `[v2026_07_28, v2025_11_25, v2025_06_18]` — the stateless revision
	 * first, then the two newest stateful ones.
	 *
	 * @remarks
	 * Real clients open with either handshake: some (Claude Code, for one)
	 * open a stdio server with the stateless `server/discover`, while others
	 * still send `initialize`. The order is load-bearing:
	 *
	 * - Stateless first: a request with no session and no `_meta` falls to
	 *   `protocols[0]`.
	 * - Never a single entry: `initialize` only matches stateful adapters, so
	 *   a stateless-only list refuses every client that opens with it.
	 * - At most one stateless adapter; a second fails the layer.
	 */
	static readonly protocols: Arr.NonEmptyReadonlyArray<McpProtocol.ProtocolAdapter> = [
		McpProtocol.v2026_07_28,
		McpProtocol.v2025_11_25,
		McpProtocol.v2025_06_18,
	];

	/**
	 * `McpServer.layerStdio` with `LogToStderr` provided and merged into the
	 * output, so every layer it provides logs to stderr too. A bad
	 * `protocols` list dies: it is the implementer's defect. So does a
	 * registration that fails with `Cause.IllegalArgumentError`, which core
	 * reports for the same class of mistake; any other registration error
	 * stays in the error channel.
	 *
	 * @remarks
	 * Pass the server's registration layers as `options.registrations`: they
	 * are built before the server reads its first request, under
	 * `LogToStderr`. Providing this layer to them, as
	 * `Registrations.pipe(Layer.provideMerge(McpStdio.layer(...)))`, also
	 * serves them, and they inherit `LogToStderr` the same way. A sibling
	 * merged beside it with `Layer.mergeAll` is neither: its build logs still
	 * go through `console.log`, onto the wire.
	 *
	 * The output is `McpServer` and the `McpServer.McpRequest<"Requires", Scope>`
	 * marker the transport discharges. `McpServerClient` is not in it: the
	 * stateless `v2026_07_28` revision has no client session, so a handler
	 * reads the client's details from `McpSchema.McpRequestContext` instead.
	 *
	 * `LogToStderr` only reaches a logger that reads it: Effect's default
	 * logger and `Logger.consolePretty`. `Logger.consoleJson`,
	 * `Logger.consoleLogFmt` and `Logger.consoleStructured` are built with
	 * `Logger.withConsoleLog`, which writes through `console.log` whatever
	 * `LogToStderr` says, so a server that installs one puts every log line on
	 * the wire. Never install them under this layer; wrap the formatter in
	 * `Logger.withConsoleError` instead, as in
	 * `Logger.layer([Logger.withConsoleError(Logger.formatJson)])`.
	 *
	 * The server reads stdin through a guard that splits it into lines on
	 * `\n` and decodes each line as UTF-8. A byte-order mark is stripped only at
	 * the start of the stream. JSON-RPC 2.0 requires a reply to every line that
	 * is not a request, a notification or a response, and the guard supplies
	 * them all, so no line reaches core to be answered twice. A line that is not
	 * UTF-8 or not JSON is answered on stdout with a parse error, code `-32700`
	 * and `id: null`, and never reaches core. So is a line longer than 16 MiB:
	 * it is answered once, as soon as it passes the cap, and the rest of it is
	 * discarded up to its newline. A line of JSON whitespace (space, tab,
	 * carriage return) is ignored.
	 *
	 * A line that is JSON but no JSON-RPC message core can handle is answered
	 * with an Invalid Request, code `-32600` and `id: null`, and never reaches
	 * core: a value that is neither an object nor an array, an object whose
	 * `method` is not a string and whose `id` is absent or `null`, and an
	 * object with neither `method` nor `id`, which is neither a request nor a
	 * response.
	 *
	 * Everything else goes to core: an array, which core answers `-32600`
	 * itself because it serves no batches; an object with an `id` and no
	 * `method`, which is a response and gets no reply; and a request with an
	 * `id`, which core answers even when its `method` is malformed.
	 *
	 * Give each server a fresh layer memo map. Core's stdio protocol layer
	 * is a shared constant, so a second `McpStdio.layer` server whose build
	 * sees the first one's memo map shares its protocol: only the first
	 * server reads stdin, and the second never answers. Merging both into
	 * one graph does that, and so does building or providing the second
	 * anywhere under the first one's `Effect.provide`: nested `Layer.build`
	 * and `Effect.provide` fork the ambient memo map rather than starting a
	 * new one. The tool registry is shared the same way. Isolate each server
	 * by wrapping its whole bundle (this layer with its `registrations`, or its
	 * toolkit layers together with this layer) in `Layer.fresh`, or with its own `ManagedRuntime`,
	 * `Effect.provide(layer, { local: true })` or its own process. Never put
	 * the `Layer.fresh` boundary between a toolkit and this layer: the server
	 * would serve an empty registry.
	 *
	 * Code after a completed `Effect.provide` of a stdio server never runs:
	 * core's stdio protocol interrupts the fiber that built it when its stdin
	 * loop ends, which closing the provide's scope does. In a test, serve the
	 * layer through `McpHarness` from `@effected/mcp-kit/testing` instead.
	 *
	 * Each call mints a fresh layer; bind the result to a `const` or the
	 * server builds twice.
	 */
	static readonly layer = <RA = never, RE = never, RR = never>(
		options: McpStdioOptions<RA, RE, RR>,
	): Layer.Layer<
		McpServer.McpServer | McpServer.McpRequest<"Requires", Scope.Scope>,
		Exclude<RE, Cause.IllegalArgumentError>,
		Stdio.Stdio | McpStdioRegistrationServices<RR>
	> =>
		McpServer.layerStdio({
			name: options.name,
			version: options.version,
			instructions: options.instructions,
			description: options.description,
			websiteUrl: options.websiteUrl,
			icons: options.icons,
			extensions: options.extensions,
			cacheHints: options.cacheHints,
			protocols: options.protocols ?? McpStdio.protocols,
			registrations: options.registrations,
		}).pipe(
			Layer.provide(makeGuardedStdio()),
			Layer.provideMerge(Layer.succeed(References.LogToStderr, true)),
			// A bad `protocols` list (or an invalid registration) is the implementer's defect; every other error is kept.
			Layer.catchCause((cause) =>
				Layer.effectContext<
					McpServer.McpServer | McpServer.McpRequest<"Requires", Scope.Scope>,
					Exclude<RE, Cause.IllegalArgumentError>,
					never
				>(
					Effect.failCause(cause).pipe(
						Effect.catchIf(Cause.isIllegalArgumentError, (error) => Effect.die(error)),
					) as Effect.Effect<never, Exclude<RE, Cause.IllegalArgumentError>>,
				),
			),
		);

	/**
	 * `Layer.launch`, with any failure other than an interrupt logged on
	 * stderr here and re-raised marked as already reported, keeping its exit
	 * code.
	 *
	 * @remarks
	 * `runMain` logs an unhandled failure from outside the program, where no
	 * `Effect.provideService` reaches, and Effect's default logger writes
	 * through `console.log` unless `LogToStderr` is set. For an MCP server
	 * that is stdout, which is the wire.
	 *
	 * `options.onReady` runs after the layer has built and before the launch
	 * waits forever, as {@link McpLaunchOptions.onReady} describes.
	 */
	static readonly launch = <ROut, E, R>(
		layer: Layer.Layer<ROut, E, R>,
		options: McpLaunchOptions = {},
	): Effect.Effect<never, Error, R> =>
		(options.onReady === undefined
			? Layer.launch(layer)
			: // Layer.launch's own shape, with the ready signal between the build and the wait.
				Effect.scoped(Layer.build(layer).pipe(Effect.andThen(options.onReady), Effect.andThen(Effect.never)))
		).pipe(
			Effect.catchCause((cause) =>
				Cause.hasInterruptsOnly(cause)
					? // An interrupt-only cause holds no Fail reason, so no E can escape through it.
						Effect.failCause(cause as Cause.Cause<never>)
					: Effect.logError(cause).pipe(
							Effect.andThen(Effect.fail(new LaunchFailed(Runtime.getErrorExitCode(Cause.squash(cause))))),
						),
			),
			Effect.provideService(References.LogToStderr, true),
		);

	/**
	 * Success maps to 0, and an interrupt-only exit to the code core gave the
	 * interrupt, or 0 when it gave none. Anything else goes to
	 * `Runtime.defaultTeardown`.
	 *
	 * @remarks
	 * Every end of a session is an interrupt-only exit, so its
	 * `Runtime.InterruptExitCode` annotation is what tells them apart. Core
	 * gives stdin EOF, the normal end, code 0. An Effect version that ends the
	 * session when stdout fails gives that code 1, and it stays 1 here, so a
	 * host does not read a broken server as a clean stop. SIGINT and SIGTERM
	 * interrupt the program through `runMain` with no annotation: the default
	 * teardown reports them as 130, this one as 0.
	 */
	static readonly teardown: Runtime.Teardown = (exit, onExit) =>
		Exit.isFailure(exit) && !Cause.hasInterruptsOnly(exit.cause)
			? Runtime.defaultTeardown(exit, onExit)
			: onExit(Exit.isSuccess(exit) ? 0 : interruptExitCode(exit.cause));
}

/** The highest exit code an interrupt in `cause` is annotated with, or 0 when none is. */
const interruptExitCode = (cause: Cause.Cause<unknown>): number =>
	cause.reasons.reduce(
		(code, reason) =>
			Math.max(code, Context.getOrUndefined(Cause.reasonAnnotations(reason), Runtime.InterruptExitCode) ?? 0),
		0,
	);
