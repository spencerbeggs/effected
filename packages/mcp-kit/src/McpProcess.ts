import type * as LineSplitter from "@effected/source/LineSplitter";
import { McpProtocol } from "effect/ai";
import type * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { isOverflow, overflowMessage, splitLines } from "./internal/boundedLines.js";
import {
	DEFAULT_CLIENT_INFO,
	STDERR_HINT,
	frame,
	initializeParams,
	isJsonRpcMessage,
	isResponse,
	isStateless,
	parseFrame,
} from "./internal/wire.js";
import { McpTestFailure } from "./McpTestFailure.js";
import type { JsonRpcMessage } from "./McpWire.js";
import { ToolFailure } from "./ToolFailure.js";

interface ProcessParts {
	readonly send: (message: unknown) => Effect.Effect<void>;
	readonly sendRaw: (text: string | Uint8Array) => Effect.Effect<void>;
	readonly nextLine: Effect.Effect<string, McpTestFailure>;
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<
		{ readonly response: JsonRpcMessage; readonly seen: ReadonlyArray<JsonRpcMessage> },
		McpTestFailure
	>;
	readonly handshake: (protocol?: McpProtocol.ProtocolAdapter) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	readonly closeStdin: Effect.Effect<void>;
	readonly exitCode: Effect.Effect<number, PlatformError.PlatformError>;
	readonly stderrSoFar: Effect.Effect<string>;
	readonly stderrUntil: (
		predicate: (stderr: string) => boolean,
		options: McpProcessStderrUntilOptions,
	) => Effect.Effect<string, McpTestFailure>;
	readonly stderrFinal: Effect.Effect<string>;
	readonly stdoutSoFar: Effect.Effect<string>;
	readonly transcript: Effect.Effect<McpProcessTranscript>;
	readonly connected: Effect.Effect<boolean>;
	readonly pid: number;
	readonly kill: (signal?: ChildProcess.Signal) => Effect.Effect<void, PlatformError.PlatformError>;
}

/** The id of `message` when it is an `initialize` request, so its answer can mark the server connected. */
const initializeId = (message: unknown): string | number | undefined => {
	if (typeof message !== "object" || message === null) return undefined;
	const { method, id } = message as { readonly method?: unknown; readonly id?: unknown };
	return method === "initialize" && (typeof id === "string" || typeof id === "number") ? id : undefined;
};

/**
 * Everything an {@link McpProcess} child wrote, as {@link McpProcess.transcript} answers it.
 *
 * @public
 */
export interface McpProcessTranscript {
	/** Every byte written to stdout, decoded as UTF-8: each line the readers took and each one still unread. */
	readonly stdout: string;
	/** Every byte written to stderr, decoded as UTF-8. */
	readonly stderr: string;
}

/**
 * Options for {@link McpProcess.stderrUntil}.
 *
 * @public
 */
export interface McpProcessStderrUntilOptions {
	/**
	 * How long to wait for the predicate to hold before failing with
	 * `TimedOut`. Real time: under `it.effect`'s `TestClock` it never fires,
	 * so a test that waits on stderr runs under `it.live`. Keep it below the
	 * test runner's own timeout, or the runner kills the test first.
	 */
	readonly timeout: Duration.Input;
}

/** What the stderr reader publishes: the text so far, and whether stderr has ended. */
interface StderrState {
	readonly text: string;
	readonly done: boolean;
}

/**
 * A spawned MCP server bin a test writes to while it runs.
 *
 * @remarks
 * Build the command in the test file with `execPath` and an explicit `env`:
 * `ChildProcess.make(process.execPath, [bin], { env })`.
 *
 * - `nextLine` fails with `StreamEnded` when stdout ends, so a child that
 *   exits early fails the test instead of hanging it.
 * - A stdout line longer than core's stdio frame cap (16 Mi UTF-16 code
 *   units) is never held whole by the readers: as soon as it passes the cap,
 *   the read that reaches it fails with `NotJsonRpc`, and the rest of that
 *   line is dropped. `stdoutSoFar` and `transcript` still record it whole.
 *   No MCP peer reads such a line as a frame, so it is a broken wire, not
 *   text to cut.
 * - `send` writes one JSON-encoded line; `sendRaw` writes a string or bytes
 *   exactly as given, for a malformed frame or one frame split across
 *   writes, even mid-character.
 * - `readUntilResponse` reads past interleaved notifications, such as
 *   `list_changed`, to the matching id and returns what it saw.
 * - `closeStdin` is `Queue.end`, never `Queue.shutdown`, so every frame
 *   already sent is delivered before stdin closes.
 * - A request in flight when stdin closes still answers from an Effect
 *   server, which drains before it exits; a server that does not drain
 *   drops it, so a portable client reads the response first.
 *
 * @example
 * ```ts
 * import { McpProcess } from "@effected/mcp-kit/testing";
 * import { Effect } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * const program = Effect.gen(function* () {
 * 	const child = yield* McpProcess.spawn(ChildProcess.make(process.execPath, ["./bin/server.js"]));
 * 	yield* child.handshake();
 * 	yield* child.send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
 * 	const { response } = yield* child.readUntilResponse(2);
 * 	yield* child.closeStdin;
 * 	return response;
 * }).pipe(Effect.scoped);
 * // Requires a `ChildProcessSpawner` from the platform layer.
 * ```
 *
 * @public
 */
