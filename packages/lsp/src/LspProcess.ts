import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";
import { frameDetail, frameOutput, isLspMessage, notJsonRpc, stderrOutput, truncate } from "./internal/messages.js";
import { LspFrame, LspFrameError } from "./LspFrame.js";
import type { LspMessage } from "./LspMessage.js";
import { LspTestFailure } from "./LspTestFailure.js";

const concat = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
	const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.length;
	}
	return bytes;
};

/**
 * Options for {@link LspProcess.stderrUntil}.
 *
 * @public
 */
export interface LspProcessStderrUntilOptions {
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
 * One workspace folder of `initialize`'s `workspaceFolders`: the LSP specification's `WorkspaceFolder`.
 *
 * @public
 */
export interface LspWorkspaceFolder {
	/** The folder's URI, a `file:` URI for a local folder (`LspUri.fromPath` builds one). */
	readonly uri: string;
	/** The folder's name in the user interface. */
	readonly name: string;
}

/**
 * The `initialize` request's parameters, for {@link LspProcess.handshake}.
 *
 * @public
 */
export interface LspHandshakeOptions {
	/** `initialize`'s `rootUri`. Defaults to `null`: no workspace folder. */
	readonly rootUri?: string | null;
	/** `initialize`'s `processId`. Defaults to `null`, so the server never watches a client process for liveness. */
	readonly processId?: number | null;
	/** The client capabilities `initialize` announces. Defaults to `{}`. */
	readonly capabilities?: { readonly [key: string]: unknown };
	/** `initialize`'s `initializationOptions`; omitted from the request unless given. */
	readonly initializationOptions?: unknown;
	/**
	 * `initialize`'s `workspaceFolders`, as an editor such as VS Code sends them; omitted from the request unless given.
	 *
	 * @remarks
	 * The specification reads the three states apart: omitted, the client does not support workspace folders; `null`,
	 * it supports them but has none open; an array, the folders open. Give `rootUri` too for a server that reads only
	 * the deprecated root.
	 */
	readonly workspaceFolders?: ReadonlyArray<LspWorkspaceFolder> | null;
}

/**
 * The id-1 `initialize` request for `options`, shared with `LspProbe`.
 *
 * @internal
 */
export const initializeRequest = (options: LspHandshakeOptions) => ({
	jsonrpc: "2.0",
	id: 1,
	method: "initialize",
	params: {
		processId: options.processId ?? null,
		rootUri: options.rootUri ?? null,
		capabilities: options.capabilities ?? {},
		...(options.initializationOptions === undefined ? {} : { initializationOptions: options.initializationOptions }),
		...(options.workspaceFolders === undefined ? {} : { workspaceFolders: options.workspaceFolders }),
	},
});

/** The id of `message` when it is an `initialize` request, so its answer can mark the server connected. */
const initializeId = (message: unknown): string | number | undefined => {
	if (typeof message !== "object" || message === null) return undefined;
	const { method, id } = message as { readonly method?: unknown; readonly id?: unknown };
	return method === "initialize" && (typeof id === "string" || typeof id === "number") ? id : undefined;
};

/** @internal */
export interface ProcessParts {
	readonly send: (message: unknown) => Effect.Effect<void>;
	readonly sendRaw: (bytes: string | Uint8Array) => Effect.Effect<void>;
	readonly nextMessage: Effect.Effect<LspMessage, LspTestFailure>;
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<{ readonly response: LspMessage; readonly seen: ReadonlyArray<LspMessage> }, LspTestFailure>;
	readonly closeStdin: Effect.Effect<void>;
	readonly exitCode: Effect.Effect<number, PlatformError.PlatformError>;
	readonly stderrSoFar: Effect.Effect<string>;
	readonly stderrUntil: (
		predicate: (stderr: string) => boolean,
		options: LspProcessStderrUntilOptions,
	) => Effect.Effect<string, LspTestFailure>;
	readonly stderrFinal: Effect.Effect<string>;
	readonly stdoutSoFar: Effect.Effect<Uint8Array>;
	readonly stdoutFinal: Effect.Effect<Uint8Array>;
	readonly assertOnlyFrames: Effect.Effect<ReadonlyArray<LspMessage>, LspTestFailure>;
	readonly handshake: (options?: LspHandshakeOptions) => Effect.Effect<LspMessage, LspTestFailure>;
	readonly connected: Effect.Effect<boolean>;
	readonly pid: number;
	readonly kill: (signal?: ChildProcess.Signal) => Effect.Effect<void, PlatformError.PlatformError>;
}

/**
 * A spawned Language Server bin a test writes `Content-Length` frames to
 * while it runs — the LSP twin of `@effected/mcp-kit/testing`'s `McpProcess`.
 *
 * @remarks
 * Build the command in the test file with `execPath` and an explicit `env`:
 * `ChildProcess.make(process.execPath, [bin, "--stdio"], { env })`. The child
 * lives for the scope `spawn` runs in, and is killed when it closes.
 *
 * - `nextMessage` fails `StreamEnded` once stdout ends — a stream that ends
 *   inside a frame included — so a child that exits early fails the test
 *   instead of hanging it. Bytes that are not a frame fail `InvalidFrame`; a
 *   frame whose body is not a JSON-RPC 2.0 message fails `NotJsonRpc`.
 * - `send` writes one frame with `LspFrame.encode` from the main entry, so `Content-Length`
 *   counts bytes; `sendRaw` writes a string or bytes exactly as given, for a
 *   malformed frame or one frame split across writes.
 * - `readUntilResponse` reads past notifications and server requests to the
 *   response with the matching id, and returns what it saw.
 * - `closeStdin` is `Queue.end`, so every frame already sent is delivered
 *   before stdin closes. The specification makes a server exit on the `exit`
 *   notification with stdin still open; close stdin only to test a client
 *   disconnect.
 * - Every stdout byte is kept, apart from the decoder: `stdoutSoFar` and
 *   `stdoutFinal` return it raw, and `assertOnlyFrames` proves it held
 *   nothing but well-formed frames, even after the decoder has failed.
 *
 * @example
 * ```ts
 * import { LspProcess } from "@effected/lsp/testing";
 * import { Effect } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * const program = Effect.gen(function* () {
 * 	const server = yield* LspProcess.spawn(ChildProcess.make(process.execPath, ["./bin/lsp.js", "--stdio"]));
 * 	yield* server.send({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
 * 	const { response } = yield* server.readUntilResponse(1);
 * 	yield* server.send({ jsonrpc: "2.0", method: "initialized", params: {} });
 * 	yield* server.send({ jsonrpc: "2.0", id: 2, method: "shutdown" });
 * 	yield* server.readUntilResponse(2);
 * 	yield* server.send({ jsonrpc: "2.0", method: "exit" });
 * 	const exitCode = yield* server.exitCode;
 * 	// Stdout carried nothing but frames: no stray log line before, between or after them.
 * 	yield* server.assertOnlyFrames;
 * 	return { response, exitCode };
 * }).pipe(Effect.scoped);
 * // Requires a `ChildProcessSpawner` from the platform layer.
 * ```
 *
 * @public
 */
export class LspProcess {
	/**
	 * Write one message to the child's stdin as a `Content-Length` frame.
	 *
	 * @remarks
	 * Never fails. A frame sent after `closeStdin` is dropped, and a write the
	 * child can no longer receive fails the stdin pump instead; the next
	 * `StreamEnded` message names that failure.
	 */
	readonly send: (message: unknown) => Effect.Effect<void>;
	/**
	 * Write `bytes` to the child's stdin exactly as given: a string as UTF-8,
	 * bytes unchanged, with no framing added.
	 *
	 * @remarks
	 * For frames `send` cannot produce: a header without `Content-Length`, a
	 * body that is not JSON, or one frame split across several writes,
	 * including mid-character by passing bytes. Never fails, on the same terms
	 * as `send`.
	 */
	readonly sendRaw: (bytes: string | Uint8Array) => Effect.Effect<void>;
	/**
	 * The next message on stdout.
	 *
	 * @remarks
	 * Fails `StreamEnded` once stdout ends, including inside a frame;
	 * `InvalidFrame` when stdout carried bytes that are not a frame (a log
	 * line on the wire); `NotJsonRpc` for a well-framed body that is not a
	 * JSON-RPC 2.0 message. A frame failure is final: every later read fails
	 * the same way.
	 */
	readonly nextMessage: Effect.Effect<LspMessage, LspTestFailure>;
	/** Read messages up to and including the response with this id; `seen` holds every message read, the response last. */
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<{ readonly response: LspMessage; readonly seen: ReadonlyArray<LspMessage> }, LspTestFailure>;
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
	 * Fails `StreamEnded` when stderr ends (the child exited) without the
	 * predicate holding, and `TimedOut` once `options.timeout` passes; both
	 * carry the stderr seen so far on `stderr`, never in the message. Reach for it whenever a report
	 * lands on a later tick than the messages a test reads, such as a crash
	 * guard's report once the server is serving. `options.timeout` is real
	 * time: run the test under `it.live`.
	 */
	readonly stderrUntil: (
		predicate: (stderr: string) => boolean,
		options: LspProcessStderrUntilOptions,
	) => Effect.Effect<string, LspTestFailure>;
	/** Everything written to stderr, once stderr has ended. Waits for the child to exit. */
	readonly stderrFinal: Effect.Effect<string>;
	/** Every byte written to stdout so far, undecoded. */
	readonly stdoutSoFar: Effect.Effect<Uint8Array>;
	/** Every byte written to stdout, once stdout has ended. Waits for the child to exit. */
	readonly stdoutFinal: Effect.Effect<Uint8Array>;
	/**
	 * Wait for stdout to end, then prove it carried nothing but well-formed
	 * `Content-Length` frames of JSON-RPC 2.0 messages, and return those
	 * messages.
	 *
	 * @remarks
	 * The stdout hygiene check: a stray byte before the first frame, between
	 * two frames or after the last fails `InvalidFrame`, whose message names
	 * the stream offset and whose `stdout` quotes the offending bytes; so does
	 * a stream that ends inside a frame. A well-framed body that is not JSON-RPC fails
	 * `NotJsonRpc`. It reads the raw capture, not `nextMessage`'s queue, so
	 * the messages a test already read are still checked. It waits for the
	 * child to exit: send `exit` (or close stdin) first.
	 */
	readonly assertOnlyFrames: Effect.Effect<ReadonlyArray<LspMessage>, LspTestFailure>;
	/**
	 * Send `initialize` (id 1), read its response, and send `initialized` when it succeeded; answers the response.
	 *
	 * @remarks
	 * The opening every client makes, and the first moment a test can see the server serving: once it answers,
	 * {@link LspProcess.connected} is `true`. A refused `initialize` is still a response, sent no `initialized`:
	 * assert `response.error === undefined`. Use ids of 2 or more for your own requests.
	 */
	readonly handshake: (options?: LspHandshakeOptions) => Effect.Effect<LspMessage, LspTestFailure>;
	/**
	 * Whether the server has answered an `initialize` request without an error: the request sent by
	 * {@link LspProcess.handshake} or by `send`, its response read by any reader.
	 *
	 * @remarks
	 * A server is serving once its transport reads stdin, but nothing on the wire shows that moment; its answer to
	 * `initialize` is the earliest a client can observe. `false` until a reader has read that response, so a test that
	 * waits for it reads the response first.
	 */
	readonly connected: Effect.Effect<boolean>;
	/** The child's process id, for a signal {@link LspProcess.kill} does not send, such as one that does not end it. */
	readonly pid: number;
	/**
	 * Send `signal` (`SIGTERM` by default) to the child and wait for it to exit.
	 *
	 * @remarks
	 * It waits with no time limit, so send only a signal the server ends on; a server that ignores it holds the test
	 * to the runner's timeout. Read the exit afterwards with {@link LspProcess.exitCode}, which fails for a process the
	 * signal itself ended rather than one that exited on it. To send a signal that does not end the process, use
	 * `process.kill(server.pid, signal)` in the test.
	 */
	readonly kill: (signal?: ChildProcess.Signal) => Effect.Effect<void, PlatformError.PlatformError>;

