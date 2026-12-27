import { assert, describe, it } from "@effect/vitest";
import { Cause, Console, Effect, References } from "effect";
import { CliLogger } from "../src/CliLogger.js";

/**
 * A `Console` that keeps the two streams apart.
 *
 * @remarks
 * The whole point of reading the `Console` off the fiber is that this is
 * possible at all: a `process.stdout` write is untestable without stubbing a
 * global inside a runner that is itself writing to those streams, which is
 * exactly why nobody notices when the split regresses.
 *
 * `Object.create(console)` inherits the members neither the logger nor these
 * assertions touch, so the double stays a `Console` without restating one.
 */
const capturing = (): { readonly console: Console.Console; readonly out: string[]; readonly err: string[] } => {
	const out: string[] = [];
	const err: string[] = [];
	const console_: Console.Console = Object.assign(Object.create(console) as Console.Console, {
		log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
		error: (...args: ReadonlyArray<unknown>) => err.push(args.map(String).join(" ")),
	});
	return { console: console_, out, err };
};

const capture = (
	program: Effect.Effect<void>,
	options: Parameters<typeof CliLogger.layer>[0] = {},
): Effect.Effect<{ out: string[]; err: string[] }> =>
	Effect.gen(function* () {
		const { console: double, out, err } = capturing();
		yield* program.pipe(Effect.provide(CliLogger.layer(options)), Effect.provideService(Console.Console, double));
		return { out, err };
	});

describe("CliLogger", () => {
	it.effect("writes info to stderr and errors to stderr under the default stderrFrom", () =>
		Effect.gen(function* () {
			const { out, err } = yield* capture(
				Effect.gen(function* () {
					yield* Effect.log("progress");
					yield* Effect.logError("broke");
				}),
			);

			assert.deepStrictEqual(out, []);
			assert.deepStrictEqual(err, ["progress", "broke"]);
		}),
	);

	it.effect("routes every level at or above Error to stderr, and nothing below, with stderrFrom Error", () =>
		Effect.gen(function* () {
			const { out, err } = yield* capture(
				Effect.gen(function* () {
					yield* Effect.logDebug("debug");
					yield* Effect.logInfo("info");
					yield* Effect.logWarning("warn");
					yield* Effect.logError("error");
					yield* Effect.logFatal("fatal");
				}).pipe(Effect.provideService(References.MinimumLogLevel, "Debug")),
				{ stderrFrom: "Error" },
			);

			// The discriminating mutant for this logger is "route everything to
			// stdout". Warn is the boundary that catches it: it must NOT be stderr.
			assert.deepStrictEqual(err, ["error", "fatal"]);
			assert.deepStrictEqual(out, ["debug", "info", "warn"]);
		}),
	);

	it.effect("renders plainly, with no timestamp, level or fiber id", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.log("a plain line"));

			assert.deepStrictEqual(err, ["a plain line"]);
			assert.notMatch(err[0] ?? "", /^\[|INFO|\(#\d+\)/);
		}),
	);

	it.effect("joins a variadic message with spaces", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.log("synced", 3, "repos"));

			assert.deepStrictEqual(err, ["synced 3 repos"]);
		}),
	);

	it.effect("by default routes Info and Warning to stderr, keeping stdout for program output (#716)", () =>
		Effect.gen(function* () {
			const { console: double, out, err } = capturing();
			yield* Effect.logInfo("info line").pipe(
				Effect.andThen(Effect.logWarning("warning line")),
				Effect.andThen(Console.log("the document")),
				Effect.provide(CliLogger.layer()),
				Effect.provideService(Console.Console, double),
			);
			assert.deepStrictEqual(err, ["info line", "warning line"]);
			assert.deepStrictEqual(out, ["the document"]);
		}),
	);

	it.effect("stderrFrom still opts back into stdout for lower levels", () =>
		Effect.gen(function* () {
			const { console: double, out, err } = capturing();
			yield* Effect.logInfo("info line").pipe(
				Effect.provide(CliLogger.layer({ stderrFrom: "Error" })),
				Effect.provideService(Console.Console, double),
			);
			assert.deepStrictEqual(out, ["info line"]);
			assert.deepStrictEqual(err, []);
		}),
	);

	it.effect("honours LogToStderr by forcing everything to stderr", () =>
		Effect.gen(function* () {
			// stderrFrom: "Error" so that, without the force, "progress" (Info)
			// would land on stdout — the force is what has to move it to stderr.
			// Under the default "All" this would already route Info to stderr on
			// its own, making the LogToStderr force untested.
			const { out, err } = yield* capture(
				Effect.gen(function* () {
					yield* Effect.log("progress");
					yield* Effect.logError("broke");
				}).pipe(Effect.provideService(References.LogToStderr, true)),
				{ stderrFrom: "Error" },
			);

			assert.deepStrictEqual(err, ["progress", "broke"]);
			// It forces one direction only: it must never move an error onto stdout.
			assert.deepStrictEqual(out, []);
		}),
	);

	it.effect("takes a custom renderer and a custom stderr threshold", () =>
		Effect.gen(function* () {
			const { out, err } = yield* capture(
				Effect.gen(function* () {
					yield* Effect.logInfo("info");
					yield* Effect.logWarning("warn");
				}).pipe(Effect.provideService(References.MinimumLogLevel, "Debug")),
				{ render: (message) => `> ${String(message)}`, stderrFrom: "Warn" },
			);

			assert.deepStrictEqual(out, ["> info"]);
			assert.deepStrictEqual(err, ["> warn"]);
		}),
	);
});