export class McpProcess {
	/**
	 * Write one JSON-encoded, newline-framed message to the child's stdin.
	 *
	 * @remarks
	 * Never fails. A frame sent after `closeStdin` is dropped, and a write the
	 * child can no longer receive fails the stdin pump instead; the next
	 * `StreamEnded` message names that failure.
	 */
	readonly send: (message: unknown) => Effect.Effect<void>;
	/**
	 * Write `text` to the child's stdin exactly as given: a string as UTF-8,
	 * bytes unchanged, with no JSON encoding and no newline added.
	 *
	 * @remarks
	 * For frames `send` cannot produce: a line that is not JSON, a blank line,
	 * or one frame split across several writes, including mid-character by
	 * passing bytes. Include the `\n` yourself.
	 * Never fails, on the same terms as `send`.
	 */
	readonly sendRaw: (text: string | Uint8Array) => Effect.Effect<void>;
	/**
	 * The next non-empty stdout line; fails with `StreamEnded` once stdout ends, and with `NotJsonRpc` in place of a
	 * line longer than core's stdio frame cap.
	 */
	readonly nextLine: Effect.Effect<string, McpTestFailure>;
	/** Read JSON-RPC lines up to and including the response with this id. */
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<
		{ readonly response: JsonRpcMessage; readonly seen: ReadonlyArray<JsonRpcMessage> },
		McpTestFailure
	>;
	/**
	 * Send `initialize` (id 1), read its response, and send `notifications/initialized` when it succeeded; answers
	 * the response. On a stateless revision it sends `server/discover` (id 1) instead, and nothing after it.
	 *
	 * @remarks
	 * A refused `initialize` is still a response, sent no `notifications/initialized`: assert
	 * `response.error === undefined`. Use ids of 2 or more for your own requests.
	 */
	readonly handshake: (protocol?: McpProtocol.ProtocolAdapter) => Effect.Effect<JsonRpcMessage, McpTestFailure>;
	/** End stdin after every frame already sent. */
	readonly closeStdin: Effect.Effect<void>;
	/** Wait for the child to exit. */
	readonly exitCode: Effect.Effect<number, PlatformError.PlatformError>;
	/** Everything written to stderr so far. */
	readonly stderrSoFar: Effect.Effect<string>;
	/**
	 * Wait until everything written to stderr so far satisfies `predicate`,
	 * and return that text.
	 *
	 * @remarks
	 * Event-driven: the predicate is checked against the current text at once,
	 * then again on every chunk the child writes, never on a polling timer.
	 * Fails with `StreamEnded` when stderr ends (the child exited) without the
	 * predicate holding, and with `TimedOut` once `options.timeout` passes;
	 * both messages carry the stderr seen so far. Reach for it whenever a
	 * report lands on a later tick than the responses a test reads, such as
	 * `McpGuard`'s `injectCrash: { at: "connected" }` report, instead of
	 * reading `stderrSoFar` once. `options.timeout` is real time: run the test
	 * under `it.live`.
	 */
	readonly stderrUntil: (
		predicate: (stderr: string) => boolean,
		options: McpProcessStderrUntilOptions,
	) => Effect.Effect<string, McpTestFailure>;
	/** Everything written to stderr, once stderr has ended. Waits for the child to exit. */
	readonly stderrFinal: Effect.Effect<string>;
	/**
	 * Everything written to stdout so far, decoded as UTF-8: every line {@link McpProcess.nextLine} and the other
	 * readers took, and every one not read yet, newlines and blank lines included.
	 *
	 * @remarks
	 * The record is kept beside the line reader, so it holds a line past core's stdio frame cap whole even though the
	 * readers drop it.
	 */
	readonly stdoutSoFar: Effect.Effect<string>;
	/**
	 * Everything the child wrote to stdout and to stderr, once both have ended. Waits for the child to exit.
	 *
	 * @remarks
	 * For a "stdout stays JSON-RPC" test: split `stdout` on newlines and check every non-empty line, the ones a
	 * reader already took included, while `stderr` shows where the logs went.
	 */
	readonly transcript: Effect.Effect<McpProcessTranscript>;
	/**
	 * Whether the server has answered an `initialize` request without an error: the request sent by
	 * {@link McpProcess.handshake} or by `send`, its response read by any reader.
	 *
	 * @remarks
	 * A server is serving once its transport reads stdin, but nothing on the wire shows that moment; its answer to
	 * `initialize` is the earliest a client can observe, and the moment to send a crash injected at `"connected"`.
	 * `false` until a reader has read that response, so a test that waits for it reads the response first. The
	 * stateless revision has no `initialize`: a `server/discover` handshake leaves it `false`. The same contract as
	 * `@effected/lsp/testing`'s `LspProcess.LspProcess.connected`.
	 */
	readonly connected: Effect.Effect<boolean>;
	/** The child's process id, for a signal {@link McpProcess.kill} does not send, such as one that does not end it. */
	readonly pid: number;
	/**
	 * Send `signal` (`SIGTERM` by default) to the child and wait for it to exit.
	 *
	 * @remarks
	 * For a test of what a server does on a signal, such as flushing its telemetry on `SIGTERM`. It waits with no time
	 * limit, so send only a signal the server ends on; a server that ignores it holds the test to the runner's
	 * timeout. Read the exit afterwards with {@link McpProcess.exitCode}, which fails for a process the signal itself
	 * ended rather than one that exited on it. To send a signal that does not end the process, use
	 * `process.kill(server.pid, signal)` in the test.
	 */
	readonly kill: (signal?: ChildProcess.Signal) => Effect.Effect<void, PlatformError.PlatformError>;

