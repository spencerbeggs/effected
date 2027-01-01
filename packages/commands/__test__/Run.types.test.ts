import { assert, describe, it } from "@effect/vitest";
import { assertNotSame, assertSame } from "@effected/testing";
import type { Stream } from "effect";
import { Effect, Schema } from "effect";
import { ChildProcess } from "effect/process";
import * as CommandError from "../src/CommandError.js";
import * as OutputVeil from "../src/OutputVeil.js";
import * as Run from "../src/Run.js";
import { ScriptedSpawner } from "../src/testing.js";

/**
 * Each `Run` member declares exactly the failure kinds it can raise. The assertions are COMPILE-TIME: `types:check`
 * runs them, and the runtime test at the bottom only registers the file. The `switch` functions are the consumer's
 * view: each handles every kind its member declares and nothing else, so an arm for a kind the member cannot raise is
 * a type error (`@ts-expect-error` below), and a member that widened would leave a kind unhandled at `satisfies never`.
 */

const command = ChildProcess.make("tool", []);
const Payload = Schema.Struct({ ok: Schema.Boolean });

/** The error type of a member's effect. */
type ErrorOf<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;
/** The `kind` of each error class in `E`, split by tag. */
type FailedKinds<E> = E extends { readonly _tag: "CommandFailedError"; readonly kind: infer K } ? K : never;
type OutputKinds<E> = E extends { readonly _tag: "CommandOutputError"; readonly kind: infer K } ? K : never;

// ── each member's declared failure, by alias ────────────────────────────────

assertSame<ErrorOf<ReturnType<typeof Run.collect>>, Run.CollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.collectTee>>, Run.CollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.exitCode>>, Run.CollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.text>>, Run.TextError>();
assertSame<ErrorOf<ReturnType<typeof Run.lines>>, Run.TextError>();
assertSame<ErrorOf<ReturnType<typeof Run.bytes>>, Run.TextError>();
assertSame<ErrorOf<ReturnType<typeof Run.json<{ readonly ok: boolean }, { readonly ok: boolean }>>>, Run.JsonError>();
assertSame<
	ErrorOf<ReturnType<typeof Run.jsonLine<{ readonly ok: boolean }, { readonly ok: boolean }>>>,
	Run.JsonLineError
>();
assertSame<ErrorOf<ReturnType<typeof Run.succeeds>>, never>();
assertSame<ErrorOf<ReturnType<typeof Run.detach>>, Run.SpawnError>();
assertSame<ErrorOf<ReturnType<typeof Run.detachSettled>>, Run.DetachSettledError>();
assertSame<
	ReturnType<typeof Run.stream> extends Stream.Stream<infer _A, infer E, infer _R> ? E : never,
	Run.StreamError
>();

// ── each alias, by kind ─────────────────────────────────────────────────────

assertSame<FailedKinds<Run.CollectError>, "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<Run.CollectError>, "tooLarge">();
assertSame<FailedKinds<Run.TextError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<Run.TextError>, "tooLarge">();
assertSame<FailedKinds<Run.JsonError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<Run.JsonError>, "notJson" | "schema" | "tooLarge">();
assertSame<FailedKinds<Run.JsonLineError>, "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<Run.JsonLineError>, "notJson" | "schema" | "tooLarge">();
assertSame<FailedKinds<Run.StreamError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<Run.StreamError>, "tooLarge">();
assertSame<FailedKinds<Run.SpawnError>, "spawn">();
assertSame<OutputKinds<Run.SpawnError>, never>();
assertSame<FailedKinds<Run.DetachSettledError>, "nonZero" | "signaled" | "spawn">();
assertSame<OutputKinds<Run.DetachSettledError>, never>();

