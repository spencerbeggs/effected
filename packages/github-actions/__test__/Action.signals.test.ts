// `Action.run`'s signal listeners, in process: when they are installed, that
// they are removed on every exit path, and what calling one does. No signal is
// sent here (the real-signal cases are `Action.signals.int.test.ts`): the
// listener `Action.run` installed is found by diffing `process.listeners` and
// called directly, so nothing reaches the test runner's own listeners.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Ref } from "effect";
import { afterEach, vi } from "vitest";
import type { ActionRunOptions, ActionServices } from "../src/index.js";
import { Action } from "../src/index.js";

afterEach(() => {
	vi.unstubAllEnvs();
});

type Listener = (signal: NodeJS.Signals) => void;

const listenerCounts = (): { readonly SIGINT: number; readonly SIGTERM: number } => ({
	SIGINT: process.listenerCount("SIGINT"),
	SIGTERM: process.listenerCount("SIGTERM"),
});

/**
 * The one `SIGINT` listener present now that was not in `before`: the one `Action.run` installed. Throws when there
 * is not exactly one, so a run with no listener fails here rather than waiting forever.
 */
const installed = (before: ReadonlyArray<Listener>): Listener => {
	const added = (process.listeners("SIGINT") as Array<Listener>).filter((listener) => !before.includes(listener));
	const [listener] = added;
	if (added.length !== 1 || listener === undefined)
		throw new Error(`expected one new SIGINT listener, found ${added.length}`);
	return listener;
};

/**
 * Run `Action.run` with `console.log` captured and `process.exitCode` restored on every path, returning the lines
 * and the exit code it left.
 */
const run = async <E>(
	program: Effect.Effect<void, E, ActionServices>,
	options?: ActionRunOptions<never>,
): Promise<{ readonly lines: ReadonlyArray<string>; readonly exitCode: typeof process.exitCode }> => {
	const lines: Array<string> = [];
	const spy = vi.spyOn(console, "log").mockImplementation((...parts: ReadonlyArray<unknown>) => {
		lines.push(parts.map(String).join(" "));
	});
	const previous = process.exitCode;
	vi.stubEnv("RUNNER_DEBUG", undefined);
	try {
		await Action.run(program, options);
		return { lines, exitCode: process.exitCode };
	} finally {
		spy.mockRestore();
		process.exitCode = previous;
	}
};

describe("Action.run signal listeners", () => {
	it("installs one SIGINT and one SIGTERM listener while the program runs, by default", async () => {
		const before = listenerCounts();
		let during: ReturnType<typeof listenerCounts> | undefined;
		await run(
			Effect.sync(() => {
				during = listenerCounts();
			}),
		);
		assert.deepStrictEqual(during, { SIGINT: before.SIGINT + 1, SIGTERM: before.SIGTERM + 1 });
	});

	it("installs none with interruptOnSignal false", async () => {
		const before = listenerCounts();
		let during: ReturnType<typeof listenerCounts> | undefined;
		await run(
			Effect.sync(() => {
				during = listenerCounts();
			}),
			{ interruptOnSignal: false },
		);
		assert.deepStrictEqual(during, before);
		assert.deepStrictEqual(listenerCounts(), before);
	});

	for (const [name, program, exitCode] of [
		["success", Effect.void, undefined],
		["a typed failure", Effect.fail("boom"), 1],
		["a defect", Effect.die(new Error("boom")), 1],
		["an interruption", Effect.interrupt, 1],
	] as const) {
		it(`removes both listeners when the run ends with ${name}`, async () => {
			const before = listenerCounts();
			const result = await run(program);
			assert.deepStrictEqual(listenerCounts(), before);
			assert.strictEqual(result.exitCode, exitCode);
		});
	}

	it("a signal interrupts the program, runs its finalizer, leaves 143 for SIGTERM and removes both listeners", async () => {
		const before = listenerCounts();
		const beforeListeners = process.listeners("SIGINT") as Array<Listener>;
		const finalized = Ref.makeUnsafe(0);
		const result = await run(
			Effect.gen(function* () {
				yield* Effect.addFinalizer(() => Ref.update(finalized, (n) => n + 1));
				const listener = installed(beforeListeners);
				listener("SIGTERM");
				// The second signal is ignored rather than restarting the interruption.
				listener("SIGINT");
				return yield* Effect.never;
			}).pipe(Effect.scoped),
		);
		assert.strictEqual(Ref.getUnsafe(finalized), 1);
		assert.strictEqual(result.exitCode, 143);
		assert.deepStrictEqual(listenerCounts(), before);
		assert.include(result.lines, "Received SIGTERM; interrupting the action so its finalizers run.");
		assert.include(result.lines, "Received SIGINT while the action is still interrupting; waiting for its finalizers.");
		assert.include(result.lines, "Action interrupted by SIGTERM; its finalizers have run.");
		assert.isFalse(result.lines.some((line) => line.startsWith("::error::")));
	});

	it("a program that fails while being interrupted keeps the ::error:: line and takes the signal's code", async () => {
		const beforeListeners = process.listeners("SIGINT") as Array<Listener>;
		const result = await run(
			Effect.gen(function* () {
				yield* Effect.addFinalizer(() => Effect.die(new Error("cleanup broke")));
				installed(beforeListeners)("SIGINT");
				return yield* Effect.never;
			}).pipe(Effect.scoped),
		);
		assert.strictEqual(result.exitCode, 130);
		assert.isTrue(result.lines.some((line) => line.startsWith("::error::Action failed: [defect]")));
	});

	it("a signal during the run layer's release, after the program succeeded, leaves the success alone", async () => {
		const beforeListeners = process.listeners("SIGINT") as Array<Listener>;
		const signalOnRelease = Layer.effectDiscard(
			Effect.addFinalizer(() =>
				Effect.sync(() => {
					installed(beforeListeners)("SIGINT");
				}),
			),
		);
		const result = await run(Effect.void, { layer: signalOnRelease });
		assert.include(result.lines, "Received SIGINT; interrupting the action so its finalizers run.");
		assert.strictEqual(result.exitCode, undefined);
	});

	it("a signal inside an uninterruptible region takes effect when the region ends", async () => {
		const beforeListeners = process.listeners("SIGINT") as Array<Listener>;
		const finished = Ref.makeUnsafe(false);
		const result = await run(
			Effect.uninterruptible(
				Effect.sync(() => {
					installed(beforeListeners)("SIGINT");
				}).pipe(Effect.andThen(Ref.set(finished, true))),
			).pipe(Effect.andThen(Effect.never)),
		);
		assert.isTrue(Ref.getUnsafe(finished));
		assert.strictEqual(result.exitCode, 130);
	});
});
