/**
 * A spawned Language Server a test drives frame by frame.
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
 * @packageDocumentation
 */

import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import type * as Scope from "effect/Scope";
import type { LspTestError } from "../internal/lspTestError.js";
import type * as LspMessage from "../LspMessage.js";
import type { ProcessParts } from "./internal/process.js";
import { spawnParts } from "./internal/process.js";

/**
 * Options for {@link LspProcess.LspProcess.stderrUntil}.
 *
 * @public
 */
export interface StderrUntilOptions {
	/**
	 * How long to wait for the predicate to hold before failing with
	 * `TimedOut`. Real time: under `it.effect`'s `TestClock` it never fires,
	 * so a test that waits on stderr runs under `it.live`. Keep it below the
	 * test runner's own timeout, or the runner kills the test first.
	 */
	readonly timeout: Duration.Input;
}

/**
 * One workspace folder of `initialize`'s `workspaceFolders`: the LSP specification's `WorkspaceFolder`.
 *
 * @public
 */
export interface WorkspaceFolder {
	/** The folder's URI, a `file:` URI for a local folder (`LspUri.fromPath` builds one). */
	readonly uri: string;
	/** The folder's name in the user interface. */
	readonly name: string;
}

/**
 * The `initialize` request's parameters, for {@link LspProcess.LspProcess.handshake}.
 *
 * @public
 */
export interface HandshakeOptions {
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
	readonly workspaceFolders?: ReadonlyArray<WorkspaceFolder> | null;
}

// Assigned in the class body, which alone can reach the private constructor.
let makeProcess: (parts: ProcessParts) => LspProcess;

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
	readonly nextMessage: Effect.Effect<LspMessage.LspMessage, LspTestError>;
	/** Read messages up to and including the response with this id; `seen` holds every message read, the response last. */
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<
		{ readonly response: LspMessage.LspMessage; readonly seen: ReadonlyArray<LspMessage.LspMessage> },
		LspTestError
	>;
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
		options: StderrUntilOptions,
	) => Effect.Effect<string, LspTestError>;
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
	readonly assertOnlyFrames: Effect.Effect<ReadonlyArray<LspMessage.LspMessage>, LspTestError>;
	/**
	 * Send `initialize` (id 1), read its response, and send `initialized` when it succeeded; answers the response.
	 *
	 * @remarks
	 * The opening every client makes, and the first moment a test can see the server serving: once it answers,
	 * {@link LspProcess.LspProcess.connected} is `true`. A refused `initialize` is still a response, sent no `initialized`:
	 * assert `response.error === undefined`. Use ids of 2 or more for your own requests.
	 */
	readonly handshake: (options?: HandshakeOptions) => Effect.Effect<LspMessage.LspMessage, LspTestError>;
	/**
	 * Whether the server has answered an `initialize` request without an error: the request sent by
	 * {@link LspProcess.LspProcess.handshake} or by `send`, its response read by any reader.
	 *
	 * @remarks
	 * A server is serving once its transport reads stdin, but nothing on the wire shows that moment; its answer to
	 * `initialize` is the earliest a client can observe. `false` until a reader has read that response, so a test that
	 * waits for it reads the response first.
	 */
	readonly connected: Effect.Effect<boolean>;
	/** The child's process id, for a signal {@link LspProcess.LspProcess.kill} does not send, such as one that does not end it. */
	readonly pid: number;
	/**
	 * Send `signal` (`SIGTERM` by default) to the child and wait for it to exit.
	 *
	 * @remarks
	 * It waits with no time limit, so send only a signal the server ends on; a server that ignores it holds the test
	 * to the runner's timeout. Read the exit afterwards with {@link LspProcess.LspProcess.exitCode}, which fails for a process the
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

	static {
		makeProcess = (parts) => new LspProcess(parts);
	}
}

/**
 * Spawn `command` for the life of the current scope.
 *
 * @public
 */
export const spawn = (
	command: ChildProcess.Command,
): Effect.Effect<LspProcess, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner | Scope.Scope> =>
	Effect.map(spawnParts(command), makeProcess);