describe("CliLogger prints an entry's cause (#1838)", () => {
	it.effect("a warning's failure follows the message, on stderr, with no stack trace", () =>
		Effect.gen(function* () {
			const { out, err } = yield* capture(
				Effect.logWarning("could not save", Cause.fail(new Error("disk full", { cause: new Error("ENOSPC") }))),
			);
			assert.deepStrictEqual(err, ["could not save: disk full: ENOSPC"]);
			assert.deepStrictEqual(out, []);
		}),
	);

	it.effect("a defect is its message", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.logError("crashed", Cause.die(new TypeError("x is not a function"))));
			assert.deepStrictEqual(err, ["crashed: x is not a function"]);
		}),
	);

	it.effect("every reason of a composite cause is named, in order", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(
				Effect.logError("both", Cause.combine(Cause.fail(new Error("first")), Cause.die(new Error("second")))),
			);
			assert.deepStrictEqual(err, ["both: first; second"]);
		}),
	);

	it.effect("an interrupt-only cause and an empty one add nothing", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(
				Effect.logError("stopped", Cause.interrupt(1)).pipe(Effect.andThen(Effect.logError("nothing", Cause.empty))),
			);
			assert.deepStrictEqual(err, ["stopped", "nothing"]);
		}),
	);

	it.effect("a cause logged with no message is its reason alone", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.logError(Cause.fail(new Error("disk full"))));
			assert.deepStrictEqual(err, ["disk full"]);
		}),
	);

	it.effect("a failure with no text adds nothing, not a dangling colon", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.logError("failed", Cause.fail(new Error(""))));
			assert.deepStrictEqual(err, ["failed"]);
		}),
	);

	it.effect("the reason stays on the message's stream when stderrFrom sends the line to stdout", () =>
		Effect.gen(function* () {
			const { out, err } = yield* capture(Effect.logInfo("skipped", Cause.fail(new Error("offline"))), {
				stderrFrom: "Error",
			});
			assert.deepStrictEqual(out, ["skipped: offline"]);
			assert.deepStrictEqual(err, []);
		}),
	);

	it.effect("a custom render is still given the message alone, and the reason follows its text", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.logError("broke", Cause.fail(new Error("disk full"))), {
				render: (message) => `> ${String(message)}`,
			});
			assert.deepStrictEqual(err, ["> broke: disk full"]);
		}),
	);

	it.effect("cause: false writes the message alone", () =>
		Effect.gen(function* () {
			const { err } = yield* capture(Effect.logError("broke", Cause.fail(new Error("disk full"))), { cause: false });
			assert.deepStrictEqual(err, ["broke"]);
		}),
	);
});