	private constructor(parts: ProcessParts) {
		this.send = parts.send;
		this.sendRaw = parts.sendRaw;
		this.nextMessage = parts.nextMessage;
		this.readUntilResponse = parts.readUntilResponse;
		this.closeStdin = parts.closeStdin;
		this.exitCode = parts.exitCode;
		this.stderrSoFar = parts.stderrSoFar;
		this.stderrUntil = parts.stderrUntil;
		this.stderrFinal = parts.stderrFinal;
		this.stdoutSoFar = parts.stdoutSoFar;
		this.stdoutFinal = parts.stdoutFinal;
		this.assertOnlyFrames = parts.assertOnlyFrames;
		this.handshake = parts.handshake;
		this.connected = parts.connected;
		this.pid = parts.pid;
		this.kill = parts.kill;
	}

	/** Spawn `command` for the life of the current scope. */
	static readonly spawn = (
		command: ChildProcess.Command,
	): Effect.Effect<LspProcess, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope> =>
		Effect.map(spawnParts(command), (parts) => new LspProcess(parts));
}

/**
 * Options for {@link spawnParts}: how a `StreamEnded` failure is worded.
 *
 * @internal
 */
export interface SpawnPartsOptions {
	/** What the reader was waiting for, read when stdout ends. Defaults to "the expected message". */
	readonly pending?: Effect.Effect<string>;
	/**
	 * Wait for the child's exit code and its whole stderr before failing
	 * `StreamEnded`, and fold both in. Only safe under an outer timeout: a
	 * child that closes stdout and keeps running would hold the read.
	 */
	readonly settle?: boolean;
}

/**
 * The machinery behind {@link LspProcess.spawn}, shared with `LspProbe` so
 * there is one stdout reader.
 *
 * @internal
 */
export const spawnParts = (
	command: ChildProcess.Command,
	options: SpawnPartsOptions = {},
): Effect.Effect<ProcessParts, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope> =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		const handle = yield* spawner.spawn(command);
		const encoder = new TextEncoder();

