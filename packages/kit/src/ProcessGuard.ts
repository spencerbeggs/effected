// No imports at all: this module is evaluated before anything a crash guard
// protects, so it must not load `effect` or any other package at runtime.

/**
 * The slice of the host process {@link ProcessGuard.run} uses. Node's
 * `process` satisfies it.
 *
 * @remarks
 * Structural on purpose: the guard never reads a global, so a test passes a
 * double and a front end passes `process` from its own `main`.
 *
 * @public
 */
export interface ProcessGuardHost {
	/** Register the `uncaughtException` listener. */
	on(event: "uncaughtException", listener: (error: Error, origin: string) => void): unknown;
	/** Register the `unhandledRejection` listener. */
	on(event: "unhandledRejection", listener: (reason: unknown) => void): unknown;
	/**
	 * Register the `SIGUSR2` listener. Used only by an {@link ProcessGuardOptions.injectCrash} whose `at` is
	 * `"signal"`.
	 */
	on(event: "SIGUSR2", listener: () => void): unknown;
	/** Raise an `uncaughtException` to the registered listeners. Used only by {@link ProcessGuardOptions.injectCrash}. */
	emit(event: "uncaughtException", error: Error, origin: "uncaughtException" | "unhandledRejection"): unknown;
	/** Raise an `unhandledRejection` to the registered listeners. Used only by {@link ProcessGuardOptions.injectCrash}. */
	emit(event: "unhandledRejection", reason: unknown, promise: Promise<unknown>): unknown;
	/** Where every guard report is written. For a stdio server, never stdout: that is the protocol wire. */
	readonly stderr: { write(chunk: string): unknown };
	/** End the process at once. */
	exit(code?: number): never;
	/**
	 * Call `callback` after `ms` milliseconds; the returned function cancels it.
	 * Used only to bound {@link ProcessGuardControl.useBeforeExit}.
	 *
	 * @remarks
	 * Optional, and Node's `process` has none: unset, the guard uses the global
	 * `setTimeout` and `clearTimeout`. A test passes a driven timer here, so the
	 * bound is exercised without waiting on a real clock.
	 */
	readonly setTimer?: ((callback: () => void, ms: number) => () => void) | undefined;
}

/**
 * When a stray exception or rejection ends the process.
 *
 * @remarks
 * `"exit"` exits 1 whenever it happens. `"exitBeforeConnect"` exits 1 until
 * the caller reports the server connected with
 * {@link ProcessGuardControl.markConnected}, then logs and keeps serving: a
 * server that dies mid-session drops every client attached to it. `"log"`
 * never exits.
 *
 * @public
 */
export interface ProcessGuardPolicy {
	/** For `uncaughtException`. */
	readonly onUncaught: "exit" | "exitBeforeConnect";
	/** For `unhandledRejection`. Defaults to `"exit"`. */
	readonly onRejection?: "exit" | "exitBeforeConnect" | "log" | undefined;
}

/**
 * One crash {@link ProcessGuardOptions.injectCrash} raises: which event, and
 * when.
 *
 * @public
 */
export interface ProcessGuardInjection {
	/**
	 * `"load"`: before `load` is called. `"connected"`: after the first {@link ProcessGuardControl.markConnected}.
	 * `"signal"`: each time the process receives `SIGUSR2`, so the test chooses the moment.
	 */
	readonly at: "load" | "connected" | "signal";
	/** Which event to raise. */
	readonly kind: "uncaughtException" | "unhandledRejection";
}

/**
 * What {@link ProcessGuardOptions.load} is handed: the two moments only the
 * caller can see.
 *
 * @remarks
 * Plain callbacks, so a caller with no Effect runtime (a
 * `vscode-languageserver` server, a hand-written socket loop) uses them the
 * same way an Effect launcher does: an MCP launcher passes `markConnected`
 * to `McpStdio.launch`'s `onReady`; an LSP calls it once its connection is
 * listening.
 *
 * @public
 */
