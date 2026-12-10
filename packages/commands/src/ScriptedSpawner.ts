import { Deferred, Effect, Layer, PlatformError, Redacted, Sink, Stream } from "effect";
import type { CommandLine } from "effect/process";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

/**
 * One scripted outcome for a spawned command.
 *
 * @remarks
 * A completed run is an object of optional fields — `stdout` and `stderr`
 * default to empty, `exit` to `0`, so `{}` scripts a silent success. Either
 * stream may be raw bytes (a `Uint8Array`) rather than text, for output that
 * is not valid UTF-8. Setting
 * `hang: true` makes the handle's `exitCode` never resolve until the handle is
 * killed, which exercises a caller-supplied timeout (pair it with `TestClock`
 * from `effect/testing`). A kill ends a hanging process as `Signaled` with the
 * signal sent, unless `trap` lists that signal: a trapped signal is recorded
 * and the process runs on, the shape of a child that ignores `SIGTERM`.
 * `SIGKILL` cannot be trapped.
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
			readonly stdout?: string | Uint8Array;
			readonly stderr?: string | Uint8Array;
			readonly exit?: number;
			readonly signal?: ChildProcess.Signal;
			readonly hang?: boolean;
			readonly trap?: ReadonlyArray<ChildProcess.Signal>;
	  }
	| PlatformError.PlatformError;

/**
 * The script a {@link ScriptedSpawner} answers spawns from: the executable and
 * argv in, a {@link ScriptResult} out. A `Redacted` argument reaches the script
 * as its placeholder (`"<redacted>"`), never its value; the {@link SpawnRecord}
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
	/** The signals the handle's `kill` was called with, in call order (`SIGTERM` for a kill that names none). */
	readonly kills: ReadonlyArray<ChildProcess.Signal>;
}

// The raw bytes of one scripted stream: text is UTF-8 encoded, bytes pass through.
const raw = (output: string | Uint8Array | undefined): Uint8Array =>
	output === undefined ? new Uint8Array() : typeof output === "string" ? new TextEncoder().encode(output) : output;

// Implementation of the byte streams a handle serves; one chunk.
const bytes = (chunk: Uint8Array): Stream.Stream<Uint8Array, PlatformError.PlatformError> =>
	chunk.length === 0 ? Stream.empty : Stream.make(chunk);

// Both streams' bytes, stdout first, for the handle's `all`.
const concat = (left: Uint8Array, right: Uint8Array): Uint8Array => {
	const joined = new Uint8Array(left.length + right.length);
	joined.set(left, 0);
	joined.set(right, left.length);
	return joined;
};

// Implementation of ScriptedSpawner.notFound / permissionDenied.
const spawnError = (tag: "NotFound" | "PermissionDenied", command: string, code: string): PlatformError.PlatformError =>
	PlatformError.systemError({
		_tag: tag,
		module: "ChildProcess",
		method: "spawn",
		description: `spawn ${command} ${code}`,
	});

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
 * import { Run, ScriptedSpawner } from "@effected/commands";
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

	/**
	 * A scripted spawner: `script` receives the executable and argv of each
	 * spawn and returns either a completed-run {@link ScriptResult} or a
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
	 * `kill` records its signal in the record's `kills` and returns at once; it
	 * ignores `forceKillAfter`, so a test of an escalation drives it from the
	 * caller's side. Killing a `hang: true` process with a signal its `trap`
	 * does not list settles its `exitStatus` as `Signaled` with that signal;
	 * killing a process that has already ended changes nothing.
	 */
	static readonly make = (script: SpawnScript): ScriptedSpawner => {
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
							isRunning: Effect.sync(() => result.hang === true && !Deferred.isDoneUnsafe(killed)),
							kill: (options) =>
								Effect.sync(() => {
									const signal = options?.killSignal ?? "SIGTERM";
									kills.push(signal);
									if (result.hang === true && (signal === "SIGKILL" || !(result.trap ?? []).includes(signal))) {
										Deferred.doneUnsafe(killed, Effect.succeed({ _tag: "Signaled", signal }));
									}
								}),
							stdin: Sink.drain,
							stdout: bytes(raw(result.stdout)),
							stderr: bytes(raw(result.stderr)),
							all: bytes(concat(raw(result.stdout), raw(result.stderr))),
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
		return new ScriptedSpawner(layer, spawns);
	};

	/**
	 * `PlatformError` for an executable that is not on PATH — the shape the
	 * platform backend maps ENOENT to, and the shape `ToolDiscovery` classifies
	 * as "absent".
	 */
	static readonly notFound = (command: string): PlatformError.PlatformError =>
		spawnError("NotFound", command, "ENOENT");

	/**
	 * `PlatformError` for a spawn that failed for a reason other than absence —
	 * the tool exists but could not be run.
	 */
	static readonly permissionDenied = (command: string): PlatformError.PlatformError =>
		spawnError("PermissionDenied", command, "EACCES");
}
