import { assert, describe, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";
import type { ProcessGuardControl, ProcessGuardHost } from "../src/guard.js";
import { ProcessGuard } from "../src/guard.js";

class ExitCalled extends Error {}

/** A promise and the functions that settle it. */
const deferred = () => {
	let resolve: () => void = () => undefined;
	let reject: (error: unknown) => void = () => undefined;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

/** Let every queued promise reaction run. */
const drain = Effect.promise(async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
});

/**
 * A guard over a host double whose `setTimer` sleeps on the test's clock, so `TestClock.adjust` is what passes the
 * 2 second bound. `exit` throws, as a real one never returns.
 */
const guardedHost = Effect.gen(function* () {
	const run = Effect.runForkWith(yield* Effect.context<never>());
	const listeners: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
	const stderr: Array<string> = [];
	const events: Array<string> = [];
	const host = {
		on: (event: string, listener: (...args: ReadonlyArray<unknown>) => void) => {
			listeners[event] = listener;
		},
		emit: () => undefined,
		stderr: { write: (chunk: string) => stderr.push(chunk) },
		exit: (code?: number): never => {
			events.push(`exit(${code})`);
			throw new ExitCalled();
		},
		setTimer: (callback: () => void, ms: number) => {
			const fiber = run(Effect.andThen(Effect.sleep(ms), Effect.sync(callback)));
			return () => {
				events.push("timer cancelled");
				run(Fiber.interrupt(fiber));
			};
		},
	} as ProcessGuardHost;
	let control: ProcessGuardControl | undefined;
	yield* Effect.promise(() =>
		ProcessGuard.run({
			label: "srv",
			host,
			load: async (guard) => {
				control = guard;
			},
		}),
	);
	if (control === undefined) return yield* Effect.die("load never ran");
	const crash = (message: string) =>
		Effect.sync(() => {
			try {
				listeners.uncaughtException?.(new Error(message), "uncaughtException");
			} catch (error) {
				if (!(error instanceof ExitCalled)) throw error;
			}
		});
	return { control, crash, events, stderr };
});

describe("ProcessGuardControl.useBeforeExit against the clock", () => {
	it.effect("control: the bound is on the test clock, so nothing exits one millisecond short of it", () =>
		Effect.gen(function* () {
			const { control, crash, events } = yield* guardedHost;
			control.useBeforeExit(() => new Promise<void>(() => undefined));
			yield* crash("boom");
			yield* TestClock.adjust(1999);
			yield* drain;
			assert.deepStrictEqual(events, []);
			yield* TestClock.adjust(1);
			yield* drain;
			assert.deepStrictEqual(events, ["timer cancelled", "exit(1)"]);
		}),
	);

	for (const [settles, settle] of [
		["resolves", (hook: ReturnType<typeof deferred>) => hook.resolve()],
		["rejects", (hook: ReturnType<typeof deferred>) => hook.reject(new Error("exporter down"))],
	] as const) {
		it.effect(`a hook that ${settles} after the bound passed: one exit, one timeout line, nothing more`, () =>
			Effect.gen(function* () {
				const { control, crash, events, stderr } = yield* guardedHost;
				const hook = deferred();
				control.useBeforeExit(() => {
					events.push("hook");
					return hook.promise;
				});
				yield* crash("boom");
				yield* TestClock.adjust(2000);
				yield* drain;
				assert.deepStrictEqual(events, ["hook", "timer cancelled", "exit(1)"]);
				assert.deepStrictEqual(stderr.slice(1), ["srv: beforeExit timed out after 2 seconds\n"]);

				settle(hook);
				yield* drain;
				yield* TestClock.adjust(2000);
				yield* drain;
				assert.deepStrictEqual(events, ["hook", "timer cancelled", "exit(1)"], "the late settle exits no second time");
				assert.deepStrictEqual(
					stderr.slice(1),
					["srv: beforeExit timed out after 2 seconds\n"],
					"the late settle reports nothing, a rejection included",
				);
			}),
		);
	}

	it.effect("useBeforeExit while a hook is running: the running hook finishes and the new one never runs", () =>
		Effect.gen(function* () {
			const { control, crash, events, stderr } = yield* guardedHost;
			const first = deferred();
			control.useBeforeExit(() => {
				events.push("first");
				return first.promise;
			});
			yield* crash("boom");
			yield* drain;
			assert.deepStrictEqual(events, ["first"]);

			control.useBeforeExit(async () => {
				events.push("second");
			});
			yield* drain;
			assert.deepStrictEqual(events, ["first"], "replacing the hook neither restarts the flush nor exits");

			first.resolve();
			yield* drain;
			assert.deepStrictEqual(events, ["first", "timer cancelled", "exit(1)"]);
			yield* TestClock.adjust(2000);
			yield* drain;
			assert.deepStrictEqual(events, ["first", "timer cancelled", "exit(1)"], "the cancelled bound never fires");
			assert.strictEqual(stderr.length, 1, "only the crash report");
		}),
	);

	it.effect("useBeforeExit while a hook is running, then a second crash: exits at once without the new hook", () =>
		Effect.gen(function* () {
			const { control, crash, events } = yield* guardedHost;
			control.useBeforeExit(() => {
				events.push("first");
				return new Promise<void>(() => undefined);
			});
			yield* crash("first crash");
			yield* drain;
			control.useBeforeExit(async () => {
				events.push("second");
			});
			yield* crash("second crash");
			assert.deepStrictEqual(events, ["first", "exit(1)"]);
		}),
	);
});