export interface ProcessGuardControl {
	/**
	 * Report the server connected: from here on `"exitBeforeConnect"` logs and
	 * keeps going. Call it once the server is serving. Later calls do nothing.
	 * Safe to call after `load` has resolved, which is the usual case.
	 *
	 * @remarks
	 * For a server framed over stdio (MCP, LSP), "serving" is the moment its
	 * transport is built and reading stdin, before the first request arrives:
	 * from then on a client is attached, and a stray error should be logged,
	 * not end the session.
	 */
	readonly markConnected: () => void;
	/**
	 * Format every report from here on with `format`, in place of the guard's
	 * own dependency-free formatter. A `format` that throws falls back to the
	 * guard's own, so a broken formatter never hides a crash.
	 */
	readonly useFormat: (format: (error: unknown) => string) => void;
	/**
	 * Runs before a guard exit, bounded by 2 seconds; an error or a timeout
	 * does not stop the exit. Use it to flush buffered telemetry.
	 *
	 * @remarks
	 * - It runs on every exit the guard itself makes: an `uncaughtException`
	 *   or `unhandledRejection` the policy exits on, and a `startup failed`.
	 *   A crash the policy only logs runs nothing. Exits the guard does not
	 *   make (the platform runner's teardown at stdin close or on a signal)
	 *   close the server's scope instead, which finalizes its layers.
	 * - The exit waits for `next` to settle or for 2 seconds, whichever
	 *   comes first, then exits 1. A `next` that throws, rejects or never
	 *   settles still exits; its failure or the timeout is reported on stderr
	 *   as one line (`beforeExit failed: …` or
	 *   `beforeExit timed out after 2 seconds`, after the label), never on
	 *   stdout.
	 * - The server keeps serving until `next` settles: the guard only waits.
	 *   A second crash while `next` is pending ends the flush and exits at
	 *   once, so does a crash `next` raises itself: `next` runs at most once.
	 * - The guard listens for no signal, unless `injectCrash` is at
	 *   `"signal"`, where it listens for `SIGUSR2` alone. A signal arriving while `next` is
	 *   pending goes to whatever else handles it (the platform runner's
	 *   teardown, which closes the server's scope), and the process may end
	 *   that way before `next` settles.
	 * - Callable at any time, during `load` or after it has resolved. The
	 *   last call wins: a second `useBeforeExit` replaces the first. One made
	 *   while `next` is already running does not restart it.
	 * - Plain host code, no Effect: it must work when the Effect runtime is
	 *   what crashed.
	 */
	readonly useBeforeExit: (next: () => Promise<void>) => void;
}

/**
 * Options for {@link ProcessGuard.run}.
 *
 * @public
 */
export interface ProcessGuardOptions {
	/** Prefixes every report the guard writes, as in `my-server: uncaughtException (…): …`. */
	readonly label: string;
	/** The process: pass `process`. */
	readonly host: ProcessGuardHost;
	/** Defaults to `{ onUncaught: "exit", onRejection: "exit" }`. */
	readonly policy?: ProcessGuardPolicy | undefined;
	/**
	 * Import, assemble and start the server. Everything that can throw while
	 * loading belongs here, behind a dynamic `import()`, so the guards are
	 * already listening when it runs. A rejection is reported as
	 * `startup failed` and exits 1, whatever the policy.
	 */
	readonly load: (guard: ProcessGuardControl) => Promise<unknown>;
	/**
	 * For a test of the guards themselves: raise one stray `kind` at `at`, so
	 * both halves of a policy can be driven end to end in a real process.
	 *
	 * @remarks
	 * - `"load"` raises it once both listeners are installed and before
	 *   `load` is called, then waits for the guard to handle it: `load` is
	 *   not called until the listener has run. If a test double's `exit`
	 *   throws instead of ending the process, `run` rejects with what it
	 *   threw and never calls `load`. The pre-connect half of the policy
	 *   applies, so `"exitBeforeConnect"` exits 1 here, and only an
	 *   `onRejection` of `"log"` lets the process go on to load and serve.
	 *   The report uses the guard's own formatter, since no `useFormat` has
	 *   run yet.
	 * - `"connected"` raises it after the first `markConnected`, where
	 *   `"exitBeforeConnect"` logs and keeps serving. It is never raised if
	 *   `markConnected` is never called. A throw from a test double's `exit`
	 *   there is dropped.
	 * - `"signal"` raises it each time the process receives `SIGUSR2`, from the
	 *   moment the listeners are installed, which is before `load` is called,
	 *   so a test needs only to send it after its handshake. The test picks the
	 *   moment, such as after the server has answered a request whose span has
	 *   ended, and sends it with `process.kill(pid, "SIGUSR2")`. The policy half that applies is
	 *   whichever holds then, so a crash the policy exits on after connect runs
	 *   the {@link ProcessGuardControl.useBeforeExit} flush end to end, and one
	 *   it only logs leaves the server serving for the next signal. It is
	 *   raised synchronously in the signal listener. POSIX only: Windows has no
	 *   `SIGUSR2`. A throw from a test double's `exit` there is dropped.
	 *
	 * **The `"connected"` report is asynchronous.** It is raised on a later
	 * tick, a `setTimeout(0)` after `markConnected`, so it can land after the
	 * first responses the server sends: a test that reads stderr once, right
	 * after its first response, can see nothing. Wait for the report (with
	 * `McpProcess.stderrUntil` from `@effected/mcp-kit/testing`, for an MCP
	 * server) rather than reading it once.
	 *
	 * Each is raised only through `host.emit` (`"load"` and `"connected"` on a
	 * `setTimeout(0)` tick), never as a real throw or rejection, so the guard's listeners handle it
	 * the same way under the real `process` and under a test double. Under
	 * `process`, every listener registered for the event sees it, not only
	 * the guard's. It carries an `[injected]` message; a rejection is emitted
	 * with an already-handled rejected promise. `undefined`, or an `at` or
	 * `kind` outside these values, does nothing at all. Wire it to an
	 * environment variable only a test sets.
	 */
	readonly injectCrash?: ProcessGuardInjection | undefined;
}

