// The README's examples, compiled and run, so the published page cannot drift from the API.
import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Cause, Clock, Effect, Exit, Metric, Option, Schema } from "effect";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";
import * as CauseMessage from "../src/CauseMessage.js";
import * as ErrorType from "../src/ErrorType.js";
import * as SpanSeal from "../src/SpanSeal.js";
import * as SpanVeil from "../src/SpanVeil.js";
import * as SpawnMetrics from "../src/SpawnMetrics.js";

export const mintToken = Effect.fn("Tokens.mint")(function* (subject: string) {
	yield* Effect.annotateCurrentSpan("tokens.kind", "session");
	return { subject, token: `token for ${subject}` };
}, SpanSeal.seal);

export const readToken = Effect.succeed("a stored token").pipe(SpanSeal.seal, Effect.withSpan("Tokens.read"));

export class ReplyError extends Schema.TaggedError<ReplyError>()("ReplyError", {
	status: Schema.Number,
	body: Schema.optionalKey(Schema.String),
}) {}

const withoutBody = (error: unknown): unknown =>
	error instanceof ReplyError ? ReplyError.make({ status: error.status }) : error;

export const exchange = SpanVeil.unveiled(
	Effect.fn("Session.exchange")(function* (code: string) {
		if (code === "") return yield* ReplyError.make({ status: 400, body: "the code was empty" });
		return { token: `token for ${code}` };
	}, SpanVeil.veil(withoutBody)),
);

const spawns = {
	count: Metric.counter("myapp.spawn.count", { attributes: { unit: "{process}" }, incremental: true }),
	duration: Metric.histogram("myapp.spawn.duration", {
		attributes: { unit: "s" },
		boundaries: [0.1, 1, 10, 60],
	}),
} satisfies SpawnMetrics.Instruments;

export const exitCodeOf = (command: ChildProcess.Command) =>
	Effect.scoped(
		Effect.gen(function* () {
			const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
			const start = yield* Clock.currentTimeNanos;
			const handle = yield* SpawnMetrics.observeSpawn(spawns, spawner.spawn(command));
			return yield* SpawnMetrics.observeExit(spawns, handle, start);
		}),
	);

const failure = new Error("Failed to execute statement", { cause: new Error("SQLITE_BUSY: database is locked") });

export const text = CauseMessage.fromUnknown(failure);
// "Failed to execute statement: SQLITE_BUSY: database is locked"
export const type = ErrorType.fromCause(Cause.fail(failure));
// "Error"

const spanExits = <A, E>(effect: Effect.Effect<A, E>) =>
	Effect.map(SpanCapture.run(effect), ({ exit, spans }) => ({
		exit,
		inSpan: JSON.stringify(spans.map((span) => Option.getOrUndefined(span.exit))),
	}));

describe("README examples", () => {
	it.effect("a sealed token reaches the caller and no span", () =>
		Effect.gen(function* () {
			const minted = yield* spanExits(mintToken("ada"));
			assert.deepStrictEqual(minted.exit, Exit.succeed({ subject: "ada", token: "token for ada" }));
			assert.notInclude(minted.inSpan, "token for ada");
			const read = yield* spanExits(readToken);
			assert.deepStrictEqual(read.exit, Exit.succeed("a stored token"));
			assert.notInclude(read.inSpan, "stored");
		}),
	);

	it.effect("a veiled exchange keeps the token and the body from the span", () =>
		Effect.gen(function* () {
			const refused = yield* spanExits(exchange(""));
			assert.include(refused.inSpan, "400");
			assert.notInclude(refused.inSpan, "the code was empty");
			assert.strictEqual((yield* Effect.flip(exchange(""))).body, "the code was empty");
			assert.notInclude((yield* spanExits(exchange("abc"))).inSpan, "abc");
		}),
	);

	it("exitCodeOf takes a command", () => assert.isFunction(exitCodeOf));

	it("reads the error as the comments say", () => {
		assert.strictEqual(text, "Failed to execute statement: SQLITE_BUSY: database is locked");
		assert.strictEqual(type, "Error");
	});
});
