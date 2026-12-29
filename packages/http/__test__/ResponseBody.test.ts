import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { ByteSize, Cause, Effect, Exit, Option, Stream } from "effect";
import type { HttpIncomingMessage } from "effect/http";
import { HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as ResponseBody from "../src/ResponseBody.js";

const request = HttpClientRequest.get("https://example.test/body");

/** A client response over a web `Response`, as `FetchHttpClient` builds one. */
const respond = (
	body: ReadableStream<Uint8Array> | Uint8Array | null,
	headers: Record<string, string> = {},
): HttpClientResponse.HttpClientResponse => HttpClientResponse.fromWeb(request, new Response(body, { headers }));

const bytes = (length: number, fill = 0x61): Uint8Array => new Uint8Array(length).fill(fill);

/**
 * A body that serves `chunkSize`-byte chunks on demand and counts each pull, with no prefetch (`highWaterMark: 0`).
 * Every pull past `allowedPulls` errors the stream, so a read that went on past the cap would fail with that error,
 * not the cap's. `forever` keeps serving chunks with no end.
 */
const countedBody = (chunkSize: number, allowedPulls: number) => {
	const state = { pulls: 0 };
	const stream = new ReadableStream<Uint8Array>(
		{
			pull(controller) {
				state.pulls += 1;
				if (state.pulls > allowedPulls) {
					controller.error(new Error(`pulled past the cap: pull ${state.pulls}`));
					return;
				}
				controller.enqueue(bytes(chunkSize));
			},
		},
		{ highWaterMark: 0 },
	);
	return { stream, state };
};

describe("ResponseBody.readLimited", () => {
	it.effect("refuses a declared content-length over the cap without reading the body", () =>
		Effect.gen(function* () {
			const { stream, state } = countedBody(10, 0);
			const error = yield* Effect.flip(
				ResponseBody.readLimited(respond(stream, { "content-length": "101" }), { maxBytes: 100 }),
			);
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			if (!(error instanceof ResponseBody.HttpBodyTooLargeError)) return;
			assert.strictEqual(error.reason, "declared");
			assert.strictEqual(error.maxBytes, 100);
			assert.strictEqual(error.declaredBytes, 101);
			assert.strictEqual(state.pulls, 0);
			assert.include(error.message, "101");
		}),
	);

	it.effect("compares a declared length past Number.MAX_SAFE_INTEGER exactly", () =>
		Effect.gen(function* () {
			const { stream, state } = countedBody(10, 0);
			const error = yield* Effect.flip(
				ResponseBody.readLimited(respond(stream, { "content-length": "99999999999999999999999" }), { maxBytes: 100 }),
			);
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			if (!(error instanceof ResponseBody.HttpBodyTooLargeError)) return;
			assert.strictEqual(error.reason, "declared");
			assert.strictEqual(state.pulls, 0);
		}),
	);

	it.effect("fails a streamed overrun with no content-length", () =>
		Effect.gen(function* () {
			const { stream } = countedBody(40, 100);
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(stream), { maxBytes: 100 }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			if (!(error instanceof ResponseBody.HttpBodyTooLargeError)) return;
			assert.strictEqual(error.reason, "streamed");
			assert.strictEqual(error.maxBytes, 100);
			assert.isFalse("declaredBytes" in error && error.declaredBytes !== undefined);
		}),
	);

	it.effect("stops pulling the body at the chunk that crosses the cap", () =>
		Effect.gen(function* () {
			// 40 + 40 = 80 fits, the third chunk takes it to 120: three pulls and not one more. A fourth pull errors
			// the stream, which would surface as a transport error rather than the cap.
			const { stream, state } = countedBody(40, 3);
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(stream), { maxBytes: 100 }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(state.pulls, 3);
		}),
	);

	it.effect("control: the counted body does fail a read that pulls past its allowance", () =>
		Effect.gen(function* () {
			const { stream, state } = countedBody(40, 3);
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(stream), { maxBytes: 1000 }));
			assert.notInstanceOf(error, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(state.pulls, 4);
		}),
	);

	it.effect("refuses a body whose content-length understates it", () =>
		Effect.gen(function* () {
			const { stream } = countedBody(40, 100);
			const error = yield* Effect.flip(
				ResponseBody.readLimited(respond(stream, { "content-length": "10" }), { maxBytes: 100 }),
			);
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			if (!(error instanceof ResponseBody.HttpBodyTooLargeError)) return;
			assert.strictEqual(error.reason, "streamed");
		}),
	);

	it.effect("reads a body exactly at the cap in full", () =>
		Effect.gen(function* () {
			const body = bytes(100, 0x7a);
			const read = yield* ResponseBody.readLimited(respond(body, { "content-length": "100" }), { maxBytes: 100 });
			assert.deepStrictEqual(read, body);
		}),
	);

	it.effect("reads a body one byte over the cap as a streamed overrun", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(bytes(101)), { maxBytes: 100 }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
		}),
	);

	it.effect("reads an empty body as no bytes, under a cap of zero", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* ResponseBody.readLimited(respond(new Uint8Array(0)), { maxBytes: 0 })).byteLength, 0);
		}),
	);

	it.effect("an absent body fails with the message's own stream error, as core's stream does", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(null), { maxBytes: 10 }));
			assert.strictEqual(error._tag, "HttpClientError");
			if (error._tag === "HttpClientError") assert.strictEqual(error.reason._tag, "EmptyBodyError");
		}),
	);

	it.effect("ignores a malformed content-length and bounds the read by the stream", () =>
		Effect.gen(function* () {
			for (const header of ["1e9", "-5", "12.5", "10, 10", "abc"]) {
				const read = yield* ResponseBody.readLimited(respond(bytes(10), { "content-length": header }), {
					maxBytes: 10,
				});
				assert.strictEqual(read.byteLength, 10, header);
				const error = yield* Effect.flip(
					ResponseBody.readLimited(respond(bytes(11), { "content-length": header }), { maxBytes: 10 }),
				);
				assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError, header);
				if (error instanceof ResponseBody.HttpBodyTooLargeError) assert.strictEqual(error.reason, "streamed", header);
			}
		}),
	);

	it.effect("takes a ByteSize or a size string as the cap", () =>
		Effect.gen(function* () {
			const body = bytes(1024);
			assert.strictEqual(
				(yield* ResponseBody.readLimited(respond(body), { maxBytes: ByteSize.kibibytes(1) })).byteLength,
				1024,
			);
			assert.strictEqual((yield* ResponseBody.readLimited(respond(body), { maxBytes: "1KiB" })).byteLength, 1024);
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(body), { maxBytes: "1 kB" }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			if (error instanceof ResponseBody.HttpBodyTooLargeError) assert.strictEqual(error.maxBytes, 1000);
		}),
	);

	it.effect("an invalid cap is a defect, not a typed failure", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(ResponseBody.readLimited(respond(bytes(1)), { maxBytes: -1 }));
			assert.isTrue(Exit.isFailure(exit) && Exit.hasDies(exit));
		}),
	);

	it.effect("keeps the stream's own error in the channel", () =>
		Effect.gen(function* () {
			const stream = new ReadableStream<Uint8Array>({
				start(controller) {
					controller.error(new Error("connection reset"));
				},
			});
			const error = yield* Effect.flip(ResponseBody.readLimited(respond(stream), { maxBytes: 100 }));
			assert.strictEqual(error._tag, "HttpClientError");
		}),
	);

	it.effect("records the cap on its span", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* SpanCapture.run(
				ResponseBody.readLimited(respond(bytes(4)), { maxBytes: "1 KiB" }),
			);
			assert.isTrue(Exit.isSuccess(exit));
			const span = spans.find((each) => each.name === "effected.http.ResponseBody.readLimited");
			assert.isDefined(span);
			assert.strictEqual(span?.attributes.get("effected.http.max_bytes"), 1024);
		}),
	);
});

