import { assert, describe, it } from "@effect/vitest";
import { assertNotSame, assertSame } from "@effected/testing";
import type { Stream } from "effect";
import { Effect, Schema } from "effect";
import { ChildProcess } from "effect/process";
import type {
	CommandFailedErrorOf,
	CommandOutputErrorOf,
	RunCollectError,
	RunDetachSettledError,
	RunJsonError,
	RunJsonLineError,
	RunSpawnError,
	RunStreamError,
	RunTextError,
} from "../src/index.js";
import { CommandFailedError, CommandOutputError, OutputVeil, Run, ScriptedSpawner } from "../src/index.js";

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

assertSame<ErrorOf<ReturnType<typeof Run.collect>>, RunCollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.collectTee>>, RunCollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.exitCode>>, RunCollectError>();
assertSame<ErrorOf<ReturnType<typeof Run.text>>, RunTextError>();
assertSame<ErrorOf<ReturnType<typeof Run.lines>>, RunTextError>();
assertSame<ErrorOf<ReturnType<typeof Run.bytes>>, RunTextError>();
assertSame<ErrorOf<ReturnType<typeof Run.json<{ readonly ok: boolean }, { readonly ok: boolean }>>>, RunJsonError>();
assertSame<
	ErrorOf<ReturnType<typeof Run.jsonLine<{ readonly ok: boolean }, { readonly ok: boolean }>>>,
	RunJsonLineError
>();
assertSame<ErrorOf<ReturnType<typeof Run.succeeds>>, never>();
assertSame<ErrorOf<ReturnType<typeof Run.detach>>, RunSpawnError>();
assertSame<ErrorOf<ReturnType<typeof Run.detachSettled>>, RunDetachSettledError>();
assertSame<
	ReturnType<typeof Run.stream> extends Stream.Stream<infer _A, infer E, infer _R> ? E : never,
	RunStreamError
>();

// ── each alias, by kind ─────────────────────────────────────────────────────

assertSame<FailedKinds<RunCollectError>, "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<RunCollectError>, "tooLarge">();
assertSame<FailedKinds<RunTextError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<RunTextError>, "tooLarge">();
assertSame<FailedKinds<RunJsonError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<RunJsonError>, "notJson" | "schema" | "tooLarge">();
assertSame<FailedKinds<RunJsonLineError>, "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<RunJsonLineError>, "notJson" | "schema" | "tooLarge">();
assertSame<FailedKinds<RunStreamError>, "nonZero" | "spawn" | "signaled" | "timeout">();
assertSame<OutputKinds<RunStreamError>, "tooLarge">();
assertSame<FailedKinds<RunSpawnError>, "spawn">();
assertSame<OutputKinds<RunSpawnError>, never>();
assertSame<FailedKinds<RunDetachSettledError>, "nonZero" | "signaled" | "spawn">();
assertSame<OutputKinds<RunDetachSettledError>, never>();

// The control: the narrowing is real, not the full class under another name.
assertNotSame<RunCollectError, CommandFailedError | CommandOutputError>();
// Every kind, but split one member per kind: not the bare classes, whose `kind` does not narrow the error.
assertNotSame<RunJsonError, CommandFailedError | CommandOutputError>();
assertNotSame<CommandFailedErrorOf<"spawn">, CommandFailedError>();
assertNotSame<CommandOutputErrorOf<"tooLarge">, CommandOutputError>();

// ── the factories answer their own kind ─────────────────────────────────────

assertSame<ReturnType<typeof CommandFailedError.nonZero>["kind"], "nonZero">();
assertSame<ReturnType<typeof CommandFailedError.spawn>["kind"], "spawn">();
assertSame<ReturnType<typeof CommandFailedError.signaled>["kind"], "signaled">();
assertSame<ReturnType<typeof CommandFailedError.timedOut>["kind"], "timeout">();

// ── the consumer's exhaustive mapping ───────────────────────────────────────

/** `Run.collect`'s failure, every kind handled and no unreachable arm. */
const collectArm = (error: RunCollectError): string => {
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
const unreachableArms = (error: RunCollectError): void => {
	if (error._tag === "CommandFailedError") {
		// @ts-expect-error -- Run.collect never fails "nonZero": a non-zero exit is a result.
		if (error.kind === "nonZero") return;
	} else {
		// @ts-expect-error -- "notJson" belongs to Run.json and Run.jsonLine.
		if (error.kind === "notJson") return;
	}
};

/** `Run.json`'s failure: every kind of both, narrowed the same way. */
const jsonArm = (error: RunJsonError): string => {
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
const jsonLineArm = (error: RunJsonLineError): string =>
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
		const error = CommandFailedError.spawn(command, ScriptedSpawner.notFound("tool"));
		assert.strictEqual(collectArm(error), "could not run");
		assert.strictEqual(jsonLineArm(error), "spawn");
		assert.strictEqual(jsonArm(error), "spawn");
		const tooLarge = CommandOutputError.make({ kind: "tooLarge", command: "tool" }) as CommandOutputErrorOf<"tooLarge">;
		assert.strictEqual(collectArm(tooLarge), "too long");
	});
});
