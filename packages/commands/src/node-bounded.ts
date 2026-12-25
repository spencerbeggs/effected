/**
 * A bounded child process for a plain Node.js program: run one command to
 * completion under a deadline, with its captured output capped, and get a
 * value back that says how it ended.
 *
 * Deliberately a **separate subpath** (`@effected/commands/node-bounded`) that
 * imports nothing but `node:` built-ins. A script that must start fast and
 * stay small (a hook, a monitor, a launcher) can run a command on a deadline
 * without loading the Effect runtime. A program that already runs on Effect
 * uses `Run` from the main entry instead, over core's `ChildProcessSpawner`.
 *
 * @example
 * ```ts
 * import { runBounded } from "@effected/commands/node-bounded";
 *
 * const result = await runBounded("git", ["status", "--porcelain"], { timeoutMs: 30_000 });
 * if (result._tag === "Exited" && result.code === 0) console.log(result.stdout);
 * ```
 *
 * @packageDocumentation
 */

import { spawn } from "node:child_process";
import process from "node:process";

/** The longest delay a Node timer holds; a longer one fires after one millisecond instead. */
const MAX_TIMER_MS = 2_147_483_647;
const DEFAULT_GRACE_MS = 1000;
const DEFAULT_MAX_OUTPUT_BYTES = 1_000_000;

/**
 * The process whose signals {@link runBounded} forwards, and the timer it
 * waits on: the running Node process satisfies it, and a test passes a double.
 *
 * @public
 */
export interface BoundedHost {
	/** This process's id, the target of the re-raised signal. */
	readonly pid: number;
	/** Registers a signal listener. */
	on(signal: NodeJS.Signals, listener: () => void): unknown;
	/** Removes a listener `on` registered. */
	off(signal: NodeJS.Signals, listener: () => void): unknown;
	/** How many listeners the signal has. */
	listenerCount(signal: NodeJS.Signals): number;
	/** Sends a signal to a process; used only to re-raise a forwarded signal on `pid`. */
	kill(pid: number, signal: NodeJS.Signals): unknown;
	/** Starts a timer and returns its cancel function. Absent, the global `setTimeout`. */
	readonly setTimer?: (callback: () => void, ms: number) => () => void;
}

/**
 * Options of {@link runBounded}.
 *
 * @public
 */
export interface BoundedOptions {
	/**
	 * The deadline in milliseconds, from the spawn. At the deadline the child
	 * is sent `SIGTERM`. A finite number, zero or more; a value past the
	 * longest timer Node holds (about 24.8 days) is that longest timer.
	 */
	readonly timeoutMs: number;
	/**
	 * How long the child gets between `SIGTERM` and `SIGKILL`, and then again
	 * to be reaped after `SIGKILL`, in milliseconds. Defaults to `1000`.
	 */
	readonly graceMs?: number;
	/** The child's working directory. Defaults to the parent's. */
	readonly cwd?: string;
	/** The child's whole environment. Defaults to the parent's. */
	readonly env?: Readonly<Record<string, string | undefined>>;
	/**
	 * The most bytes kept of each captured stream. Defaults to `1_000_000`.
	 * Bytes past it are read and dropped, and the stream's `truncated` flag
	 * is set.
	 */
	readonly maxOutputBytes?: number;
	/**
	 * What a stream passing `maxOutputBytes` does to the child: `"truncate"`
	 * (the default) lets it run on, `"terminate"` stops it as the deadline
	 * would, for a result of `Stopped` with reason `"output-limit"`.
	 */
	readonly onOverflow?: "truncate" | "terminate";
	/**
	 * Where the child's stderr goes: `"pipe"` (the default) captures it under
	 * the same cap as stdout, `"ignore"` discards it, `"inherit"` writes it to
	 * the parent's stderr.
	 */
	readonly stderr?: "pipe" | "ignore" | "inherit";
	/** Stops the child, as the deadline would, when it aborts. Already aborted, nothing is spawned. */
	readonly signal?: AbortSignal;
	/**
	 * The parent's own signals that stop the child. Defaults to `SIGTERM` and
	 * `SIGINT`; an empty array listens for none.
	 */
	readonly parentSignals?: ReadonlyArray<NodeJS.Signals>;
	/** The process and timer to use. Defaults to the running process and `setTimeout`. */
	readonly host?: BoundedHost;
}

/**
 * The captured output every {@link BoundedResult} but `SpawnFailed` carries.
 *
 * @public
 */
