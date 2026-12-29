import { ErrorText } from "@effected/kit";
import type * as LineSplitter from "@effected/source/LineSplitter";
import { McpProtocol } from "effect/ai";
import type * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import type * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import type * as Scope from "effect/Scope";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import { isOverflow, overflowMessage, splitLines } from "./internal/boundedLines.js";
import type { ClientInfo } from "./internal/wire.js";
import {
	DEFAULT_CLIENT_INFO,
	frame,
	initializeParams,
	isJsonRpcMessage,
	isResponse,
	isStateless,
	parseFrame,
	requestKey,
} from "./internal/wire.js";
import { McpTestFailure } from "./McpTestFailure.js";
import type { JsonRpcMessage, ServedResource, ServedTool } from "./McpWire.js";
import { ToolFailure } from "./ToolFailure.js";

/** The generic tag `Object.prototype.toString` answers with: a value with no string form of its own. */
const GENERIC_STRING = /^\[object [^\]]*\]$/;

/**
 * One captured console argument as text, as close to what the console would show as a runtime-free rendering gets,
 * and never throwing.
 *
 * @remarks
 * A harness records what the server would have printed, so the record must not lose what the console shows. Hence
 * the order: a value's own string form first (`String(error)` is `Error: boom`, where `ErrorText.describe` would keep
 * only `boom`, and it is the same for any object carrying a `message`), then JSON for an array or a plain object,
 * whose string form is `1,2` or `[object Object]`. `ErrorText.describe` is the last resort for a value whose string
 * form throws and which has no JSON: an object with no prototype has no `toString`, and `String` throws on it inside
 * the server's own console call.
 */
const showArg = (arg: unknown): string => {
	if (typeof arg === "string") return arg;
	if (typeof arg !== "object" || arg === null) return ErrorText.describe(arg);
	try {
		if (!Array.isArray(arg)) {
			const text = String(arg);
			if (!GENERIC_STRING.test(text)) return text;
		}
	} catch {
		// No usable string form: try JSON.
	}
	try {
		const json = JSON.stringify(arg);
		if (json !== undefined) return json;
	} catch {
		// A cycle, a bigint or a throwing getter: describe it some other way.
	}
	return ErrorText.describe(arg);
};

/**
 * Options for {@link McpHarness.make}.
 *
 * @public
 */
export interface McpHarnessOptions<S = never> {
	/** The revision this client speaks. Defaults to `McpProtocol.v2025_11_25`; a stateless adapter switches to `server/discover` and per-request `_meta`. */
	readonly protocol?: McpProtocol.ProtocolAdapter | undefined;
	/** The `clientInfo` sent in `initialize` and in stateless `_meta`. */
	readonly clientInfo?: { readonly name: string; readonly version: string } | undefined;
	/** Capture the server's console so logs are asserted, not printed. Defaults to `true`. */
	readonly captureLogs?: boolean | undefined;
	/**
	 * Treat any stdout line that is not JSON-RPC as a defect. Defaults to `true`. A line longer than core's stdio frame
	 * cap (16 Mi UTF-16 code units) counts as one, as soon as it passes the cap, and is never held whole either way.
	 */
	readonly strictStdout?: boolean | undefined;
	/**
	 * A pre-built context of the services the server needs, provided to it as built.
	 *
	 * @remarks
	 * Build the services once, seed them from the test, and pass them here: the tools then read the instance the test
	 * wrote to, where providing the services' layer instead would build a second one. The harness's queue-backed
	 * `Stdio` always serves the server, because the services are provided outside it: a `Stdio` in the context,
	 * such as a platform layer's real process one, never reaches the server. The type removes `S` from the
	 * server's requirements.
	 */
	readonly services?: Context.Context<S> | undefined;
}