type InjectedKind = ProcessGuardInjection["kind"];

const isInjectedKind = (kind: unknown): kind is InjectedKind =>
	kind === "uncaughtException" || kind === "unhandledRejection";

const INJECT_AT: ReadonlyArray<ProcessGuardInjection["at"]> = ["load", "connected", "signal"];
const INJECT_KIND: ReadonlyArray<ProcessGuardInjection["kind"]> = ["uncaughtException", "unhandledRejection"];

/** Emit one injected crash through the host, to the listeners the guard installed there. */
const emitInjected = (host: ProcessGuardHost, kind: InjectedKind): void => {
	const error = new Error(`[injected] ${kind}`);
	if (kind === "uncaughtException") {
		host.emit("uncaughtException", error, "uncaughtException");
		return;
	}
	const promise = Promise.reject(error);
	// Handled, so only the emitted event reaches a listener, never a real unhandled rejection.
	promise.catch(() => undefined);
	host.emit("unhandledRejection", error, promise);
};

/** How long a guard exit waits for {@link ProcessGuardControl.useBeforeExit}'s hook. */
const BEFORE_EXIT_BOUND_MS = 2000;

/**
 * The global timer, for a host with no `setTimer`. Not `unref`ed: a pending
 * hook may hold no handle of its own, and an unrefed bound would let the event
 * loop drain and the process exit 0 instead of 1. It is cleared the moment the
 * hook settles, so it never holds the process on its own after that.
 */
const globalTimer = (callback: () => void, ms: number): (() => void) => {
	const handle = setTimeout(callback, ms);
	return () => clearTimeout(handle);
};

const fallbackFormat = (error: unknown): string =>
	error instanceof Error ? (error.stack ?? error.message) : String(error);

/**
 * Transport-neutral crash guards for a server process, installed before the
 * server's module graph loads. Imported from `@effected/kit/guard`.
 *
 * @remarks
 * {@link ProcessGuard.run} registers `uncaughtException` and
 * `unhandledRejection` listeners on `host`, then awaits `load`. It launches
 * nothing itself: `load` starts the server, over whatever transport, and
 * calls `markConnected` once it is serving. `@effected/mcp-kit/guard`'s
 * `McpGuard.run` is this guard with an MCP stdio launch in its `load`.
 *
 * - This entrypoint has no runtime import at all, so a throw while the
 *   server graph evaluates is still reported on stderr.
 * - A `load` that rejects is reported as `startup failed` and exits 1
 *   whatever the policy. Left to a log-only rejection listener, it would let
 *   the event loop drain and exit 0 with no server.
 * - Installing an `unhandledRejection` listener switches off Node's default
 *   of throwing on one, so `"log"` really does keep the process running.
 * - An exit from a guard skips every finalizer the server registered. A
 *   hook set with {@link ProcessGuardControl.useBeforeExit} runs first,
 *   bounded by 2 seconds, so buffered telemetry can be flushed.
 * - Every report is one line: `<label>: uncaughtException (<origin>): …`,
 *   `<label>: unhandledRejection: …` or `<label>: startup failed: …`, and
 *   for the hook `<label>: beforeExit failed: …` or
 *   `<label>: beforeExit timed out after 2 seconds`.
 *
 * @example
 * ```ts
 * import { ProcessGuard } from "@effected/kit/guard";
 *
 * await ProcessGuard.run({
 *   label: "my-lsp",
 *   host: process,
 *   policy: { onUncaught: "exitBeforeConnect", onRejection: "log" },
 *   load: async (guard) => {
 *     const { startServer } = await import("./server.js");
 *     await startServer();
 *     guard.markConnected();
 *   },
 * });
 * ```
 *
 * @public
 */
export class ProcessGuard {
	private constructor() {}