		// Stdin: the pump's failure (EPIPE once the child is gone) is recorded,
		// not raised, so `send` stays never-failing and StreamEnded reports it.
		const stdin = yield* Queue.unbounded<Uint8Array, Cause.Done>();
		const pumpFailure = yield* Ref.make<string | undefined>(undefined);
		yield* Stream.run(Stream.fromQueue(stdin), handle.stdin).pipe(
			Effect.catch((error) => Ref.set(pumpFailure, error.message)),
			Effect.forkScoped,
		);

		// Stdout: one reader keeps every raw byte and hands the chunks on to the
		// decoder, so the capture runs to the end even after a frame error
		// stops decoding.
		const raw: Array<Uint8Array> = [];
		const stdoutDone = yield* Deferred.make<void>();
		const chunks = yield* Queue.unbounded<Uint8Array, PlatformError.PlatformError | Cause.Done>();
		yield* handle.stdout.pipe(
			Stream.runForEach((chunk) => {
				raw.push(chunk);
				return Effect.asVoid(Queue.offer(chunks, chunk));
			}),
			Effect.matchEffect({ onFailure: (error) => Queue.fail(chunks, error), onSuccess: () => Queue.end(chunks) }),
			Effect.ensuring(Deferred.succeed(stdoutDone, undefined)),
			Effect.forkScoped,
		);
		const inbox = yield* Queue.unbounded<unknown, LspFrameError | PlatformError.PlatformError | Cause.Done>();
		yield* LspFrame.decodeStream(Stream.fromQueue(chunks)).pipe(
			Stream.runForEach((message) => Effect.asVoid(Queue.offer(inbox, message))),
			Effect.matchEffect({ onFailure: (error) => Queue.fail(inbox, error), onSuccess: () => Queue.end(inbox) }),
			Effect.forkScoped,
		);
		const stdoutSoFar = Effect.sync(() => concat(raw));
		const stdoutFinal = Effect.andThen(Deferred.await(stdoutDone), stdoutSoFar);