export interface BoundedOutput {
	/** The captured standard output, decoded as UTF-8; at most `maxOutputBytes` bytes of it. */
	readonly stdout: string;
	/** The captured standard error, decoded as UTF-8; empty unless `stderr` is `"pipe"`. */
	readonly stderr: string;
	/** True when stdout passed the cap and its tail was dropped. */
	readonly stdoutTruncated: boolean;
	/** True when stderr passed the cap and its tail was dropped. */
	readonly stderrTruncated: boolean;
}

/**
 * The child ended on its own with an exit code, zero or not.
 *
 * @public
 */
export interface BoundedExited extends BoundedOutput {
	readonly _tag: "Exited";
	/** The exit code. */
	readonly code: number;
}

/**
 * The child was ended by a signal {@link runBounded} did not send.
 *
 * @public
 */
export interface BoundedKilled extends BoundedOutput {
	readonly _tag: "Killed";
	/** The signal that ended it. */
	readonly signal: NodeJS.Signals;
}

/**
 * The deadline passed and the child was terminated.
 *
 * @public
 */
export interface BoundedTimedOut extends BoundedOutput {
	readonly _tag: "TimedOut";
	/** True when the child outlived the grace period and was sent `SIGKILL`. */
	readonly escalated: boolean;
	/** The child's exit code, when it ended with one (a child that handles `SIGTERM` may exit cleanly). */
	readonly code: number | null;
	/** The signal that ended the child; `null` when it exited with a code or was never reaped. */
	readonly signal: NodeJS.Signals | null;
}

/**
 * The child was terminated before the deadline: the caller's `AbortSignal`
 * aborted, the parent received one of `parentSignals`, or a stream passed the
 * cap under `onOverflow: "terminate"`.
 *
 * @public
 */
export interface BoundedStopped extends BoundedOutput {
	readonly _tag: "Stopped";
	/** Why the child was stopped. */
	readonly reason: "aborted" | "parent-signal" | "output-limit";
	/** The parent signal that stopped it, under reason `"parent-signal"`; otherwise `null`. */
	readonly parentSignal: NodeJS.Signals | null;
	/** True when the child outlived the grace period and was sent `SIGKILL`. */
	readonly escalated: boolean;
	/** The child's exit code, when it ended with one. */
	readonly code: number | null;
	/** The signal that ended the child; `null` when it exited with a code, was never reaped or was never spawned. */
	readonly signal: NodeJS.Signals | null;
}

/**
 * The child never ran: the executable is missing or not executable, an
 * argument was refused, or an option is out of range.
 *
 * @public
 */
export interface BoundedSpawnFailed {
	readonly _tag: "SpawnFailed";
	/**
	 * What Node reported, showing no argument: `spawnargs` is removed, and a message that refuses an argument loses the
	 * value it quotes. A `RangeError` for an option out of range.
	 */
	readonly error: Error;
	/** The error's `code` when it has one: `ENOENT`, `EACCES`, `ERR_INVALID_ARG_VALUE`, `ERR_OUT_OF_RANGE`. */
	readonly code: string | undefined;
}

/**
 * How a {@link runBounded} child ended.
 *
 * @public
 */
export type BoundedResult = BoundedExited | BoundedKilled | BoundedTimedOut | BoundedStopped | BoundedSpawnFailed;

const globalTimer = (callback: () => void, ms: number): (() => void) => {
	const timer = setTimeout(callback, ms);
	return () => clearTimeout(timer);
};

/**
 * Removes the arguments from an error Node raised for a failed start: they may hold a credential, and a logger prints
 * an error's fields. Node made the error for this call alone, so it is edited in place and keeps its class.
 *
 * `internal/spawnCause.ts` holds the same rule for the entries that load Effect; this one imports `node:` only.
 */
const withoutArguments = (error: unknown): unknown => {
	if (!(error instanceof Error)) return error;
	Reflect.deleteProperty(error, "spawnargs");
	if ((error as NodeJS.ErrnoException).code === "ERR_INVALID_ARG_VALUE") {
		const said = error.message;
		const message = said.replace(/ Received [\s\S]*$/, "");
		// The stack repeats the message.
		const stack = error.stack?.replace(said, () => message);
		error.message = message;
		if (stack !== undefined) error.stack = stack;
	}
	return error;
};

const spawnFailed = (error: unknown): BoundedSpawnFailed => {
	const failure = error instanceof Error ? error : new Error(String(error));
	const code = (failure as { readonly code?: unknown }).code;
	return { _tag: "SpawnFailed", error: failure, code: typeof code === "string" ? code : undefined };
};

