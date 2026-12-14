// The result and error types of `ActionLogger.command` follow `collect`: the typecheck is the assertion. A body
// that compiles proves a field is present; an `@ts-expect-error` that stops erroring fails the typecheck.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { Effect, PlatformError } from "effect";
import { ChildProcess } from "effect/process";
import type { ActionCommandExit, ActionCommandResult, CommandOutputLimitError } from "../src/index.js";
import { ActionLogger } from "../src/index.js";

const command = ChildProcess.make("node", ["-e", "0"]);
type Success<T> = T extends Effect.Effect<infer A, infer _E, infer _R> ? A : never;
type Failure<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

describe("ActionLogger.command types", () => {
	it("collects by default: stdout and stderr are present, and the limit error is possible", () => {
		const collected = ActionLogger.command(command);
		const withOptions = ActionLogger.command(command, { display: "x", drain: "1 second" });
		const explicit = ActionLogger.command(command, { collect: true });
		assertSame<Success<typeof collected>, ActionCommandResult>();
		assertSame<Success<typeof withOptions>, ActionCommandResult>();
		assertSame<Success<typeof explicit>, ActionCommandResult>();
		assertSame<Failure<typeof collected>, PlatformError.PlatformError | CommandOutputLimitError>();
	});

	it("collect: false offers no stdout or stderr, and fails with PlatformError alone", () => {
		const exit = ActionLogger.command(command, { collect: false });
		assertSame<Success<typeof exit>, ActionCommandExit>();
		assertSame<Failure<typeof exit>, PlatformError.PlatformError>();
		const read = (result: Success<typeof exit>) => {
			// @ts-expect-error -- nothing was collected, so there is no stdout to read
			return result.stdout;
		};
		assert.isFunction(read);
	});

	it("a collect known only at run time answers the union", () => {
		const collect: boolean = Math.random() > 2;
		const either = ActionLogger.command(command, { collect });
		assertSame<Success<typeof either>, ActionCommandExit | ActionCommandResult>();
	});
});
