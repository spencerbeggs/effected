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
import { LspTestError } from "../../internal/lspTestError.js";
import * as LspFrame from "../../LspFrame.js";
import type * as LspMessage from "../../LspMessage.js";
import type * as LspProcess from "../LspProcess.js";
import { frameDetail, frameOutput, isLspMessage, notJsonRpc, stderrOutput, truncate } from "./messages.js";

const concat = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
	const bytes = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
	let at = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, at);
		at += chunk.length;
	}
	return bytes;
};

/** What the stderr reader publishes: the text so far, and whether stderr has ended. */
interface StderrState {
	readonly text: string;
	readonly done: boolean;
}

/**
 * The id-1 `initialize` request for `options`, shared with `LspProbe`.
 *
 * @internal
 */
export const initializeRequest = (options: LspProcess.HandshakeOptions) => ({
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

/**
 * The members of an `LspProcess`.
 *
 * @internal
 */
export interface ProcessParts {
	readonly send: (message: unknown) => Effect.Effect<void>;
	readonly sendRaw: (bytes: string | Uint8Array) => Effect.Effect<void>;
	readonly nextMessage: Effect.Effect<LspMessage.LspMessage, LspTestError>;
	readonly readUntilResponse: (
		id: string | number,
	) => Effect.Effect<
		{ readonly response: LspMessage.LspMessage; readonly seen: ReadonlyArray<LspMessage.LspMessage> },
		LspTestError
	>;
	readonly closeStdin: Effect.Effect<void>;
	readonly exitCode: Effect.Effect<number, PlatformError.PlatformError>;
	readonly stderrSoFar: Effect.Effect<string>;
	readonly stderrUntil: (
		predicate: (stderr: string) => boolean,
		options: LspProcess.StderrUntilOptions,
	) => Effect.Effect<string, LspTestError>;
	readonly stderrFinal: Effect.Effect<string>;
	readonly stdoutSoFar: Effect.Effect<Uint8Array>;
	readonly stdoutFinal: Effect.Effect<Uint8Array>;
	readonly assertOnlyFrames: Effect.Effect<ReadonlyArray<LspMessage.LspMessage>, LspTestError>;
	readonly handshake: (options?: LspProcess.HandshakeOptions) => Effect.Effect<LspMessage.LspMessage, LspTestError>;
	readonly connected: Effect.Effect<boolean>;
	readonly pid: number;
	readonly kill: (signal?: ChildProcess.Signal) => Effect.Effect<void, PlatformError.PlatformError>;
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
 * The machinery behind `LspProcess.spawn`, shared with `LspProbe` so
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
		const inbox = yield* Queue.unbounded<unknown, LspFrame.LspFrameError | PlatformError.PlatformError | Cause.Done>();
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
		const stderrUntil = (predicate: (stderr: string) => boolean, until: LspProcess.StderrUntilOptions) =>
			SubscriptionRef.changes(stderr).pipe(
				Stream.filter((state) => state.done || predicate(state.text)),
				Stream.runHead,
				Effect.flatMap((found) => {
					const state = Option.getOrElse(found, (): StderrState => ({ text: "", done: true }));
					return predicate(state.text)
						? Effect.succeed(state.text)
						: Effect.fail(
								LspTestError.make({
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
								LspTestError.make({
									reason: "TimedOut",
									message: `the server's stderr did not match within ${Duration.format(Duration.fromInputUnsafe(until.timeout))}`,
									...stderrOutput(text),
								}),
							),
						),
				}),
			);

		// `frame` is the frame error of a stream that ended inside a frame: its excerpt is stdout, kept off the message.
		const ended = (why: string, frame?: LspFrame.LspFrameError) =>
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
					return yield* LspTestError.make({
						reason: "StreamEnded",
						message: `the server's stdout ${why} before ${pending}; the server exited with code ${code}${pumpText}`,
						...stderrOutput(text),
						...(frame === undefined ? {} : frameOutput(frame)),
					});
				}
				const text = yield* stderrSoFar;
				return yield* LspTestError.make({
					reason: "StreamEnded",
					message: `the server's stdout ${why} before ${pending}${pumpText}`,
					...stderrOutput(text),
					...(frame === undefined ? {} : frameOutput(frame)),
				});
			});
		// The ids of every `initialize` sent; a successful answer to one marks the server connected.
		const initializeIds = new Set<string | number>();
		const connected = yield* Ref.make(false);
		const nextMessage: Effect.Effect<LspMessage.LspMessage, LspTestError> = Queue.take(inbox).pipe(
			Effect.catch((error) =>
				Cause.isDone(error)
					? ended("ended")
					: error instanceof LspFrame.LspFrameError
						? error.code === "Truncated"
							? ended(`ended inside a frame (${frameDetail(error)})`, error)
							: Effect.fail(
									LspTestError.make({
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
				const seen: Array<LspMessage.LspMessage> = [];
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
					LspTestError.make({
						reason: "InvalidFrame",
						message: `the server's stdout carried bytes outside a well-formed frame: ${frameDetail(decoded.failure)}`,
						...frameOutput(decoded.failure),
					}),
				);
			}
			const stray = decoded.success.find((message) => !isLspMessage(message));
			return stray === undefined
				? Effect.succeed(decoded.success as ReadonlyArray<LspMessage.LspMessage>)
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
		const handshake = (handshakeOptions: LspProcess.HandshakeOptions = {}) =>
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