	/**
	 * Parse a test-only crash-injection setting into {@link ProcessGuardOptions.injectCrash}: `<at>:<kind>`, where `at`
	 * is `"load"`, `"connected"` or `"signal"` and `kind` is `"uncaughtException"` or `"unhandledRejection"`. Anything else, or no
	 * value, is `undefined` (no injection), so a launcher can pass an environment variable straight through and every
	 * launcher shares one grammar.
	 *
	 * @example
	 * ```ts
	 * ProcessGuard.parseInjectCrash("connected:unhandledRejection"); // => { at: "connected", kind: "unhandledRejection" }
	 * ProcessGuard.parseInjectCrash("later:boom"); // => undefined
	 * ```
	 */
	static readonly parseInjectCrash = (value: string | undefined): ProcessGuardInjection | undefined => {
		if (value === undefined) return undefined;
		const [at, kind, ...rest] = value.split(":");
		if (rest.length > 0) return undefined;
		const validAt = INJECT_AT.find((candidate) => candidate === at);
		const validKind = INJECT_KIND.find((candidate) => candidate === kind);
		return validAt === undefined || validKind === undefined ? undefined : { at: validAt, kind: validKind };
	};

	/** Install the guards, then run `load`. Resolves once `load` has resolved. */
	static readonly run = async (options: ProcessGuardOptions): Promise<void> => {
		const { host, label } = options;
		const onUncaught = options.policy?.onUncaught ?? "exit";
		const onRejection = options.policy?.onRejection ?? "exit";
		let connected = false;
		let format = fallbackFormat;
		const describe = (error: unknown): string => {
			try {
				return format(error);
			} catch {
				try {
					return fallbackFormat(error);
				} catch {
					return "<unformattable error value>";
				}
			}
		};
		const exits = (mode: "exit" | "exitBeforeConnect" | "log"): boolean =>
			mode === "exit" || (mode === "exitBeforeConnect" && !connected);

		let beforeExit: (() => Promise<void>) | undefined;
		let flushing = false;
		/** Run the hook once, bounded. Resolves when it settles or the bound passes; never rejects. */
		const flushOnce = (): Promise<void> | undefined => {
			const hook = beforeExit;
			if (hook === undefined || flushing) return undefined;
			flushing = true;
			return new Promise<void>((resolve) => {
				let settled = false;
				let cancel = (): void => undefined;
				const settle = (line?: string): void => {
					if (settled) return;
					settled = true;
					cancel();
					try {
						if (line !== undefined) host.stderr.write(line);
					} catch {
						// A broken stderr must not raise a fresh crash on the way out.
					}
					resolve();
				};
				const failed = (error: unknown): void => settle(`${label}: beforeExit failed: ${describe(error)}\n`);
				cancel = (host.setTimer ?? globalTimer)(
					() => settle(`${label}: beforeExit timed out after 2 seconds\n`),
					BEFORE_EXIT_BOUND_MS,
				);
				try {
					Promise.resolve(hook()).then(() => settle(), failed);
				} catch (error) {
					failed(error);
				}
			});
		};
		/** A listener's exit: at once with no hook or with one already running, else after the bounded hook. */
		const exit = (): void => {
			const flushed = flushOnce();
			if (flushed === undefined) {
				host.exit(1);
				return;
			}
			flushed.then(() => {
				try {
					host.exit(1);
				} catch {
					// Only a test double's `exit` throws here; a real one never returns.
				}
			});
		};

		host.on("uncaughtException", (error, origin) => {
			host.stderr.write(`${label}: uncaughtException (${origin}): ${describe(error)}\n`);
			if (exits(onUncaught)) exit();
		});
		host.on("unhandledRejection", (reason) => {
			host.stderr.write(`${label}: unhandledRejection: ${describe(reason)}\n`);
			if (exits(onRejection)) exit();
		});

		const inject = options.injectCrash;
		const injectKind = isInjectedKind(inject?.kind) ? inject.kind : undefined;
		if (inject?.at === "signal" && injectKind !== undefined) {
			host.on("SIGUSR2", () => {
				try {
					emitInjected(host, injectKind);
				} catch {
					// Only a test double's `exit` throws here; a real one never returns.
				}
			});
		}
		if (inject?.at === "load" && injectKind !== undefined) {
			// Settled either way, so a host whose exit throws can never leave `run` waiting.
			await new Promise<void>((resolve, reject) => {
				setTimeout(() => {
					try {
						emitInjected(host, injectKind);
						resolve();
					} catch (error) {
						reject(error);
					}
				}, 0);
			});
		}

		const control: ProcessGuardControl = {
			markConnected: () => {
				if (connected) return;
				connected = true;
				if (inject?.at === "connected" && injectKind !== undefined) {
					setTimeout(() => {
						try {
							emitInjected(host, injectKind);
						} catch {
							// Only a test double's `exit` throws here; a real one never returns.
						}
					}, 0);
				}
			},
			useFormat: (next) => {
				format = next;
			},
			useBeforeExit: (next) => {
				beforeExit = next;
			},
		};

		try {
			await options.load(control);
		} catch (error) {
			host.stderr.write(`${label}: startup failed: ${describe(error)}\n`);
			const flushed = flushOnce();
			if (flushed !== undefined) await flushed;
			host.exit(1);
		}
	};
}
