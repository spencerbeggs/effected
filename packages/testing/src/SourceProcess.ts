import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Stream from "effect/Stream";

/** What {@link SourceProcess.run} and {@link SourceProcess.command} take besides the script. */
export interface SourceProcessOptions {
	/** Arguments after the script. */
	readonly args?: ReadonlyArray<string>;
	/**
	 * The child's environment, on top of `PATH`. The child gets only `PATH` and these: it never inherits the test
	 * process's environment, so a variable the test runner sets cannot leak into what the fixture observes.
	 */
	readonly env?: Readonly<Record<string, string>>;
	/**
	 * Bytes written to the child's stdin, which is then closed. Omitted, stdin is closed at once, so a child that reads
	 * it to its end never waits on the test.
	 */
	readonly stdin?: string | Uint8Array;
}

/** A finished {@link SourceProcess.run}: the exit code and every byte of both streams, decoded as UTF-8. */
export interface SourceProcessResult {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
}

const register = fileURLToPath(new URL("./register-ts.mjs", import.meta.url));

const command = (script: string, options: SourceProcessOptions = {}): ChildProcess.Command =>
	ChildProcess.make(process.execPath, ["--import", register, script, ...(options.args ?? [])], {
		env: { PATH: process.env.PATH ?? "", ...options.env },
		stdin:
			options.stdin === undefined
				? Stream.empty
				: Stream.make(typeof options.stdin === "string" ? new TextEncoder().encode(options.stdin) : options.stdin),
	});

const text = <E>(stream: Stream.Stream<Uint8Array, E>) => Stream.mkString(Stream.decodeText(stream));

const run = (
	script: string,
	options?: SourceProcessOptions,
): Effect.Effect<SourceProcessResult, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner> =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const handle = yield* spawner.spawn(command(script, options));
			const [stdout, stderr, exitCode] = yield* Effect.all(
				[text(handle.stdout), text(handle.stderr), handle.exitCode],
				{ concurrency: "unbounded" },
			);
			return { exitCode: Number(exitCode), stdout, stderr };
		}),
	);

/**
 * A real child process running a TypeScript fixture against the workspace's package sources, under tsx: the one
 * place a test that needs a real process (its real stdout, its exit, its timers) starts one.
 *
 * @remarks
 * The child is `node --import <register> <script> ...args`, where the register module imports `tsx` from the
 * workspace root, so the fixture may import any package's `src/` directly and needs nothing built. Its environment is
 * `PATH` plus `options.env`, never the test process's. Spawning needs `ChildProcessSpawner` in `R`: provide the
 * platform's (`NodeServices.layer`) at the test, which keeps this package free of a platform dependency.
 */
export const SourceProcess: {
	/** The absolute path of the module the child is started with (`--import`), for a caller building its own command. */
	readonly register: string;
	/** The command {@link SourceProcess.run} spawns, for a caller that needs the live handle (to signal or stream it). */
	readonly command: (script: string, options?: SourceProcessOptions) => ChildProcess.Command;
	/** Runs `script` to its exit and answers its exit code and both streams. A non-zero exit is data, not a failure. */
	readonly run: (
		script: string,
		options?: SourceProcessOptions,
	) => Effect.Effect<SourceProcessResult, PlatformError.PlatformError, ChildProcessSpawner.ChildProcessSpawner>;
} = { register, command, run };
