// The names of the three errors `Run` raises inside itself and classifies before a caller sees them. Only one reaches a
// caller as a value: `OutputTooLargeError`, as the `cause` of a `"tooLarge"` `CommandOutputError`.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { ChildProcess } from "effect/process";
import * as CommandError from "../src/CommandError.js";
import * as Capture from "../src/internal/capture.js";
import * as Signaled from "../src/internal/childSignaled.js";
import * as Deadline from "../src/internal/deadline.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

/** Asserts one class: its own name, and the tag and `name` of its instances. */
const named = (type: abstract new (...args: never) => Error, error: Error, name: string) => {
	assert.strictEqual(type.name, name);
	assert.strictEqual(error.name, name);
	assert.strictEqual((error as { readonly _tag?: unknown })._tag, name);
};

describe("the errors Run classifies", () => {
	it("ChildSignaledError", () => {
		const error = new Signaled.ChildSignaledError({ signal: "SIGKILL" });
		named(Signaled.ChildSignaledError, error, "ChildSignaledError");
		assert.strictEqual(
			error.message,
			"@effected/commands: a child was ended by SIGKILL, a signal the run did not send, and the run's failure left it unclassified; the child's output is withheld",
		);
	});

	it("OutputTooLargeError", () => {
		const error = new Capture.OutputTooLargeError({ limit: 4 });
		named(Capture.OutputTooLargeError, error, "OutputTooLargeError");
		assert.strictEqual(
			error.message,
			"@effected/commands: a child's captured output passed its 4-byte limit, and the run's failure left it unclassified; nothing captured is kept here",
		);
	});

	it("DeadlineExceededError", () => {
		const error = new Deadline.DeadlineExceededError({ stopped: { escalated: undefined, status: undefined } });
		named(Deadline.DeadlineExceededError, error, "DeadlineExceededError");
		assert.strictEqual(
			error.message,
			"@effected/commands: a run's timeout elapsed and its child was stopped, and the run's failure left it unclassified",
		);
	});

	it.effect("a caller reads the overflow's tag on the cause, and its name once the error is encoded", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				Run.collect(ChildProcess.make("tool", []), { maxOutputBytes: 4 }).pipe(
					Effect.provide(ScriptedSpawner.make(() => ({ stdout: "12345" })).layer),
				),
			);
			if (!(error instanceof CommandError.CommandOutputError)) return assert.fail("expected a CommandOutputError");
			assert.strictEqual((error.cause as { readonly _tag?: unknown })._tag, "OutputTooLargeError");
			const encoded = yield* Schema.encodeEffect(CommandError.CommandOutputError)(error);
			assert.include(encoded.cause, { name: "OutputTooLargeError" });
		}),
	);
});
