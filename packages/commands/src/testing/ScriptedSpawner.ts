import * as Deferred from "effect/Deferred";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PlatformError from "effect/PlatformError";
import type { CommandLine } from "effect/process";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Redacted from "effect/Redacted";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

/**
 * One chunk of a scripted stream, given as a list in a {@link ScriptedSpawner.ScriptResult}'s
 * `stdout` or `stderr`: text (encoded as UTF-8) or raw bytes, emitted as it
 * is, or `{ data, delay }` to emit `data` once `delay` has passed.
 *
 * @remarks
 * Each chunk reaches the reader as a separate chunk, so a line can be split
 * across two, or a multi-byte character across a chunk boundary. A `delay`
 * runs on the Effect `Clock`, so a `TestClock` drives it and no test waits in
 * real time. It is counted from the moment the stream emitted the chunk
 * before it (from the moment the stream is first read, for the first), so the
 * delays of one stream add up. stdout and stderr keep separate schedules, and
 * the handle's `all` merges the two as their chunks arrive when either has a
 * delay, or serves stdout then stderr when neither does. A kill does not cut
 * a chunk still to come, the shape of a child whose descendant holds its pipes
 * open.
 *
 * @public
 */
export type ScriptChunk = string | Uint8Array | { readonly data: string | Uint8Array; readonly delay: Duration.Input };

/**
 * One scripted outcome for a spawned command.
 *
 * @remarks
 * A completed run is an object of optional fields — `stdout` and `stderr`
 * default to empty, `exit` to `0`, so `{}` scripts a silent success. Either
 * stream may be raw bytes (a `Uint8Array`) rather than text, for output that
 * is not valid UTF-8, or a list of {@link ScriptedSpawner.ScriptChunk}s, each emitted as its
 * own chunk and any of them after a delay on the Effect `Clock`. Setting
 * `hang: true` makes the handle's `exitCode` never resolve until the handle is
 * killed, which exercises a caller-supplied timeout (pair it with `TestClock`
 * from `effect/testing`). A kill ends a hanging process as `Signaled` with the
 * signal sent, unless `trap` lists that signal: a trapped signal is recorded
 * and the process runs on, the shape of a child that ignores `SIGTERM`.
 * `SIGKILL` cannot be trapped. A process that does not hang has ended at its
 * spawn, as far as `kill` and `isRunning` can tell: a delayed chunk does not
 * hold its exit (pair delays with `hang` for a child still running while it
 * writes).
 * Setting `signal` scripts a process a signal ended, as a platform backend
 * reports one: `exitStatus` resolves to `Signaled` with that signal and
 * `exitCode` fails with a `PlatformError`, so `exit` is ignored. Both streams
 * still serve their scripted output first. `hang` wins over `signal`.
 * Returning a `PlatformError` instead fails the spawn itself — the shape of an
 * absent executable ({@link ScriptedSpawner.notFound}) or a permission failure
 * ({@link ScriptedSpawner.permissionDenied}).
 *
 * @public
 */
export type ScriptResult =
	| {
			readonly stdout?: string | Uint8Array | ReadonlyArray<ScriptChunk>;
			readonly stderr?: string | Uint8Array | ReadonlyArray<ScriptChunk>;
			readonly exit?: number;
			readonly signal?: ChildProcess.Signal;
			readonly hang?: boolean;
			readonly trap?: ReadonlyArray<ChildProcess.Signal>;
	  }
	| PlatformError.PlatformError;

/**
 * The script a {@link ScriptedSpawner.ScriptedSpawner} answers spawns from: the executable and
 * argv in, a {@link ScriptedSpawner.ScriptResult} out. A `Redacted` argument reaches the script
 * as its placeholder (`"<redacted>"`), never its value; the {@link ScriptedSpawner.SpawnRecord}
 * keeps the `Redacted` itself.
 *
 * @public
 */
export type SpawnScript = (command: string, args: ReadonlyArray<string>) => ScriptResult;