describe("ResponseBody.readLimitedText", () => {
	it.effect("decodes a UTF-8 body", () =>
		Effect.gen(function* () {
			const text = '{"name":"café ☃"}';
			const body = new TextEncoder().encode(text);
			assert.strictEqual(yield* ResponseBody.readLimitedText(respond(body), { maxBytes: body.byteLength }), text);
		}),
	);

	it.effect("counts the cap in bytes, not characters", () =>
		Effect.gen(function* () {
			// Three characters, six bytes.
			const body = new TextEncoder().encode("ééé");
			const error = yield* Effect.flip(ResponseBody.readLimitedText(respond(body), { maxBytes: 3 }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
		}),
	);

	it.effect("fails a body that is not UTF-8 with the decoder's error as its cause", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				ResponseBody.readLimitedText(respond(new Uint8Array([0x7b, 0xff, 0x7d])), { maxBytes: 10 }),
			);
			assert.instanceOf(error, ResponseBody.HttpBodyDecodeError);
			if (error instanceof ResponseBody.HttpBodyDecodeError) assert.instanceOf(error.cause, TypeError);
		}),
	);

	it.effect("reads an empty body as the empty string", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* ResponseBody.readLimitedText(respond(new Uint8Array(0)), { maxBytes: 0 }), "");
		}),
	);

	it.effect("refuses a declared length over the cap as readLimited does", () =>
		Effect.gen(function* () {
			const { stream, state } = countedBody(10, 0);
			const error = yield* Effect.flip(
				ResponseBody.readLimitedText(respond(stream, { "content-length": "11" }), { maxBytes: 10 }),
			);
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(state.pulls, 0);
		}),
	);

	it.effect("has its own span", () =>
		Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(ResponseBody.readLimitedText(respond(bytes(1)), { maxBytes: 4 }));
			assert.isTrue(
				Option.isSome(
					Option.fromUndefinedOr(spans.find((s) => s.name === "effected.http.ResponseBody.readLimitedText")),
				),
			);
		}),
	);
});