interface HarnessParts {
	readonly protocol: McpProtocol.ProtocolAdapter;
	readonly initialize: Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly initializeWith: (protocolVersion: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly discover: Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly request: (method: string, params?: unknown) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly startRequest: (
		method: string,
		params?: unknown,
	) => Effect.Effect<
		{ readonly id: number; readonly response: Effect.Effect<JsonRpcMessage, McpTestFailure> },
		McpTestFailure
	>;
	readonly notify: (method: string, params?: unknown) => Effect.Effect<void>;
	readonly callTool: (name: string, args?: unknown) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly listTools: Effect.Effect<ReadonlyArray<ServedTool>, McpTestFailure>;
	readonly listResources: Effect.Effect<ReadonlyArray<ServedResource>, McpTestFailure>;
	readonly readResource: (uri: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly sendRaw: (message: unknown) => Effect.Effect<void>;
	readonly awaitOutboundMethod: (method: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly sentSoFar: Effect.Effect<ReadonlyArray<unknown>>;
	readonly receivedSoFar: Effect.Effect<ReadonlyArray<JsonRpcMessage>>;
	readonly settle: Effect.Effect<void, McpTestFailure>;
	readonly receivedCount: (method: string) => Effect.Effect<number, McpTestFailure>;
	readonly stderrSoFar: Effect.Effect<string>;
	readonly consoleLogSoFar: Effect.Effect<ReadonlyArray<string>>;
	readonly close: Effect.Effect<void>;
	readonly stop: Effect.Effect<void>;
}

/**
 * An in-process MCP client for a real server layer, over queue-backed stdio.
 *
 * @remarks
 * Builds your server with a queue-backed `Stdio.layerTest` that satisfies the
 * server's `Stdio` requirement, so tests see the exact served schemas and wire
 * results a real client would, with no child and no sockets. Pass the server
 * WITHOUT a `Stdio` of its own: a `Stdio` the server provides internally wins,
 * and talks to the real terminal. A bundled platform layer such as
 * `NodeServices.layer` (`@effect/platform-node`) brings its own `Stdio` along
 * with `FileSystem`, `Path`, `ChildProcessSpawner`, `Crypto` and `Terminal` —
 * providing it to the server loses `Stdio` the same way, and every wait
 * hangs to timeout with no error naming why. Compose the individual layers
 * the server needs instead and leave `Stdio` out; this harness supplies it.
 *
 * The server is built with a fresh layer memo map, never the ambient one, so
 * a harness made under another stdio server's `Effect.provide` still serves
 * its own. Never pass a server layer that provides a layer the test also
 * provides and then reads — `McpHarness.make(server.pipe(Layer.provide(AppLayer)))`
 * under `Effect.provide(AppLayer)` builds `AppLayer` twice, so the tools write
 * to one instance and the test reads the other. Leave the service in the
 * server layer's requirements and provide it once from the test, or build it
 * once and pass `Layer.succeed(Tag, value)`.
 *
 * - Responses are matched by id, so notifications may interleave freely.
 * - Every response wait and `awaitOutboundMethod` fails with `ServerStopped`
 *   when the server stops, and dies when `strictStdout` sees a line that is
 *   not JSON-RPC or is longer than core's stdio frame cap. `stop` stops the server at once; `close` ends stdin and lets
 *   in-flight requests answer first, so only `stop` releases a wait on a
 *   request that never completes.
 * - With `captureLogs`, the server's console is captured: `stderrSoFar`
 *   holds stderr writes and every log line, and `consoleLogSoFar` holds
 *   anything that went through `console.log`, which in a real server is
 *   the wire. Assert it empty.
 * - On a stateful revision (the default `2025-11-25`), send `initialize`
 *   first. `ping` is the exception: the server answers it `{}` before
 *   initialization, so it is written. Every other request before
 *   `initialize` fails with `NotInitialized` and is never written: the
 *   server would only answer an opaque refusal,
 *   `-32602 Invalid request metadata` when a stateless adapter is listed
 *   first (as in `McpStdio.protocols`), or `-32603 Internal error` when
 *   only stateful revisions are served.
 *
 * @example
 * ```ts
 * import { McpHarness } from "@effected/mcp-kit/testing";
 * import { Effect } from "effect";
 *
 * // `ServerLayer` is the server's layer, built without its own `Stdio`.
 * const program = Effect.gen(function* () {
 * 	const harness = yield* McpHarness.make(ServerLayer);
 * 	yield* harness.initialize;
 * 	const tools = yield* harness.listTools;
 * 	return tools.map((tool) => tool.name);
 * }).pipe(Effect.scoped);
 * ```
 *
 * Services the test also seeds go in `options.services`, built once. End the
 * session with `harness.close` (the server answers what is in flight, then
 * stops) or, when a request may never complete, `harness.stop` (the server is
 * interrupted at once):
 *
 * ```ts
 * import { McpHarness } from "@effected/mcp-kit/testing";
 * import { Context, Effect } from "effect";
 *
 * // `Database` is a service the server's tools need, and the test seeds it.
 * const program = Effect.gen(function* () {
 * 	const database = yield* makeDatabase;
 * 	const harness = yield* McpHarness.make(ServerLayer, { services: Context.make(Database, database) });
 * 	yield* harness.initialize;
 * 	yield* harness.stop;
 * }).pipe(Effect.scoped);
 * ```
 *
 * @public
 */
export class McpHarness {
	/** The revision this client speaks. */
	readonly protocol: McpProtocol.ProtocolAdapter;
	/**
	 * `initialize`, then `notifications/initialized` only when the response carries no error; `server/discover` on a
	 * stateless revision. Call it first on a stateful revision. Returns the whole response, so a refused `initialize`
	 * is data: assert its JSON-RPC `error`.
	 */
	readonly initialize: Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/**
	 * `initialize` asking for `protocolVersion` instead of the harness's own
	 * revision, then `notifications/initialized` only when the response
	 * carries no error. Returns the whole response: assert the negotiated
	 * `result.protocolVersion`, or the JSON-RPC `error`.
	 *
	 * @remarks
	 * It moves between stateful revisions only. A stateful server never
	 * refuses a version: it counter-offers its latest stateful revision, so
	 * asking for an unknown one, or for the stateless `2026-07-28`, comes back
	 * as `2025-11-25`. On a harness made with a stateless revision the server
	 * does not serve `initialize` at all, and the response is a JSON-RPC
	 * `-32601` "Method not found" error, with no `notifications/initialized`
	 * sent after it.
	 */
	readonly initializeWith: (protocolVersion: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** `server/discover`. */
	readonly discover: Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** Send a request and wait for its response. */
	readonly request: (method: string, params?: unknown) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** Send a request now; wait for its response later. Fails with `NotInitialized`, sending nothing, on a stateful revision before `initialize` (`ping` excepted). */
	readonly startRequest: (
		method: string,
		params?: unknown,
	) => Effect.Effect<
		{ readonly id: number; readonly response: Effect.Effect<JsonRpcMessage, McpTestFailure> },
		McpTestFailure
	>;
	/** Send a notification. */
	readonly notify: (method: string, params?: unknown) => Effect.Effect<void>;
	/** `tools/call`, returning the whole response: a JSON-RPC error is data here. */
	readonly callTool: (name: string, args?: unknown) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** `tools/list`'s tools; a JSON-RPC error fails with `ErrorResponse`. */
	readonly listTools: Effect.Effect<ReadonlyArray<ServedTool>, McpTestFailure>;
	/** `resources/list`'s resources; a JSON-RPC error fails with `ErrorResponse`. */
	readonly listResources: Effect.Effect<ReadonlyArray<ServedResource>, McpTestFailure>;
	/** `resources/read`, returning the whole response. */
	readonly readResource: (uri: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** Write any value as one newline-framed line. Never gated; a raw `initialize` counts as sent. */
	readonly sendRaw: (message: unknown) => Effect.Effect<void>;
	/** The next server-initiated frame with this method, skipping and keeping others; fails with `ServerStopped` once the server stops. */
	readonly awaitOutboundMethod: (method: string) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** Every frame written to the server's stdin so far, in order, as the JSON-parsed bytes written (a snapshot the caller's later mutations cannot reach): requests, notifications and `sendRaw` values. */
	readonly sentSoFar: Effect.Effect<ReadonlyArray<unknown>>;
	/**
	 * Every frame the server has sent on its own so far, in order: its notifications and its requests to the client,
	 * never a response to a request of this harness. A snapshot, and reading it consumes nothing.
	 *
	 * @remarks
	 * It is separate from {@link McpHarness.awaitOutboundMethod}: a frame that call has returned is still listed
	 * here, and a frame listed here can still be awaited. It holds what has arrived, which may be less than what the
	 * server is about to send: run {@link McpHarness.settle} first, or use {@link McpHarness.receivedCount}.
	 */
	readonly receivedSoFar: Effect.Effect<ReadonlyArray<JsonRpcMessage>>;
	/**
	 * Waits until the server has written what it had already started to send. Use it before asserting on
	 * {@link McpHarness.receivedSoFar}, above all before asserting that something was NOT sent.
	 *
	 * @remarks
	 * It reads no clock and never sleeps. It sends `ping` requests one at a time and returns after two in a row came
	 * back with no new server-initiated frame before them. A response is written after the frames the server wrote
	 * before it, and every one of those is recorded by the time the response is returned, so each ping is a barrier:
	 * a notification the server had queued when the ping was sent is ahead of the ping's answer.
	 *
	 * What it cannot see is work the server starts later of its own accord: a timer, a fiber waiting on IO, a
	 * handler still running. Wait for that work's own signal first (the response of the request that causes it, or
	 * {@link McpHarness.awaitOutboundMethod} for its first frame), then settle.
	 *
	 * The pings appear in {@link McpHarness.sentSoFar}. It fails with `ServerStopped` when the server stops. `ping`
	 * is answered before `initialize`, so it can run at any point of a session.
	 */
	readonly settle: Effect.Effect<void, McpTestFailure>;
	/**
	 * How many frames with this method the server has sent on its own since the harness was made, counted after
	 * {@link McpHarness.settle}. The count is cumulative, and consumes nothing: assert the total, or the difference
	 * between two calls.
	 *
	 * @example
	 * ```ts
	 * import type { McpHarness } from "@effected/mcp-kit/testing";
	 * import { Effect } from "effect";
	 *
	 * declare const harness: McpHarness;
	 *
	 * const program = Effect.gen(function* () {
	 * 	yield* harness.callTool("add_note", { id: "a" });
	 * 	return yield* harness.receivedCount("notifications/resources/list_changed"); // 1
	 * });
	 * ```
	 */
	readonly receivedCount: (method: string) => Effect.Effect<number, McpTestFailure>;
	/** Everything written to stderr, plus every captured log line. */
	readonly stderrSoFar: Effect.Effect<string>;
	/**
	 * Every captured `console.log`, `info` or `debug` call, its arguments joined with a space, each rendered close to
	 * what the console would show: a string as itself, a value with its own string form as that form (an `Error` as
	 * `Error: boom`, a number, a date), an array or a plain object as JSON (`{"message":"x"}`, not just `x`).
	 *
	 * @remarks
	 * Rendering never throws inside the server's own call. A value whose string form throws (an object with no
	 * prototype, a throwing `toString`) and has no JSON falls back to `ErrorText.describe` from `@effected/kit`.
	 */
	readonly consoleLogSoFar: Effect.Effect<ReadonlyArray<string>>;
	/**
	 * End stdin, as a client disconnecting does. The server drains first:
	 * requests already in flight still answer, and the server stops once they
	 * have, so a wait on a request that never completes keeps waiting. Use
	 * {@link McpHarness.stop} to end the server regardless.
	 */
	readonly close: Effect.Effect<void>;
	/**
	 * Interrupt the server without draining, as a client killing the process
	 * does: every pending response wait and `awaitOutboundMethod` fails with
	 * `ServerStopped`.
	 */
	readonly stop: Effect.Effect<void>;

	private constructor(parts: HarnessParts) {
		this.protocol = parts.protocol;
		this.initialize = parts.initialize;
		this.initializeWith = parts.initializeWith;
		this.discover = parts.discover;
		this.request = parts.request;
		this.startRequest = parts.startRequest;
		this.notify = parts.notify;
		this.callTool = parts.callTool;
		this.listTools = parts.listTools;
		this.listResources = parts.listResources;
		this.readResource = parts.readResource;
		this.sendRaw = parts.sendRaw;
		this.awaitOutboundMethod = parts.awaitOutboundMethod;
		this.sentSoFar = parts.sentSoFar;
		this.receivedSoFar = parts.receivedSoFar;
		this.settle = parts.settle;
		this.receivedCount = parts.receivedCount;
		this.stderrSoFar = parts.stderrSoFar;
		this.consoleLogSoFar = parts.consoleLogSoFar;
		this.close = parts.close;
		this.stop = parts.stop;
	}

	/** Build `server` over queue-backed stdio and return a client for it; fails with the layer's own error if it cannot build. */
	static readonly make = <ROut, E, R, S = never>(
		server: Layer.Layer<ROut, E, R>,
		options: McpHarnessOptions<S> = {},
	): Effect.Effect<McpHarness, E, Scope.Scope | Exclude<R, Stdio.Stdio | S>> =>
		Effect.gen(function* () {
			const protocol = options.protocol ?? McpProtocol.v2025_11_25;
			const clientInfo: ClientInfo = options.clientInfo ?? DEFAULT_CLIENT_INFO;
			const strictStdout = options.strictStdout ?? true;
			const stdin = yield* Queue.unbounded<Uint8Array, Cause.Done>();
			const stdout = yield* Queue.unbounded<string | Uint8Array, Cause.Done>();
			const inbound = yield* Queue.unbounded<JsonRpcMessage>();
			const retained: Array<JsonRpcMessage> = [];
			// Every server-initiated frame, kept for `receivedSoFar`: `inbound` and `retained` are consumed by waits.
			const received: Array<JsonRpcMessage> = [];
			const waiters = new Map<string, Deferred.Deferred<JsonRpcMessage>>();
			const stderr: Array<string> = [];
			const consoleLog: Array<string> = [];
			const ready = yield* Deferred.make<void, E>();
			const stopped = yield* Deferred.make<never, McpTestFailure>();
			const corrupt = yield* Deferred.make<never>();
			const encoder = new TextEncoder();
			const stdoutDecoder = new TextDecoder();
			const stderrDecoder = new TextDecoder();
			let nextId = 1;

			const stdio = Stdio.layerTest({
				stdin: Stream.fromQueue(stdin),
				// biome-ignore lint/suspicious/useIterableCallbackReturn: Sink.forEach's callback returns an Effect, not an Array#forEach value
				stdout: () => Sink.forEach((chunk: string | Uint8Array) => Queue.offer(stdout, chunk)),
				stderr: () =>
					// biome-ignore lint/suspicious/useIterableCallbackReturn: Sink.forEach's callback returns an Effect, not an Array#forEach value
					Sink.forEach((chunk: string | Uint8Array) =>
						Effect.sync(() => {
							stderr.push(typeof chunk === "string" ? chunk : stderrDecoder.decode(chunk, { stream: true }));
						}),
					),
			});
			const ambient = yield* Console.Console;
			const show = (args: ReadonlyArray<unknown>): string => args.map(showArg).join(" ");
			const toStdout = (...args: ReadonlyArray<unknown>): void => {
				consoleLog.push(show(args));
			};
			const toStderr = (...args: ReadonlyArray<unknown>): void => {
				stderr.push(`${show(args)}\n`);
			};
			const captured: Console.Console = {
				...ambient,
				log: toStdout,
				info: toStdout,
				debug: toStdout,
				error: toStderr,
				warn: toStderr,
			};
			const withLogs =
				options.captureLogs === false
					? server.pipe(Layer.provide(stdio))
					: server.pipe(Layer.provide(stdio), Layer.provide(Layer.succeed(Console.Console, captured)));
			// Services are provided OUTSIDE the harness's Stdio, so a Stdio among them cannot shadow it. The cast:
			// the type cannot see that the context supplies S.
			const provided = (
				options.services === undefined ? withLogs : withLogs.pipe(Layer.provide(Layer.succeedContext(options.services)))
			) as Layer.Layer<ROut, E, Exclude<R, Stdio.Stdio | S>>;

			const route = (line: string): Effect.Effect<void> => {
				const parsed = parseFrame(line);
				if (!isJsonRpcMessage(parsed)) {
					return strictStdout
						? Effect.asVoid(
								Deferred.die(
									corrupt,
									new Error(`stdout carried a line that is not JSON-RPC: ${ToolFailure.truncate(line)}`),
								),
							)
						: Effect.void;
				}
				if (isResponse(parsed)) {
					const key = requestKey(parsed.id);
					const waiter = waiters.get(key);
					if (waiter !== undefined) {
						waiters.delete(key);
						return Effect.asVoid(Deferred.succeed(waiter, parsed));
					}
				}
				if (typeof parsed.method === "string") received.push(parsed);
				return Effect.asVoid(Queue.offer(inbound, parsed));
			};
			// A line past core's stdio frame cap is never held whole: it arrives as one overflow, routed as a line that is
			// not JSON-RPC (a defect of the pending waits under strictStdout, dropped otherwise).
			const routeOverflow = (overflow: LineSplitter.LineOverflow): Effect.Effect<void> =>
				strictStdout ? Effect.asVoid(Deferred.die(corrupt, new Error(overflowMessage(overflow)))) : Effect.void;
			const router = yield* Stream.fromQueue(stdout).pipe(
				Stream.map((chunk) => (typeof chunk === "string" ? chunk : stdoutDecoder.decode(chunk, { stream: true }))),
				splitLines(),
				Stream.runForEach((line) =>
					isOverflow(line) ? routeOverflow(line) : line.length === 0 ? Effect.void : route(line),
				),
				Effect.forkScoped,
			);

			// A fresh memo map, never the ambient one: core's stdio protocol layer is a
			// module constant, so a build that forks an enclosing memo map (Layer.build
			// does) would reuse an ambient server's protocol and never read this stdin.
			const serverFiber = yield* Effect.flatMap(Effect.scope, (scope) =>
				Layer.buildWithMemoMap(provided, Layer.makeMemoMapUnsafe(), scope),
			).pipe(
				Effect.andThen(Deferred.succeed(ready, undefined)),
				Effect.andThen(Effect.never),
				Effect.scoped,
				Effect.onExit((exit) =>
					Effect.andThen(
						Exit.isFailure(exit) ? Deferred.failCause(ready, exit.cause) : Effect.void,
						// Route everything the server wrote before it stopped — a draining
						// server's last responses — before any wait sees ServerStopped.
						Queue.end(stdout).pipe(
							Effect.andThen(Fiber.await(router)),
							Effect.andThen(
								Deferred.fail(
									stopped,
									new McpTestFailure({ reason: "ServerStopped", message: "the server stopped before it responded" }),
								),
							),
						),
					),
				),
				Effect.forkScoped,
			);
			yield* Deferred.await(ready);

			// Every wait races the stop and corrupt signals, so none can outlive the server.
			const stopAware = <A>(wait: Effect.Effect<A, McpTestFailure>): Effect.Effect<A, McpTestFailure> =>
				Effect.raceAllFirst([wait, Deferred.await(stopped), Deferred.await(corrupt)]);
			const awaitResponse = (
				waiter: Deferred.Deferred<JsonRpcMessage>,
			): Effect.Effect<JsonRpcMessage, McpTestFailure> =>
				Effect.suspend(() =>
					Deferred.isDoneUnsafe(waiter) ? Deferred.await(waiter) : stopAware(Deferred.await(waiter)),
				);
			// A stateful revision refuses every request before `initialize` except `ping`,
			// which it answers `{}`, with an opaque -32602 or -32603 depending on the
			// protocol list; fail those fast, naming the missing step.
			const stateful = !isStateless(protocol);
			let initializeSent = false;
			const sent: Array<unknown> = [];
			const sendRaw = (message: unknown): Effect.Effect<void> =>
				Effect.suspend(() => {
					const line = JSON.stringify(message);
					// Recorded from the bytes written, so mutating the caller's object afterwards changes nothing.
					const written: unknown = line === undefined ? undefined : JSON.parse(line);
					sent.push(written);
					if (isJsonRpcMessage(written) && written.method === "initialize") initializeSent = true;
					return Effect.asVoid(Queue.offer(stdin, encoder.encode(`${line}\n`)));
				});
			const startRequest = (method: string, params?: unknown) =>
				Effect.gen(function* () {
					if (stateful && !initializeSent && method !== "initialize" && method !== "ping") {
						return yield* new McpTestFailure({
							reason: "NotInitialized",
							message: `${method} was not sent: call initialize first on stateful protocol ${protocol.protocolVersion}`,
						});
					}
					const id = nextId++;
					const waiter = yield* Deferred.make<JsonRpcMessage>();
					waiters.set(requestKey(id), waiter);
					yield* sendRaw(frame(protocol, clientInfo, method, params, id));
					return { id, response: awaitResponse(waiter) };
				});
			const request = (method: string, params?: unknown) =>
				Effect.flatMap(startRequest(method, params), (started) => started.response);
			const notify = (method: string, params?: unknown) => sendRaw(frame(protocol, clientInfo, method, params));
			const discover = request("server/discover", {});
			// No notifications/initialized after a refused initialize, as McpProcess.handshake.
			const initializeWith = (protocolVersion: string) =>
				Effect.gen(function* () {
					const response = yield* request("initialize", { ...initializeParams(protocol, clientInfo), protocolVersion });
					if (response.error === undefined) yield* notify("notifications/initialized");
					return response;
				});
			const initialize = isStateless(protocol) ? discover : initializeWith(protocol.protocolVersion);
			const listTools = Effect.flatMap(request("tools/list"), (response) =>
				response.error === undefined
					? Effect.succeed((response.result as { readonly tools: ReadonlyArray<ServedTool> }).tools)
					: Effect.fail(
							new McpTestFailure({
								reason: "ErrorResponse",
								message: `tools/list failed: ${ToolFailure.truncate(JSON.stringify(response.error))}`,
							}),
						),
			);
			const listResources = Effect.flatMap(request("resources/list"), (response) =>
				response.error === undefined
					? Effect.succeed((response.result as { readonly resources: ReadonlyArray<ServedResource> }).resources)
					: Effect.fail(
							new McpTestFailure({
								reason: "ErrorResponse",
								message: `resources/list failed: ${ToolFailure.truncate(JSON.stringify(response.error))}`,
							}),
						),
			);
			const awaitOutboundMethod = (method: string): Effect.Effect<JsonRpcMessage, McpTestFailure> =>
				Effect.suspend(() => {
					const index = retained.findIndex((message) => message.method === method);
					if (index !== -1) return Effect.succeed(retained.splice(index, 1)[0] as JsonRpcMessage);
					return stopAware(
						Effect.gen(function* () {
							while (true) {
								const message = yield* Queue.take(inbound);
								if (message.method === method) return message;
								retained.push(message);
							}
						}),
					);
				});

			// Two quiet round trips in a row: the frames a ping overtook are recorded before its response is returned.
			const settle = Effect.gen(function* () {
				let quiet = 0;
				while (quiet < 2) {
					const before = received.length;
					yield* request("ping");
					quiet = received.length === before ? quiet + 1 : 0;
				}
			});
			const receivedCount = (method: string) =>
				Effect.map(settle, () => received.filter((message) => message.method === method).length);

			return new McpHarness({
				protocol,
				initialize,
				initializeWith,
				discover,
				request,
				startRequest,
				notify,
				callTool: (name, args) => request("tools/call", { name, arguments: args ?? {} }),
				listTools,
				listResources,
				readResource: (uri) => request("resources/read", { uri }),
				sendRaw,
				awaitOutboundMethod,
				sentSoFar: Effect.sync(() => [...sent]),
				receivedSoFar: Effect.sync(() => [...received]),
				settle,
				receivedCount,
				stderrSoFar: Effect.sync(() => stderr.join("")),
				consoleLogSoFar: Effect.sync(() => [...consoleLog]),
				close: Effect.asVoid(Queue.end(stdin)),
				stop: Fiber.interrupt(serverFiber),
			});
		});
}