/**
 * What the scripted spawner observed for one spawn, in call order.
 *
 * @remarks
 * `cwd`, `env` and `extendEnv` are conveniences lifted from `options`, which
 * carries the full `ChildProcess.CommandOptions` exactly as the spawner
 * received them. A spawn is recorded when it *runs* — a failed spawn (the
 * script returned a `PlatformError`) is still a record, which is what makes
 * probe-counting assertions honest.
 *
 * @public
 */
export interface SpawnRecord {
	/** The executable. */
	readonly command: string;
	/**
	 * The argv, exactly as spawned: a `Redacted` argument stays `Redacted`, so a
	 * record never holds a secret as plain text and a test can assert one was
	 * passed redacted.
	 */
	readonly args: ReadonlyArray<CommandLine.Word>;
	/** `options.cwd`, when one was set. */
	readonly cwd: string | undefined;
	/** `options.env`, when one was set; a `Redacted` value stays `Redacted`. */
	readonly env: Record<string, string | Redacted.Redacted<string> | undefined> | undefined;
	/** `options.extendEnv`, when one was set. */
	readonly extendEnv: boolean | undefined;
	/** The full `ChildProcess.CommandOptions` as the spawner received them. */
	readonly options: ChildProcess.CommandOptions;
	/** Set when the handle's `unref` effect actually RAN (not merely was built). */
	readonly unrefed: boolean;
	/**
	 * The signals the handle's `kill` delivered to the running process, in call order (`SIGTERM` for a kill that
	 * names none). A trapped signal is delivered and listed; a kill of a process that has already ended delivers
	 * nothing, fails, and is not listed.
	 */
	readonly kills: ReadonlyArray<ChildProcess.Signal>;
}

// The raw bytes of one chunk: text is UTF-8 encoded, bytes pass through.
const raw = (data: string | Uint8Array): Uint8Array =>
	typeof data === "string" ? new TextEncoder().encode(data) : data;

// One scripted stream as its chunks, in the order they are emitted.
const chunksOf = (output: string | Uint8Array | ReadonlyArray<ScriptChunk> | undefined): ReadonlyArray<ScriptChunk> =>
	output === undefined ? [] : typeof output === "string" || output instanceof Uint8Array ? [output] : output;

// Whether a chunk waits on the Clock before it is emitted.
const isDelayed = (chunk: ScriptChunk): chunk is Exclude<ScriptChunk, string | Uint8Array> =>
	typeof chunk !== "string" && !(chunk instanceof Uint8Array);

// Implementation of the byte streams a handle serves: one chunk each, a delayed one emitted after its sleep, and
// an empty one dropped, as a pipe delivers no empty read.
const bytes = (chunks: ReadonlyArray<ScriptChunk>): Stream.Stream<Uint8Array, PlatformError.PlatformError> =>
	Stream.fromIterable(chunks).pipe(
		Stream.mapEffect((chunk) =>
			isDelayed(chunk) ? Effect.as(Effect.sleep(chunk.delay), raw(chunk.data)) : Effect.succeed(raw(chunk)),
		),
		Stream.filter((chunk) => chunk.length > 0),
	);

// A ChildProcess system error: ScriptedSpawner.notFound / permissionDenied, and a kill of a process that has ended.
const processError = (
	tag: "NotFound" | "PermissionDenied" | "Unknown",
	method: "spawn" | "kill",
	description: string,
): PlatformError.PlatformError => PlatformError.systemError({ _tag: tag, module: "ChildProcess", method, description });

// Assigned in the class body, which alone can reach the private constructor.
let makeSpawner: (
	layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>,
	spawns: ReadonlyArray<SpawnRecord>,
) => ScriptedSpawner;