		// Stderr: a SubscriptionRef, so stderrUntil wakes on each chunk rather than polling.
		const stderr = yield* SubscriptionRef.make<StderrState>({ text: "", done: false });
		const stderrDone = yield* Deferred.make<void>();
		yield* Stream.decodeText(handle.stderr).pipe(
			Stream.runForEach((text) =>
				SubscriptionRef.update(stderr, (sofar) => ({ text: sofar.text + text, done: false })),
			),
			Effect.ignore,
			Effect.ensuring(
				Effect.andThen(
					SubscriptionRef.update(stderr, (sofar) => ({ text: sofar.text, done: true })),
					Deferred.succeed(stderrDone, undefined),
				),
			),
			Effect.forkScoped,
		);
		const stderrSoFar = Effect.map(SubscriptionRef.get(stderr), (state) => state.text);
		const stderrFinal = Effect.andThen(Deferred.await(stderrDone), stderrSoFar);
		const stderrUntil = (predicate: (stderr: string) => boolean, until: LspProcessStderrUntilOptions) =>
			SubscriptionRef.changes(stderr).pipe(
				Stream.filter((state) => state.done || predicate(state.text)),
				Stream.runHead,
				Effect.flatMap((found) => {
					const state = Option.getOrElse(found, (): StderrState => ({ text: "", done: true }));
					return predicate(state.text)
						? Effect.succeed(state.text)
						: Effect.fail(
								LspTestFailure.make({
									reason: "StreamEnded",
									message: "the server's stderr ended before it matched",
									...stderrOutput(state.text),
								}),
							);
				}),
				Effect.timeoutOrElse({
					duration: until.timeout,
					orElse: () =>
						Effect.flatMap(stderrSoFar, (text) =>
							Effect.fail(
								LspTestFailure.make({
									reason: "TimedOut",
									message: `the server's stderr did not match within ${Duration.format(Duration.fromInputUnsafe(until.timeout))}`,
									...stderrOutput(text),
								}),
							),
						),
				}),
			);