/** A millisecond or byte count: `value` when it is a finite number of zero or more, else a thrown `RangeError`. */
const count = (name: string, value: number | undefined, fallback: number): number => {
	if (value === undefined) return fallback;
	if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
	throw Object.assign(new RangeError(`runBounded: ${name} must be a finite number of zero or more`), {
		code: "ERR_OUT_OF_RANGE",
	});
};

/** One captured stream: at most `max` bytes kept, the rest read and dropped. */
const capture = (max: number, onOverflow: () => void) => {
	const chunks: Array<Buffer> = [];
	let kept = 0;
	let truncated = false;
	return {
		push: (chunk: Buffer): void => {
			const room = max - kept;
			if (chunk.length <= room) {
				chunks.push(chunk);
				kept += chunk.length;
				return;
			}
			if (room > 0) {
				chunks.push(chunk.subarray(0, room));
				kept = max;
			}
			if (!truncated) {
				truncated = true;
				onOverflow();
			}
		},
		text: (): string => Buffer.concat(chunks).toString("utf8"),
		truncated: (): boolean => truncated,
	};
};

/**
 * Runs `command` with `args` to completion, never longer than
 * `options.timeoutMs`, and resolves with how it ended. The promise never
 * rejects.
 *
 * @remarks
 * argv only, never a shell, so nothing in `command` or `args` is interpreted.
 * stdin is the null device. stdout is captured, and stderr with it unless
 * `options.stderr` says otherwise; each stream keeps at most
 * `options.maxOutputBytes` bytes and reports the rest as truncated. A cut that
 * lands inside a multi-byte character decodes to U+FFFD.
 *
 * At the deadline the child is sent `SIGTERM`, then `SIGKILL` once
 * `options.graceMs` has passed. Outside Windows the child leads its own
 * process group and both signals go to the whole group, so a grandchild that
 * stays in the group ends with it. A grandchild that left the group and holds
 * the output pipe open cannot keep the call waiting: one more grace period
 * after `SIGKILL` the pipes are destroyed and the call resolves. On Windows
 * the signals go to the child alone, and either one ends it at once.
 *
 * The caller's `options.signal` and the parent's own `options.parentSignals`
 * (`SIGTERM` and `SIGINT` by default) stop the child the same way, since a
 * child in its own process group is not reached by a terminal's Ctrl-C. A
 * second parent signal while the child is being stopped sends `SIGKILL` at
 * once. The listeners are removed when the call resolves. A listener replaces
 * a signal's default action, so when a parent signal arrived and no other
 * listener for it remains, the signal is sent to the parent again after the
 * child is gone: a program with no handler of its own still ends by that
 * signal, and one with a handler has already had it called.
 *
 * A child that exits while a grandchild still holds its output pipe open
 * is reported when the pipe closes, which may be at the deadline, as
 * `TimedOut` carrying the child's own exit code.
 *
 * @param command - The executable: a path, or a name looked up on `PATH`.
 * @param args - Its arguments, passed as they are.
 * @param options - The deadline, and what else bounds the run.
 * @returns How the child ended. See {@link BoundedResult}.
 *
 * @public
 */