// The control: the narrowing is real, not the full class under another name.
assertNotSame<Run.CollectError, CommandError.CommandFailedError | CommandError.CommandOutputError>();
// Every kind, but split one member per kind: not the bare classes, whose `kind` does not narrow the error.
assertNotSame<Run.JsonError, CommandError.CommandFailedError | CommandError.CommandOutputError>();
assertNotSame<CommandError.CommandFailedErrorOf<"spawn">, CommandError.CommandFailedError>();
assertNotSame<CommandError.CommandOutputErrorOf<"tooLarge">, CommandError.CommandOutputError>();

// ── the factories answer their own kind ─────────────────────────────────────

assertSame<ReturnType<typeof CommandError.nonZero>["kind"], "nonZero">();
assertSame<ReturnType<typeof CommandError.spawn>["kind"], "spawn">();
assertSame<ReturnType<typeof CommandError.signaled>["kind"], "signaled">();
assertSame<ReturnType<typeof CommandError.timedOut>["kind"], "timeout">();

// ── the consumer's exhaustive mapping ───────────────────────────────────────

/** `Run.collect`'s failure, every kind handled and no unreachable arm. */
const collectArm = (error: Run.CollectError): string => {
	if (error._tag === "CommandOutputError") {
		switch (error.kind) {
			case "tooLarge":
				return "too long";
			default:
				return error satisfies never;
		}
	}
	switch (error.kind) {
		case "spawn":
			return "could not run";
		case "signaled":
			return "signaled";
		case "timeout":
			return "timed out";
		default:
			return error satisfies never;
	}
};

/** Never called: the `@ts-expect-error` lines are what the typecheck reads. */
const unreachableArms = (error: Run.CollectError): void => {
	if (error._tag === "CommandFailedError") {
		// @ts-expect-error -- Run.collect never fails "nonZero": a non-zero exit is a result.
		if (error.kind === "nonZero") return;
	} else {
		// @ts-expect-error -- "notJson" belongs to Run.json and Run.jsonLine.
		if (error.kind === "notJson") return;
	}
};

/** `Run.json`'s failure: every kind of both, narrowed the same way. */
const jsonArm = (error: Run.JsonError): string => {
	switch (error.kind) {
		case "nonZero":
		case "spawn":
		case "signaled":
		case "timeout":
		case "notJson":
		case "schema":
		case "tooLarge":
			return error.kind;
		default:
			return error satisfies never;
	}
};

/** `Run.jsonLine`'s failure: every output kind, and no `"nonZero"`. */
const jsonLineArm = (error: Run.JsonLineError): string =>
	error._tag === "CommandOutputError"
		? error.kind
		: error.kind === "spawn" || error.kind === "signaled" || error.kind === "timeout"
			? error.kind
			: (error satisfies never);

// `OutputVeil.catchCauseAlways` keeps the member's failure through a cause mapping, in both call forms, and the
// handler's cause is typed from the effect it is piped onto.
const mappedPiped = Run.text(command).pipe(
	OutputVeil.catchCauseAlways((cause) => Effect.failCause(OutputVeil.commandStandInCause(cause))),
);
const mappedDirect = OutputVeil.catchCauseAlways(Run.text(command), (cause) =>
	Effect.failCause(OutputVeil.commandStandInCause(cause)),
);
assertSame<typeof mappedPiped, ReturnType<typeof Run.text>>();
assertSame<typeof mappedDirect, ReturnType<typeof Run.text>>();

describe("Run's declared failures", () => {
	it("are pinned by the typecheck", () => {
		// The member calls only build effects; nothing runs.
		void [Run.collect(command), Run.jsonLine(command, Payload), unreachableArms];
		const error = CommandError.spawn(command, ScriptedSpawner.notFound("tool"));
		assert.strictEqual(collectArm(error), "could not run");
		assert.strictEqual(jsonLineArm(error), "spawn");
		assert.strictEqual(jsonArm(error), "spawn");
		const tooLarge = CommandError.CommandOutputError.make({
			kind: "tooLarge",
			command: "tool",
		}) as CommandError.CommandOutputErrorOf<"tooLarge">;
		assert.strictEqual(collectArm(tooLarge), "too long");
	});
});
