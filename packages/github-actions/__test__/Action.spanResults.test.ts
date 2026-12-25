import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Context, Effect, Exit, Layer, Option, Schema } from "effect";
import type { HttpClientError } from "effect/http";
import { HttpClient, HttpClientResponse } from "effect/http";
import { afterEach, vi } from "vitest";
import { Action } from "../src/index.js";

const SECRET = "s3cret-token";
const BODY = "s3cret-body";

class Refused extends Schema.TaggedError<Refused>()("Refused", { message: Schema.String }) {}

/** Answers 401 at `/denied`, and the body anywhere else. */
const client = HttpClient.make((request, url) =>
	Effect.succeed(
		HttpClientResponse.fromWeb(request, new Response(BODY, { status: url.pathname === "/denied" ? 401 : 200 })),
	),
);
const headers = { authorization: `Bearer ${SECRET}` };

/** A value, a response body and a failure, each under a span, and two of core's own HTTP client spans, one a 401. */
const program = Effect.gen(function* () {
	const token = yield* Effect.succeed(SECRET).pipe(Effect.withSpan("Test.token"));
	const body = yield* client.get("https://api.test/item", { headers }).pipe(
		Effect.flatMap((response) => response.text),
		Effect.withSpan("Test.fetch"),
	);
	yield* client.get("https://api.test/denied", { headers });
	const refused = yield* Effect.fail(Refused.make({ message: "no" })).pipe(
		Effect.withSpan("Test.refused"),
		Effect.flip,
	);
	return { token, body, refused };
});

const ended = (spans: ReadonlyArray<CapturedSpan>, match: (span: CapturedSpan) => boolean) => {
	const span = spans.find(match);
	if (span === undefined || Option.isNone(span.exit)) return assert.fail("no such span ended");
	return { span, exit: span.exit.value };
};

const isClient = (status: number) => (span: CapturedSpan) =>
	span.attributes.get("http.response.status_code") === status;

/** The one error a span failed with. */
const errorOf = (exit: Exit.Exit<unknown, unknown>): Record<string, unknown> =>
	Exit.isFailure(exit) ? (Cause.squash(exit.cause) as Record<string, unknown>) : assert.fail("the span succeeded");

/**
 * Every successful span ended with nothing in it, and still as a success. Every failed one still failed, with its
 * error's text and no live error: a plain object that is its own JSON, so nothing can hide in it from the search below.
 */
const assertNoLiveValues = (spans: ReadonlyArray<CapturedSpan>): void => {
	const successes = [
		(span: CapturedSpan) => span.name === "Test.token",
		(span: CapturedSpan) => span.name === "Test.fetch",
		isClient(200),
	];
	for (const match of successes) {
		const { span, exit } = ended(spans, match);
		assert.strictEqual(span.outcome, "success", span.name);
		assert.isTrue(Exit.isSuccess(exit) && exit.value === undefined, `${span.name} ended with a value`);
	}
	for (const span of spans) {
		const seen = inspect([span.attributes, span.exit], { depth: null, showHidden: true });
		assert.notInclude(seen, SECRET, span.name);
		assert.notInclude(seen, BODY, span.name);
	}
	const refused = ended(spans, (span) => span.name === "Test.refused");
	const denied = ended(spans, isClient(401));
	for (const { exit, span } of [refused, denied]) {
		assert.strictEqual(span.outcome, "failure", span.name);
		const error = errorOf(exit);
		assert.strictEqual(Object.getPrototypeOf(error), Object.prototype, "not the live error");
		assert.deepStrictEqual(JSON.parse(JSON.stringify(error)), error);
		assert.notInclude(JSON.stringify(error), SECRET);
		assert.isTrue(String(error.stack).startsWith(`${error.name}: ${error.message}`));
	}
	assert.include(errorOf(refused.exit), { name: "Refused", message: "no" });
	assert.strictEqual(errorOf(denied.exit).name, "HttpClientError");
	assert.include(String(errorOf(denied.exit).message), "401");
	assert.deepStrictEqual(errorOf(denied.exit).reason, { _tag: "StatusCodeError" });
};

/** A capture, and a telemetry layer that installs its tracer, as an application's own layer would. */
const makeCapture = Effect.map(Layer.build(SpanCapture.layer), (context) => ({
	telemetry: Layer.succeedContext(context),
	spans: Context.get(context, SpanCapture).spans,
}));

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("Action.run and what a span produced", () => {
	it.effect("control: with no carrier, the same tracer is given the token, the body and the request's header", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(program);
			const resultOf = (match: (span: CapturedSpan) => boolean) => {
				const { exit } = ended(spans, match);
				return Exit.isSuccess(exit) ? exit.value : assert.fail("the span failed");
			};
			assert.strictEqual(
				resultOf((span) => span.name === "Test.token"),
				SECRET,
			);
			assert.strictEqual(
				resultOf((span) => span.name === "Test.fetch"),
				BODY,
			);
			const response = resultOf(isClient(200)) as HttpClientResponse.HttpClientResponse;
			assert.include(response.request.headers.authorization, SECRET);
			const denied = errorOf(ended(spans, isClient(401)).exit) as unknown as HttpClientError.HttpClientError;
			assert.include(denied.request.headers.authorization, SECRET, "a 401's error holds the live request");
		}),
	);

	it.effect("a tracer in the layer option is handed no live value or error", () =>
		Effect.gen(function* () {
			const { spans, telemetry } = yield* makeCapture;
			vi.stubEnv("GITHUB_REPOSITORY", "acme/example");
			vi.stubEnv("RUNNER_DEBUG", undefined);
			let produced: unknown;
			const recorded = Effect.asVoid(
				Effect.tap(program, (value) =>
					Effect.sync(() => {
						produced = value;
					}),
				),
			);
			yield* Effect.promise(() => Action.run(recorded, { layer: telemetry }));
			assert.deepInclude(produced, { token: SECRET, body: BODY }, "the program keeps its values");
			assertNoLiveValues(yield* spans);
		}),
	);

	it.effect("a layer that installs no tracer is built as it was, and its services reach the program", () =>
		Effect.gen(function* () {
			class Name extends Context.Service<Name, string>()("test/Name") {}
			vi.stubEnv("GITHUB_REPOSITORY", "acme/example");
			let name = "";
			const read = Effect.flatMap(Name, (value) =>
				Effect.sync(() => {
					name = value;
				}),
			);
			yield* Effect.promise(() => Action.run(read, { layer: Layer.succeed(Name, "item") }));
			assert.strictEqual(name, "item");
		}),
	);
});