export const runBounded = (
	command: string,
	args: ReadonlyArray<string>,
	options: BoundedOptions,
): Promise<BoundedResult> =>
	new Promise((resolve) => {
		let timeoutMs: number;
		let graceMs: number;
		let maxOutputBytes: number;
		try {
			timeoutMs = Math.min(count("timeoutMs", options.timeoutMs ?? Number.NaN, 0), MAX_TIMER_MS);
			graceMs = Math.min(count("graceMs", options.graceMs, DEFAULT_GRACE_MS), MAX_TIMER_MS);
			maxOutputBytes = count("maxOutputBytes", options.maxOutputBytes, DEFAULT_MAX_OUTPUT_BYTES);
		} catch (error) {
			return resolve(spawnFailed(error));
		}

		const host: BoundedHost = options.host ?? process;
		const setTimer = host.setTimer ?? globalTimer;
		const abort = options.signal;
		const grouped = process.platform !== "win32";

		if (abort?.aborted) {
			return resolve({
				_tag: "Stopped",
				reason: "aborted",
				parentSignal: null,
				escalated: false,
				code: null,
				signal: null,
				stdout: "",
				stderr: "",
				stdoutTruncated: false,
				stderrTruncated: false,
			});
		}

		let stopped: Pick<BoundedStopped, "reason" | "parentSignal"> | "deadline" | undefined;
		let escalated = false;
		let settled = false;
		let ended: { readonly code: number | null; readonly signal: NodeJS.Signals | null } | undefined;
		let received: NodeJS.Signals | undefined;
		const cancels: Array<() => void> = [];

		const stdout = capture(maxOutputBytes, () => overflow());
		const stderr = capture(maxOutputBytes, () => overflow());

		let child: ReturnType<typeof spawn>;
		try {
			child = spawn(command, [...args], {
				stdio: ["ignore", "pipe", options.stderr ?? "pipe"],
				detached: grouped,
				windowsHide: true,
				...(options.cwd === undefined ? {} : { cwd: options.cwd }),
				...(options.env === undefined ? {} : { env: options.env }),
			});
		} catch (error) {
			// `spawn` throws, rather than emitting `error`, for an argument it refuses outright: a NUL byte in argv, say.
			return resolve(spawnFailed(withoutArguments(error)));
		}

		const send = (signal: "SIGTERM" | "SIGKILL"): void => {
			const pid = child.pid;
			if (pid === undefined) return;
			try {
				if (grouped) process.kill(-pid, signal);
				else child.kill(signal);
			} catch {
				// The group is gone or not yet formed: the child alone, which is a no-op once it has exited.
				try {
					child.kill(signal);
				} catch {
					// already gone
				}
			}
		};

		const finish = (result: BoundedResult): void => {
			if (settled) return;
			settled = true;
			for (const cancel of cancels) cancel();
			resolve(result);
			// A listener replaced the signal's default action. With no other listener left, hand the signal back.
			if (received !== undefined && host.listenerCount(received) === 0) {
				try {
					host.kill(host.pid, received);
				} catch {
					// nothing to hand it to
				}
			}
		};

		const close = (): void => {
			const output: BoundedOutput = {
				stdout: stdout.text(),
				stderr: stderr.text(),
				stdoutTruncated: stdout.truncated(),
				stderrTruncated: stderr.truncated(),
			};
			const code = ended?.code ?? null;
			const signal = ended?.signal ?? null;
			if (stopped === "deadline") finish({ _tag: "TimedOut", escalated, code, signal, ...output });
			else if (stopped !== undefined) finish({ _tag: "Stopped", ...stopped, escalated, code, signal, ...output });
			else if (signal !== null) finish({ _tag: "Killed", signal, ...output });
			// Node reports a code or a signal for every child that ended, so the fallback is unreachable in practice.
			else finish({ _tag: "Exited", code: code ?? -1, ...output });
		};

		const escalate = (): void => {
			if (escalated || settled) return;
			escalated = true;
			send("SIGKILL");
			// A grandchild holding a pipe open must not keep the caller waiting for a close that never comes.
			cancels.push(
				setTimer(() => {
					child.stdout?.destroy();
					child.stderr?.destroy();
					close();
				}, graceMs),
			);
		};

		const terminate = (why: NonNullable<typeof stopped>): void => {
			if (stopped !== undefined || settled) return;
			stopped = why;
			send("SIGTERM");
			cancels.push(setTimer(escalate, graceMs));
		};

		function overflow(): void {
			if (options.onOverflow === "terminate") terminate({ reason: "output-limit", parentSignal: null });
		}

		cancels.push(setTimer(() => terminate("deadline"), timeoutMs));

		if (abort !== undefined) {
			const onAbort = (): void => terminate({ reason: "aborted", parentSignal: null });
			abort.addEventListener("abort", onAbort, { once: true });
			cancels.push(() => abort.removeEventListener("abort", onAbort));
		}

		for (const parentSignal of new Set(options.parentSignals ?? (["SIGTERM", "SIGINT"] as const))) {
			const onSignal = (): void => {
				received ??= parentSignal;
				// A second signal while the child is being stopped means the sender will not wait out the grace period.
				if (stopped === undefined) terminate({ reason: "parent-signal", parentSignal });
				else escalate();
			};
			host.on(parentSignal, onSignal);
			cancels.push(() => host.off(parentSignal, onSignal));
		}

		child.stdout?.on("data", stdout.push);
		child.stderr?.on("data", stderr.push);
		child.on("error", (error) => {
			// After a successful spawn an `error` is a signal that could not be sent; the timers still bound the run.
			if (child.pid === undefined) finish(spawnFailed(withoutArguments(error)));
		});
		child.on("exit", (code, signal) => {
			ended = { code, signal };
		});
		child.on("close", (code, signal) => {
			ended ??= { code, signal };
			close();
		});
	});