	private constructor(parts: ProcessParts) {
		this.send = parts.send;
		this.sendRaw = parts.sendRaw;
		this.nextLine = parts.nextLine;
		this.readUntilResponse = parts.readUntilResponse;
		this.handshake = parts.handshake;
		this.closeStdin = parts.closeStdin;
		this.exitCode = parts.exitCode;
		this.stderrSoFar = parts.stderrSoFar;
		this.stderrUntil = parts.stderrUntil;
		this.stderrFinal = parts.stderrFinal;
		this.stdoutSoFar = parts.stdoutSoFar;
		this.transcript = parts.transcript;
		this.connected = parts.connected;
		this.pid = parts.pid;
		this.kill = parts.kill;
	}

	/** Spawn `command` for the life of the current scope. */
	static readonly spawn = (
		command: ChildProcess.Command,
	): Effect.Effect<McpProcess, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope> =>
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const handle = yield* spawner.spawn(command);
			const encoder = new TextEncoder();

			const stdin = yield* Queue.unbounded<Uint8Array, Cause.Done>();
			// The pump's failure (EPIPE once the child is gone) is recorded, not
			// raised: `send` stays never-failing and StreamEnded reports it.
			const stdinFailure = yield* Ref.make<string | undefined>(undefined);
			yield* Stream.run(Stream.fromQueue(stdin), handle.stdin).pipe(
				Effect.catch((error) => Ref.set(stdinFailure, error.message)),
				Effect.forkScoped,
			);

			// Bounded: a line past core's stdio frame cap is queued as an overflow, never held whole.
			const lines = yield* Queue.unbounded<string | LineSplitter.LineOverflow, Cause.Done>();
			// The transcript is kept before the line splitter, so it holds every byte, a line the readers drop included.
			const stdoutText = yield* Ref.make("");
			const stdoutDone = yield* Deferred.make<void>();
			yield* Stream.decodeText(handle.stdout).pipe(
				Stream.tap((text) => Ref.update(stdoutText, (sofar) => sofar + text)),
				splitLines(),
				Stream.runForEach((line) => (line === "" ? Effect.void : Effect.asVoid(Queue.offer(lines, line)))),
				Effect.ensuring(Effect.andThen(Queue.end(lines), Deferred.succeed(stdoutDone, undefined))),
				Effect.forkScoped,
			);

			// A SubscriptionRef so stderrUntil wakes on each chunk rather than polling.
			const stderr = yield* SubscriptionRef.make<StderrState>({ text: "", done: false });
			const stderrDone = yield* Deferred.make<void>();
			yield* Stream.decodeText(handle.stderr).pipe(
				Stream.runForEach((text) =>
					SubscriptionRef.update(stderr, (sofar) => ({ text: sofar.text + text, done: false })),
				),
				Effect.ensuring(
					Effect.andThen(
						SubscriptionRef.update(stderr, (sofar) => ({ text: sofar.text, done: true })),
						Deferred.succeed(stderrDone, undefined),
					),
				),
				Effect.forkScoped,
			);
			const stderrText = Effect.map(SubscriptionRef.get(stderr), (state) => state.text);
			const stderrUntil = (predicate: (stderr: string) => boolean, options: McpProcessStderrUntilOptions) =>
				SubscriptionRef.changes(stderr).pipe(
					Stream.filter((state) => state.done || predicate(state.text)),
					Stream.runHead,
					Effect.flatMap((found) => {
						const state = Option.getOrElse(found, (): StderrState => ({ text: "", done: true }));
						return predicate(state.text)
							? Effect.succeed(state.text)
							: Effect.fail(
									new McpTestFailure({
										reason: "StreamEnded",
										message: `the server's stderr ended before it matched; stderr: ${ToolFailure.truncate(state.text, ToolFailure.ENGINE_ECHO_LIMIT)}`,
									}),
								);
					}),
					Effect.timeoutOrElse({
						duration: options.timeout,
						orElse: () =>
							Effect.flatMap(stderrText, (text) =>
								Effect.fail(
									new McpTestFailure({
										reason: "TimedOut",
										message: `the server's stderr did not match within ${Duration.format(Duration.fromInputUnsafe(options.timeout))}; stderr so far: ${ToolFailure.truncate(text, ToolFailure.ENGINE_ECHO_LIMIT)}`,
									}),
								),
							),
					}),
				);