/**
 * A scripted `ChildProcessSpawner` test double: script each spawn's outcome,
 * read back what was spawned.
 *
 * @remarks
 * `Run` is deliberately free functions over core's `ChildProcessSpawner` —
 * there is no runner service in this package to stub, so the seam a test
 * replaces is the spawner itself. Hand-scripting core's contract means
 * implementing every field of `ChildProcessSpawner.makeHandle` in every suite;
 * this double packages that once. It is the test-side analogue of `makeTest`
 * on a service: it implements nothing for production — it *provides* core's
 * own service, answering from the caller's script.
 *
 * Every recorder is `Effect.suspend`/`Effect.sync`-wrapped, so a spawn is
 * recorded when the effect RUNS, never when it is merely constructed — an
 * eager recorder reports calls that never happened.
 *
 * **Limitation:** only standard commands are scripted. A piped command
 * (`ChildProcess.pipeTo`) reaching the spawner dies with a clear message —
 * script each side separately, or run the pipeline e2e against a real
 * platform layer.
 *
 * @example
 * ```ts
 * import { Run } from "@effected/commands";
 * import { ScriptedSpawner } from "@effected/commands/testing";
 * import { Effect } from "effect";
 * import { ChildProcess } from "effect/process";
 *
 * // One call scripts the whole spawner contract:
 * const spawner = ScriptedSpawner.make((command, args) =>
 *   command === "git" ? { stdout: "abc123\n" } : ScriptedSpawner.notFound(command),
 * );
 *
 * const program = Run.text(ChildProcess.make("git", ["rev-parse", "HEAD"])).pipe(
 *   Effect.provide(spawner.layer),
 * );
 *
 * const sha = await Effect.runPromise(program); // "abc123"
 * // spawner.spawns[0]?.command === "git"
 * // spawner.spawns[0]?.args     — ["rev-parse", "HEAD"]
 * ```
 *
 * @public
 */
export class ScriptedSpawner {
	/** A Layer providing core's `ChildProcessSpawner`, answering from the script. */
	readonly layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>;
	/** The spawns observed so far, in call order. Reads live — assert after running. */
	readonly spawns: ReadonlyArray<SpawnRecord>;

	private constructor(layer: Layer.Layer<ChildProcessSpawner.ChildProcessSpawner>, spawns: ReadonlyArray<SpawnRecord>) {
		this.layer = layer;
		this.spawns = spawns;
	}

	static {
		makeSpawner = (layer, spawns) => new ScriptedSpawner(layer, spawns);
	}
}

/**
 * A scripted spawner: `script` receives the executable and argv of each
 * spawn and returns either a completed-run {@link ScriptedSpawner.ScriptResult} or a
 * `PlatformError` to fail the spawn with.
 *
 * @remarks
 * The handle a completed run serves reports `pid` `4242`, `isRunning`
 * `false` (`true` for a `hang: true` process until a kill ends it), and
 * drains `stdin`; `exitCode` resolves to the scripted `exit` (under
 * `hang: true`, only once a kill ends the process, and then it fails as
 * for `signal`), and `exitStatus` to the same code as an
 * `Exited` status. Under `signal`, `exitStatus` resolves to a `Signaled`
 * status and `exitCode` fails with an `Unknown` `PlatformError` naming the
 * signal. Running the handle's `unref` — as `Run.detach` does — flips the
 * record's `unrefed` flag.
 *
 * `kill` of a running process records its signal in the record's `kills`
 * and returns at once; it ignores `forceKillAfter`, so a test of an
 * escalation drives it from the caller's side. Killing a `hang: true`
 * process with a signal its `trap` does not list settles its `exitStatus`
 * as `Signaled` with that signal. Killing a process that has already ended
 * (one that does not hang, or a hanging one a kill already ended) fails
 * with an `Unknown` `PlatformError` from `kill`, records nothing and
 * changes nothing, as core's Node backend answers a kill once the child's
 * exit is recorded: no signal reaches it. A caller that kills whatever
 * the state ignores the failure or reads `isRunning` first.
 *
 * @public
 */