		// `frame` is the frame error of a stream that ended inside a frame: its excerpt is stdout, kept off the message.
		const ended = (why: string, frame?: LspFrameError) =>
			Effect.gen(function* () {
				const pending = options.pending === undefined ? "the expected message" : yield* options.pending;
				const pump = yield* Ref.get(pumpFailure);
				const pumpText = pump === undefined ? "" : `; stdin pump failed: ${truncate(pump)}`;
				if (options.settle === true) {
					// Once stdout has ended the exit code and stderr are settling; fold
					// them in, for a caller that holds no handle to read them.
					const code = yield* Effect.match(handle.exitCode, {
						onFailure: (error) => `unknown (${error.message})`,
						onSuccess: (exitCode) => String(Number(exitCode)),
					});
					const text = yield* stderrFinal;
					return yield* LspTestFailure.make({
						reason: "StreamEnded",
						message: `the server's stdout ${why} before ${pending}; the server exited with code ${code}${pumpText}`,
						...stderrOutput(text),
						...(frame === undefined ? {} : frameOutput(frame)),
					});
				}
				const text = yield* stderrSoFar;
				return yield* LspTestFailure.make({
					reason: "StreamEnded",
					message: `the server's stdout ${why} before ${pending}${pumpText}`,
					...stderrOutput(text),
					...(frame === undefined ? {} : frameOutput(frame)),
				});
			});
		// The ids of every `initialize` sent; a successful answer to one marks the server connected.
		const initializeIds = new Set<string | number>();
		const connected = yield* Ref.make(false);
		const nextMessage: Effect.Effect<LspMessage, LspTestFailure> = Queue.take(inbox).pipe(
			Effect.catch((error) =>
				Cause.isDone(error)
					? ended("ended")
					: error instanceof LspFrameError
						? error.code === "Truncated"
							? ended(`ended inside a frame (${frameDetail(error)})`, error)
							: Effect.fail(
									LspTestFailure.make({
										reason: "InvalidFrame",
										message: `the server's stdout is not LSP frames: ${frameDetail(error)}`,
										...frameOutput(error),
									}),
								)
						: ended(`failed to read (${error.message})`),
			),
			Effect.flatMap((message) => (isLspMessage(message) ? Effect.succeed(message) : Effect.fail(notJsonRpc(message)))),
			Effect.tap((message) =>
				message.method === undefined &&
				message.error === undefined &&
				message.id !== undefined &&
				message.id !== null &&
				initializeIds.has(message.id)
					? Ref.set(connected, true)
					: Effect.void,
			),
		);
		const readUntilResponse = (id: string | number) =>
			Effect.gen(function* () {
				const seen: Array<LspMessage> = [];
				while (true) {
					const message = yield* nextMessage;
					seen.push(message);
					if (message.method === undefined && message.id === id) return { response: message, seen };
				}
			});