			const taken = Queue.take(lines).pipe(
				Effect.catch(() =>
					Effect.flatMap(Ref.get(stdinFailure), (pump) =>
						Effect.fail(
							new McpTestFailure({
								reason: "StreamEnded",
								message: `the server's stdout ended before the expected line${STDERR_HINT}${
									pump === undefined ? "" : `; stdin pump failed: ${ToolFailure.truncate(pump)}`
								}`,
							}),
						),
					),
				),
			);
			// The ids of every `initialize` sent; a successful answer to one marks the server connected.
			const initializeIds = new Set<string | number>();
			const connected = yield* Ref.make(false);
			const markIfConnected = (line: string): Effect.Effect<void> => {
				if (initializeIds.size === 0) return Effect.void;
				const message = parseFrame(line);
				return isJsonRpcMessage(message) &&
					isResponse(message) &&
					message.error === undefined &&
					initializeIds.has(message.id)
					? Ref.set(connected, true)
					: Effect.void;
			};
			const nextLine: Effect.Effect<string, McpTestFailure> = Effect.flatMap(taken, (line) =>
				isOverflow(line)
					? Effect.fail(new McpTestFailure({ reason: "NotJsonRpc", message: overflowMessage(line) }))
					: Effect.as(markIfConnected(line), line),
			);
			const readUntilResponse = (id: string | number) =>
				Effect.gen(function* () {
					const seen: Array<JsonRpcMessage> = [];
					while (true) {
						const line = yield* nextLine;
						const message = parseFrame(line);
						if (!isJsonRpcMessage(message)) {
							return yield* new McpTestFailure({
								reason: "NotJsonRpc",
								message: `stdout carried a line that is not JSON-RPC: ${ToolFailure.truncate(line)}`,
							});
						}
						seen.push(message);
						if (isResponse(message) && message.id === id) return { response: message, seen };
					}
				});
			const sendRaw = (text: string | Uint8Array): Effect.Effect<void> =>
				Effect.asVoid(Queue.offer(stdin, typeof text === "string" ? encoder.encode(text) : text));
			const send = (message: unknown): Effect.Effect<void> =>
				Effect.suspend(() => {
					const id = initializeId(message);
					if (id !== undefined) initializeIds.add(id);
					return sendRaw(`${JSON.stringify(message)}\n`);
				});
			const handshake = (protocol: McpProtocol.ProtocolAdapter = McpProtocol.v2025_11_25) =>
				Effect.gen(function* () {
					if (isStateless(protocol)) {
						yield* send(frame(protocol, DEFAULT_CLIENT_INFO, "server/discover", {}, 1));
						return (yield* readUntilResponse(1)).response;
					}
					yield* send(
						frame(protocol, DEFAULT_CLIENT_INFO, "initialize", initializeParams(protocol, DEFAULT_CLIENT_INFO), 1),
					);
					const { response } = yield* readUntilResponse(1);
					if (response.error === undefined)
						yield* send(frame(protocol, DEFAULT_CLIENT_INFO, "notifications/initialized", undefined));
					return response;
				});

			return new McpProcess({
				send,
				sendRaw,
				nextLine,
				readUntilResponse,
				handshake,
				closeStdin: Effect.asVoid(Queue.end(stdin)),
				exitCode: Effect.map(handle.exitCode, (code) => Number(code)),
				stderrSoFar: stderrText,
				stderrUntil,
				stderrFinal: Effect.andThen(Deferred.await(stderrDone), stderrText),
				stdoutSoFar: Ref.get(stdoutText),
				transcript: Effect.andThen(
					Effect.all([Deferred.await(stdoutDone), Deferred.await(stderrDone)]),
					Effect.all({ stdout: Ref.get(stdoutText), stderr: stderrText }),
				),
				connected: Ref.get(connected),
				pid: Number(handle.pid),
				kill: (signal) => handle.kill(signal === undefined ? undefined : { killSignal: signal }),
			});
		});
}
