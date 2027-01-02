// The scrub of a failed start's cause, for errors no real spawner of this platform raises. The real ones are
// `e2e/SpawnFailure.e2e.test.ts`.

import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Effect, PlatformError, Redacted, Schema, Stream } from "effect";
import { ChildProcess } from "effect/process";
import * as CommandError from "../src/CommandError.js";
import * as Redaction from "../src/Redaction.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

const MARK = "M4RKER";
const shown = (value: unknown): string =>
	`${inspect(value, { depth: null, showHidden: true })}${inspect(value, { depth: null, showHidden: true, customInspect: false })}`;

/** The cause `CommandFailedError.spawn` stores for a platform failure over `cause`. */
const stored = (
	command: ChildProcess.Command,
	cause: unknown,
	module = "ChildProcess",
): PlatformError.PlatformError => {
	const error = CommandError.spawn(
		command,
		PlatformError.systemError({ _tag: "Unknown", module, method: "spawn", pathOrDescriptor: `at ${MARK}`, cause }),
		[Redacted.make(MARK)],
	);
	assert.notInclude(shown(error), MARK);
	return error.cause as PlatformError.PlatformError;
};

describe("the command an error names", () => {
	// A shell string is the command itself, so `redact` has to reach it on a run that started too.
	const script = ChildProcess.make(`deploy --key ${MARK}`, [], { shell: true });
	const redact = [Redacted.make(MARK)];
	const over = (result: ScriptedSpawner.ScriptResult) => Effect.provide(ScriptedSpawner.make(() => result).layer);

	it.effect("is scrubbed by redact on a non-zero exit, a signal and unusable output", () =>
		Effect.gen(function* () {
			const failures = [
				yield* Effect.flip(Run.text(script, { redact }).pipe(over({ exit: 1 }))),
				yield* Effect.flip(Run.collect(script, { redact }).pipe(over({ signal: "SIGKILL" }))),
				yield* Effect.flip(Stream.runDrain(Run.stream(script, { redact })).pipe(over({ exit: 1 }))),
				yield* Effect.flip(Run.collect(script, { redact, maxOutputBytes: 1 }).pipe(over({ stdout: "long" }))),
				yield* Effect.flip(Run.json(script, Schema.Unknown, { redact }).pipe(over({ stdout: "{" }))),
				yield* Effect.flip(Run.jsonLine(script, Schema.Unknown, { redact }).pipe(over({ stdout: "{" }))),
			];
			assert.deepStrictEqual(
				failures.map((error) => error.command),
				failures.map(() => `deploy --key ${Redaction.REDACTED}`),
			);
			for (const error of failures) assert.notInclude(shown(error), MARK);
		}),
	);
});

describe("the cause of a failed start", () => {
	const command = ChildProcess.make("tool", ["a"]);

	it("drops the fields and the nested values of a thrown error it does not know", () => {
		const nested = Object.assign(new Error("outer", { cause: new Error(MARK) }), { argv: ["tool", MARK] });
		const { reason } = stored(command, nested);
		assert.strictEqual((reason.cause as Error).message, "outer");
		assert.deepStrictEqual(Object.keys(reason.cause as Error), []);
	});

	it("scrubs a thrown string, and passes a value with no text", () => {
		assert.strictEqual(
			stored(command, `could not start ${MARK}`).reason.cause,
			`could not start ${Redaction.REDACTED}`,
		);
		assert.strictEqual(stored(command, 7).reason.cause, 7);
		assert.isFalse(
			"cause" in stored(command, undefined).reason && stored(command, undefined).reason.cause !== undefined,
		);
	});

	it("is total over an error that throws when it is read", () => {
		const hostile = Proxy.revocable(new Error(MARK), {});
		hostile.revoke();
		assert.instanceOf(stored(command, hostile.proxy).reason.cause, Error);
	});

	it("names the command where the spawner did, and keeps another module's own path", () => {
		const own = stored(command, undefined).reason;
		const other = stored(command, undefined, "FileSystem").reason;
		assert.strictEqual(own._tag === "BadArgument" ? "" : own.pathOrDescriptor, "tool a");
		assert.strictEqual(other._tag === "BadArgument" ? "" : other.pathOrDescriptor, `at ${Redaction.REDACTED}`);
	});

	it("scrubs the value of a Redacted argument of any part of a pipeline from the platform's text", () => {
		const pipeline = ChildProcess.make("a", [Redacted.make(MARK)]).pipe(
			ChildProcess.pipeTo(ChildProcess.make("b", [])),
		);
		const error = CommandError.spawn(
			pipeline,
			PlatformError.badArgument({ module: "ChildProcess", method: "spawn", description: `bad ${MARK}` }),
		);
		assert.notInclude(shown(error), MARK);
		assert.strictEqual(error.command, "a | b");
		assert.include((error.cause as Error).message, `bad ${Redaction.REDACTED}`);
	});

	it("leaves the platform's error the caller passed as it was", () => {
		const given = PlatformError.systemError({
			_tag: "NotFound",
			module: "ChildProcess",
			method: "spawn",
			pathOrDescriptor: MARK,
		});
		CommandError.spawn(command, given);
		assert.strictEqual(given.reason._tag === "NotFound" ? given.reason.pathOrDescriptor : "", MARK);
	});
});