export const make = (script: SpawnScript): ScriptedSpawner => {
	const spawns: Array<SpawnRecord> = [];
	const layer = Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make((command) => {
			if (!ChildProcess.isStandardCommand(command)) {
				return Effect.die(
					new Error(
						"ScriptedSpawner scripts standard commands only — a piped command (ChildProcess.pipeTo) reached the spawner. Script each side separately, or run the pipeline e2e against a real platform layer.",
					),
				);
			}
			return Effect.suspend(() => {
				const kills: Array<ChildProcess.Signal> = [];
				const record = {
					command: command.command,
					args: command.args,
					cwd: command.options.cwd,
					env: command.options.env,
					extendEnv: command.options.extendEnv,
					options: command.options,
					unrefed: false,
					kills,
				};
				spawns.push(record);
				const result = script(
					command.command,
					command.args.map((arg) => (Redacted.isRedacted(arg) ? String(arg) : arg)),
				);
				if (result instanceof PlatformError.PlatformError) {
					return Effect.fail(result);
				}
				// A hanging process ends only when a kill it does not trap settles this.
				const killed = Deferred.makeUnsafe<ChildProcessSpawner.ExitStatus>();
				const running = (): boolean => result.hang === true && !Deferred.isDoneUnsafe(killed);
				const outChunks = chunksOf(result.stdout);
				const errChunks = chunksOf(result.stderr);
				const stdout = bytes(outChunks);
				const stderr = bytes(errChunks);
				const exitStatus: Effect.Effect<ChildProcessSpawner.ExitStatus> =
					result.hang === true
						? Deferred.await(killed)
						: Effect.succeed(
								result.signal === undefined
									? { _tag: "Exited", code: ChildProcessSpawner.ExitCode(result.exit ?? 0) }
									: { _tag: "Signaled", signal: result.signal },
							);
				return Effect.succeed(
					ChildProcessSpawner.makeHandle({
						pid: ChildProcessSpawner.ProcessId(4242),
						// Core's backends derive the code from the status and fail it on a signal.
						exitCode: Effect.flatMap(exitStatus, (status) =>
							status._tag === "Exited"
								? Effect.succeed(status.code)
								: Effect.fail(
										PlatformError.systemError({
											_tag: "Unknown",
											module: "ChildProcess",
											method: "exitCode",
											description: `Process interrupted due to receipt of signal: '${status.signal}'`,
										}),
									),
						),
						exitStatus,
						isRunning: Effect.sync(running),
						kill: (options) =>
							Effect.suspend(() => {
								// Core's Node backend fails a kill once the exit is recorded, and signals nothing.
								if (!running())
									return Effect.fail(
										processError("Unknown", "kill", `kill ${command.command}: the process has already ended`),
									);
								const signal = options?.killSignal ?? "SIGTERM";
								kills.push(signal);
								if (signal === "SIGKILL" || !(result.trap ?? []).includes(signal)) {
									Deferred.doneUnsafe(killed, Effect.succeed({ _tag: "Signaled", signal }));
								}
								return Effect.void;
							}),
						stdin: Sink.drain,
						stdout,
						stderr,
						all:
							outChunks.some(isDelayed) || errChunks.some(isDelayed)
								? Stream.merge(stdout, stderr)
								: Stream.concat(stdout, stderr),
						getInputFd: () => Sink.drain,
						getOutputFd: () => Stream.empty,
						// `unref` yields a Reref effect; the record flips when unref RUNS.
						unref: Effect.sync(() => {
							record.unrefed = true;
							return Effect.void;
						}),
					}),
				);
			});
		}),
	);
	return makeSpawner(layer, spawns);
};

/**
 * `PlatformError` for an executable that is not on PATH — the shape the
 * platform backend maps ENOENT to, and the shape `ToolDiscovery` classifies
 * as "absent".
 *
 * @public
 */
export const notFound = (command: string): PlatformError.PlatformError =>
	processError("NotFound", "spawn", `spawn ${command} ENOENT`);

/**
 * `PlatformError` for a spawn that failed for a reason other than absence —
 * the tool exists but could not be run.
 *
 * @public
 */
export const permissionDenied = (command: string): PlatformError.PlatformError =>
	processError("PermissionDenied", "spawn", `spawn ${command} EACCES`);
