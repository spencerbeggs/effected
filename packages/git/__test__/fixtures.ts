import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer, Path, PlatformError, Sink, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { Git } from "../src/Git.js";

/**
 * `Git.layer` with its platform services met by an empty memfs volume and POSIX `Path`, so a unit suite provides
 * only its scripted spawner. A suite asserting on state files seeds its own volume instead.
 */
export const GitOverMemory = Git.layer.pipe(Layer.provide(Layer.mergeAll(MemoryFileSystem.layer, Path.layer)));

/**
 * One scripted outcome for a spawned `git` invocation: a completed run
 * (stdout/stderr/exit, or `hang: true` to never resolve `exitCode` — used to
 * exercise a per-run timeout), or a `PlatformError` to fail the spawn itself
 * with.
 */
export type ScriptResult =
	| { readonly stdout?: string; readonly stderr?: string; readonly exit?: number; readonly hang?: boolean }
	| PlatformError.PlatformError;

/**
 * A scripted mock `ChildProcessSpawner`. `byArgs` receives the argv of the
 * spawned command and returns either a completed-run script (stdout/stderr/
 * exit, optionally hanging) or a `PlatformError` to fail the spawn with. It
 * also receives the environment the command sets (not the inherited one).
 */
export const scripted = (
	byArgs: (args: ReadonlyArray<string>, env: Readonly<Record<string, string | undefined>>) => ScriptResult,
) =>
	Layer.succeed(
		ChildProcessSpawner.ChildProcessSpawner,
		ChildProcessSpawner.make((command) => {
			if (!ChildProcess.isStandardCommand(command)) {
				return Effect.die("piped commands not scripted");
			}
			const result = // Git passes no `Redacted` argument; `String` yields its placeholder if one ever appears.
				byArgs(
					command.args.map(String),
					Object.fromEntries(
						Object.entries(command.options.env ?? {}).map(([key, value]) => [
							key,
							value === undefined ? undefined : String(value),
						]),
					),
				);
			if (result instanceof PlatformError.PlatformError) {
				return Effect.fail(result);
			}
			const exitCode =
				result.hang === true ? Effect.never : Effect.succeed(ChildProcessSpawner.ExitCode(result.exit ?? 0));
			return Effect.succeed(
				ChildProcessSpawner.makeHandle({
					pid: ChildProcessSpawner.ProcessId(1),
					exitCode,
					exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited" as const, code })),
					isRunning: Effect.succeed(false),
					kill: () => Effect.void,
					stdin: Sink.drain,
					stdout: Stream.make(new TextEncoder().encode(result.stdout ?? "")),
					stderr: Stream.make(new TextEncoder().encode(result.stderr ?? "")),
					all: Stream.make(new TextEncoder().encode(result.stdout ?? "")),
					getInputFd: () => Sink.drain,
					getOutputFd: () => Stream.empty,
					unref: Effect.succeed(Effect.void),
				}),
			);
		}),
	);
