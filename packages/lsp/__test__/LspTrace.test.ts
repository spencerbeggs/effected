import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Effect, Exit, Fiber, Option, Schema } from "effect";
import * as LspStdio from "../src/LspStdio.js";
import * as LspTrace from "../src/LspTrace.js";

const REQUEST = "effected.lsp.LspTrace.request";
const NOTIFICATION = "effected.lsp.LspTrace.notification";
const METHOD = "effected.lsp.method";

/** A parameter value no span may carry, by name, attribute key or attribute value. */
const SEED = "seed-param-4c1d9e";

class HoverFailed extends Schema.TaggedError<HoverFailed>()("HoverFailed", { message: Schema.String }) {}

/** A handler that does its own traced work over its params, so its span must be the message span's child. */
const handler = (params: { readonly text: string }) =>
	Effect.succeed({ contents: params.text }).pipe(Effect.withSpan("Hover.compute"));

const named = (spans: ReadonlyArray<CapturedSpan>, name: string): ReadonlyArray<CapturedSpan> =>
	spans.filter((span) => span.name === name);

const only = (spans: ReadonlyArray<CapturedSpan>, name: string): CapturedSpan => {
	const found = named(spans, name);
	assert.strictEqual(found.length, 1, `exactly one ${name} span`);
	return found[0] as CapturedSpan;
};

/** Every name, attribute key and attribute value the capture holds, as one string. */
const everything = (spans: ReadonlyArray<CapturedSpan>): string =>
	JSON.stringify(spans.map((span) => [span.name, [...span.attributes.entries()].map(([k, v]) => [k, String(v)])]));

describe("LspTrace.request", () => {
	it.effect("opens one server span carrying the method, with the handler's span as its child", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				handler({ text: "ok" }).pipe(LspTrace.request("textDocument/hover")),
			);
			assert.isTrue(Exit.isSuccess(exit));
			const request = only(spans, REQUEST);
			assert.strictEqual(request.kind, "server");
			assert.strictEqual(request.attributes.get(METHOD), "textDocument/hover");
			assert.strictEqual(request.outcome, "success");
			assert.deepStrictEqual(request.parent, Option.none());
			assert.deepStrictEqual(only(spans, "Hover.compute").parent, Option.some(REQUEST));
			assert.strictEqual(spans.length, 2);
		}),
	);

	it.effect("data-first form opens the same span", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(LspTrace.request(handler({ text: "ok" }), "textDocument/hover"));
			assert.strictEqual(only(spans, REQUEST).attributes.get(METHOD), "textDocument/hover");
		}),
	);

	it.effect("a failing handler ends the span failed with error.type set to the tag", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				Effect.fail(new HoverFailed({ message: "boom" })).pipe(LspTrace.request("textDocument/hover")),
			);
			assert.isTrue(Exit.isFailure(exit));
			const request = only(spans, REQUEST);
			assert.strictEqual(request.outcome, "failure");
			assert.strictEqual(request.attributes.get("error.type"), "HoverFailed");
		}),
	);

	it.effect("a defect ends the span as a defect with error.type set to the class name", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.die(new RangeError("bad")).pipe(LspTrace.request("textDocument/hover")),
			);
			const request = only(spans, REQUEST);
			assert.strictEqual(request.outcome, "defect");
			assert.strictEqual(request.attributes.get("error.type"), "RangeError");
		}),
	);

	it.effect("a cancelled request ends the span interrupted, with no error.type", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(Effect.never.pipe(LspTrace.request("textDocument/hover")));
					yield* Effect.yieldNow;
					yield* Fiber.interrupt(fiber);
				}),
			);
			const request = only(spans, REQUEST);
			assert.strictEqual(request.outcome, "interrupt");
			assert.isFalse(request.attributes.has("error.type"));
			assert.strictEqual(request.attributes.get(METHOD), "textDocument/hover");
		}),
	);

	it.effect("records no parameter, result or error message value", () =>
		Effect.gen(function* () {
			const params = { text: SEED };
			const succeeded = yield* SpanCapture.run(handler(params).pipe(LspTrace.request("textDocument/hover")));
			const failed = yield* SpanCapture.run(
				Effect.fail(new HoverFailed({ message: params.text })).pipe(LspTrace.request("textDocument/hover")),
			);
			assert.isTrue(Exit.isSuccess(succeeded.exit));
			// The control: the seed really reached the handler's result and error.
			if (Exit.isSuccess(succeeded.exit)) assert.strictEqual(succeeded.exit.value.contents, SEED);
			assert.strictEqual(only(succeeded.spans, REQUEST).attributes.size, 1);
			assert.notInclude(everything(succeeded.spans), SEED);
			assert.notInclude(everything(failed.spans), SEED);
			assert.strictEqual(only(failed.spans, REQUEST).attributes.get("error.type"), "HoverFailed");
		}),
	);

	it.effect("two sequential requests are two sibling spans, not nested", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					yield* handler({ text: "a" }).pipe(LspTrace.request("textDocument/hover"));
					yield* handler({ text: "b" }).pipe(LspTrace.request("textDocument/definition"));
				}).pipe(Effect.withSpan("Dispatcher.test")),
			);
			const requests = named(spans, REQUEST);
			assert.deepStrictEqual(
				requests.map((span) => [span.attributes.get(METHOD), span.parent]),
				[
					["textDocument/hover", Option.some("Dispatcher.test")],
					["textDocument/definition", Option.some("Dispatcher.test")],
				],
			);
			assert.deepStrictEqual(
				named(spans, "Hover.compute").map((span) => span.parent),
				[Option.some(REQUEST), Option.some(REQUEST)],
			);
		}),
	);
});

describe("LspTrace.notification", () => {
	it.effect("opens one server span carrying the method, with the handler's span as its child", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				handler({ text: SEED }).pipe(LspTrace.notification("textDocument/didOpen")),
			);
			assert.isTrue(Exit.isSuccess(exit));
			const notification = only(spans, NOTIFICATION);
			assert.strictEqual(notification.kind, "server");
			assert.strictEqual(notification.attributes.get(METHOD), "textDocument/didOpen");
			assert.strictEqual(notification.outcome, "success");
			assert.deepStrictEqual(only(spans, "Hover.compute").parent, Option.some(NOTIFICATION));
			assert.lengthOf(named(spans, REQUEST), 0);
			assert.notInclude(everything(spans), SEED);
		}),
	);

	it.effect("a failing notification handler ends the span failed with error.type set to the tag", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.fail(new HoverFailed({ message: SEED })).pipe(LspTrace.notification("textDocument/didChange")),
			);
			const notification = only(spans, NOTIFICATION);
			assert.strictEqual(notification.outcome, "failure");
			assert.strictEqual(notification.attributes.get("error.type"), "HoverFailed");
			assert.notInclude(everything(spans), SEED);
		}),
	);
});

describe("process lifetime", () => {
	it.effect("LspStdio.launch opens no span around the server's loop", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				LspStdio.launch(
					handler({ text: "a" }).pipe(
						LspTrace.request("textDocument/hover"),
						Effect.as({ reason: "closed" as const, shutdownReceived: true }),
					),
				),
			);
			assert.deepStrictEqual(exit, Exit.succeed(0 as const));
			assert.deepStrictEqual(only(spans, REQUEST).parent, Option.none());
			assert.deepStrictEqual(
				spans.map((span) => span.name),
				[REQUEST, "Hover.compute"],
			);
		}),
	);
});