		const assertOnlyFrames = Effect.flatMap(stdoutFinal, (bytes) => {
			const decoded = LspFrame.decodeAllResult(bytes);
			if (Result.isFailure(decoded)) {
				return Effect.fail(
					LspTestFailure.make({
						reason: "InvalidFrame",
						message: `the server's stdout carried bytes outside a well-formed frame: ${frameDetail(decoded.failure)}`,
						...frameOutput(decoded.failure),
					}),
				);
			}
			const stray = decoded.success.find((message) => !isLspMessage(message));
			return stray === undefined
				? Effect.succeed(decoded.success as ReadonlyArray<LspMessage>)
				: Effect.fail(notJsonRpc(stray));
		});

		const sendRaw = (bytes: string | Uint8Array): Effect.Effect<void> =>
			Effect.asVoid(Queue.offer(stdin, typeof bytes === "string" ? encoder.encode(bytes) : bytes));

		const send = (message: unknown): Effect.Effect<void> =>
			Effect.suspend(() => {
				const id = initializeId(message);
				if (id !== undefined) initializeIds.add(id);
				return sendRaw(LspFrame.encode(message));
			});
		const handshake = (handshakeOptions: LspHandshakeOptions = {}) =>
			Effect.gen(function* () {
				yield* send(initializeRequest(handshakeOptions));
				const { response } = yield* readUntilResponse(1);
				if (response.error === undefined) yield* send({ jsonrpc: "2.0", method: "initialized", params: {} });
				return response;
			});

		return {
			send,
			sendRaw,
			nextMessage,
			readUntilResponse,
			closeStdin: Effect.asVoid(Queue.end(stdin)),
			exitCode: Effect.map(handle.exitCode, (code) => Number(code)),
			stderrSoFar,
			stderrUntil,
			stderrFinal,
			stdoutSoFar,
			stdoutFinal,
			assertOnlyFrames,
			handshake,
			connected: Ref.get(connected),
			pid: Number(handle.pid),
			kill: (signal) => handle.kill(signal === undefined ? undefined : { killSignal: signal }),
		} satisfies ProcessParts;
	});
