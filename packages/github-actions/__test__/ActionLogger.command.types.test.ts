// The result and error types of `ActionLogger.command` follow `collect`: the typecheck is the assertion. A body
// that compiles proves a field is present; an `@ts-expect-error` that stops erroring fails the typecheck.

import { assert, describe, it } from "@effect/vitest";
import type { Effect, PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import type { ActionCommandExit, ActionCommandResult, CommandOutputLimitError } from "../src/index.js";
import { ActionLogger } from "../src/index.js";

/** Holds when `A` and `B` are the same type. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

const command = ChildProcess.make("node", ["-e", "0"]);
type Success<T> = T extends Effect.Effect<infer A, infer _E, infer _R> ? A : never;
type Failure<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

describe("ActionLogger.command types", () => {
	it("collects by default: stdout and stderr are present, and the limit error is possible", () => {
		const collected = ActionLogger.command(command);
		const withOptions = ActionLogger.command(command, { display: "x", drain: "1 second" });
		const explicit = ActionLogger.command(command, { collect: true });
		const checks: ReadonlyArray<true> = [
			true satisfies Equals<Success<typeof collected>, ActionCommandResult>,
			true satisfies Equals<Success<typeof withOptions>, ActionCommandResult>,
			true satisfies Equals<Success<typeof explicit>, ActionCommandResult>,
			true satisfies Equals<Failure<typeof collected>, PlatformError.PlatformError | CommandOutputLimitError>,
		];
		assert.strictEqual(checks.length, 4);
	});

	it("collect: false offers no stdout or stderr, and fails with PlatformError alone", () => {
		const exit = ActionLogger.command(command, { collect: false });
		const checks: ReadonlyArray<true> = [
			true satisfies Equals<Success<typeof exit>, ActionCommandExit>,
			true satisfies Equals<Failure<typeof exit>, PlatformError.PlatformError>,
		];
		assert.strictEqual(checks.length, 2);
		const read = (result: Success<typeof exit>) => {
			// @ts-expect-error -- nothing was collected, so there is no stdout to read
			return result.stdout;
		};
		assert.isFunction(read);
	});

	it("a collect known only at run time answers the union", () => {
		const collect: boolean = Math.random() > 2;
		const either = ActionLogger.command(command, { collect });
		const checks: ReadonlyArray<true> = [
			true satisfies Equals<Success<typeof either>, ActionCommandExit | ActionCommandResult>,
		];
		assert.strictEqual(checks.length, 1);
	});
});