describe("a read's span holds neither the live request nor the body", () => {
	const TOKEN = "ghs_s3cretBearerToken4f1d9c";
	const IN_PATH = "s3cretPathSegment7e2a";
	const BODY = "s3cretBodyText0b5e";
	const SECRETS = [TOKEN, IN_PATH, BODY];

	const withToken = HttpClientRequest.get(`https://example.test/hook/${IN_PATH}`).pipe(
		HttpClientRequest.bearerToken(TOKEN),
	);

	/** Every string and byte reachable from `value`: core redacts a request's headers when it renders, not in a walk. */
	const reachable = (value: unknown, seen = new Set<unknown>()): ReadonlyArray<string> => {
		if (typeof value === "string") return [value];
		if (typeof value !== "object" || value === null || seen.has(value)) return [];
		seen.add(value);
		if (value instanceof Uint8Array) return [new TextDecoder().decode(value)];
		return Reflect.ownKeys(value).flatMap((key) => {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			return descriptor !== undefined && "value" in descriptor ? reachable(descriptor.value, seen) : [];
		});
	};

	/** Everything a tracer may record of a value, by walking it or rendering it. */
	const renderings = (value: unknown): string =>
		[...reachable(value), inspect(value, { depth: null, showHidden: true }), JSON.stringify(value)].join("\n");

	const reads = {
		readLimited: (message: HttpClientResponse.HttpClientResponse) =>
			Effect.map(ResponseBody.readLimited(message, { maxBytes: 64 }), (body) => new TextDecoder().decode(body)),
		readLimitedText: (message: HttpClientResponse.HttpClientResponse) =>
			ResponseBody.readLimitedText(message, { maxBytes: 64 }),
	};

	const spanExit = (name: string, spans: ReadonlyArray<CapturedSpan>) => {
		const span = spans.find((each) => each.name === `effected.http.ResponseBody.${name}`);
		if (span === undefined || Option.isNone(span.exit)) return assert.fail("the span did not end");
		return span.exit.value;
	};

	for (const name of ["readLimited", "readLimitedText"] as const) {
		it.effect(`${name}: a stream that breaks ends the span without the request, and the caller gets core's error`, () =>
			Effect.gen(function* () {
				const broken = new ReadableStream<Uint8Array>({
					start: (controller) => controller.error(new Error(`reset while reading ${BODY}`)),
				});
				const { exit: ran, spans } = yield* SpanCapture.run(
					reads[name](HttpClientResponse.fromWeb(withToken, new Response(broken))),
				);
				const error = yield* Effect.flip(ran);
				if (!HttpClientError.isHttpClientError(error)) return assert.fail("expected core's HttpClientError");
				// The control: the caller's error is core's own, live request and all.
				assert.strictEqual(error.request.headers.authorization, `Bearer ${TOKEN}`);
				for (const secret of SECRETS) assert.include(renderings(error), secret);
				assert.strictEqual(error.reason._tag, "DecodeError");

				const exit = spanExit(name, spans);
				if (Exit.isSuccess(exit)) return assert.fail("the span ended as a success");
				assert.isTrue(Exit.hasFails(exit));
				const text = `${renderings(exit)}\n${Cause.pretty(exit.cause)}`;
				assert.include(text, "HttpClientError", "the span still says what kind of failure it was");
				assert.include(text, "DecodeError");
				for (const secret of SECRETS) assert.notInclude(text, secret);
			}),
		);

		it.effect(`${name}: a read that succeeds ends the span without the body`, () =>
			Effect.gen(function* () {
				const { exit: ran, spans } = yield* SpanCapture.run(
					reads[name](HttpClientResponse.fromWeb(withToken, new Response(BODY))),
				);
				assert.strictEqual(yield* ran, BODY);
				const exit = spanExit(name, spans);
				assert.isTrue(Exit.isSuccess(exit));
				assert.notInclude(renderings(exit), BODY);
			}),
		);
	}

	it.effect("this package's own failures reach the span as they are", () =>
		Effect.gen(function* () {
			const { exit: ran, spans } = yield* SpanCapture.run(
				ResponseBody.readLimited(HttpClientResponse.fromWeb(withToken, new Response(BODY)), { maxBytes: 1 }),
			);
			const error = yield* Effect.flip(ran);
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(yield* Effect.flip(spanExit("readLimited", spans)), error);
		}),
	);

	it.effect("a message whose stream fails with a value of its own gives the caller that value", () =>
		Effect.gen(function* () {
			const message = {
				headers: {},
				stream: Stream.fail(TOKEN),
			} as unknown as HttpIncomingMessage.HttpIncomingMessage<string>;
			const { exit: ran, spans } = yield* SpanCapture.run(ResponseBody.readLimited(message, { maxBytes: 1 }));
			assert.strictEqual(yield* Effect.flip(ran), TOKEN);
			assert.notInclude(renderings(spanExit("readLimited", spans)), TOKEN);
		}),
	);

	it.effect("a failure that cannot be read reaches the caller as itself, and the span as a stand-in", () =>
		Effect.gen(function* () {
			const hostile = (): never => {
				throw new Error(TOKEN);
			};
			const withGetter = (key: string) => Object.defineProperty(new Error("boom"), key, { get: hostile });
			const failures: ReadonlyArray<object> = [
				...["reason", "_tag", "name"].map(withGetter),
				Object.assign(new Error("boom"), { reason: withGetter("_tag") }),
				// Not a throwing `has` too: core's own stream asks that of every failure, and dies on it.
				new Proxy({}, { getPrototypeOf: hostile }),
			];
			for (const failure of failures) {
				const message = {
					headers: {},
					stream: Stream.fail(failure),
				} as unknown as HttpIncomingMessage.HttpIncomingMessage<object>;
				for (const [name, readBody] of [
					["readLimited", ResponseBody.readLimited],
					["readLimitedText", ResponseBody.readLimitedText],
				] as const) {
					const read: Effect.Effect<unknown, unknown> = readBody(message, { maxBytes: 1 });
					const { exit: ran, spans } = yield* SpanCapture.run(read);
					if (Exit.isSuccess(ran)) return assert.fail("expected a failure");
					assert.isFalse(Exit.hasDies(ran), "a typed failure, not a defect");
					// By identity, not `assert.strictEqual`, which reads the value to print it.
					assert.isTrue(Option.getOrUndefined(Cause.findErrorOption(ran.cause)) === failure);
					const exit = spanExit(name, spans);
					assert.isTrue(Exit.hasFails(exit));
					const text = renderings(exit);
					assert.include(text, "the message body could not be read");
					assert.notInclude(text, TOKEN);
				}
			}
		}),
	);

	it.effect("a defect of the stream is withheld from the span and dies for the caller unchanged", () =>
		Effect.gen(function* () {
			const defect = new Error(`stream broke on Bearer ${TOKEN}`);
			const message = {
				headers: {},
				stream: Stream.die(defect),
			} as unknown as HttpIncomingMessage.HttpIncomingMessage<never>;
			const { exit: ran, spans } = yield* SpanCapture.run(ResponseBody.readLimited(message, { maxBytes: 1 }));
			if (Exit.isSuccess(ran)) return assert.fail("expected a defect");
			assert.strictEqual(Cause.squash(ran.cause), defect);
			const exit = spanExit("readLimited", spans);
			assert.isTrue(Exit.hasDies(exit));
			assert.notInclude(renderings(exit), TOKEN);
		}),
	);
});
