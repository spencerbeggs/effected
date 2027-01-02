import { assert, describe, it } from "@effect/vitest";
import { Cause, Deferred, Effect, Fiber } from "effect";
import type { HttpClientRequest } from "effect/http";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { WireRequest } from "../src/internal/http.js";
import { GitHubTransportError, sendOver } from "../src/internal/http.js";

/**
 * The send function the REST and GraphQL transport uses, over the application's `HttpClient`.
 *
 * @remarks
 * Every test drives it with a client built over `HttpClient.make`, so what reaches "the wire" is exactly the
 * `HttpClientRequest` the handler records, and what comes back is exactly the response the transport reads.
 */

const SECRET = "client-secret-0123456789abcdef";
const TOKEN = "ghs_0123456789abcdefABCDEF0123456789";

/** What the fake client saw of one request. */
interface Seen {
	readonly method: string;
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Uint8Array | undefined;
}

const bodyBytes = (request: HttpClientRequest.HttpClientRequest): Uint8Array | undefined =>
	request.body._tag === "Uint8Array" ? request.body.body : undefined;

/** A client answering each request with `answer(request, index)`, recording what it saw. */
const fakeClient = (answer: (request: HttpClientRequest.HttpClientRequest, index: number) => Response) => {
	const seen: Array<Seen> = [];
	const client = HttpClient.make((request, url) =>
		Effect.sync(() => {
			seen.push({ method: request.method, url: url.href, headers: request.headers, body: bodyBytes(request) });
			return HttpClientResponse.fromWeb(request, answer(request, seen.length - 1));
		}),
	);
	return { client, seen };
};

/** A GET of `url` with no headers and no body, overridable. */
const wire = (url: string, overrides: Partial<WireRequest> = {}): WireRequest => ({
	method: "GET",
	url,
	headers: {},
	body: undefined,
	...overrides,
});

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("sendOver: statuses", () => {
	for (const [status, body] of [
		[200, '{"ok":true}'],
		[404, '{"message":"Not Found"}'],
		[500, "boom"],
	] as const) {
		it.effect(`answers a ${status} with its body`, () =>
			Effect.gen(function* () {
				const { client } = fakeClient(() => new Response(body, { status }));
				const response = yield* sendOver(client)(wire("https://api.github.com/x"));
				assert.strictEqual(response.status, status);
				assert.strictEqual(text(response.bytes), body);
			}),
		);
	}

	for (const status of [204, 304]) {
		it.effect(`answers a ${status} with an empty body`, () =>
			Effect.gen(function* () {
				const { client } = fakeClient(() => new Response(null, { status }));
				const response = yield* sendOver(client)(wire("https://api.github.com/x"));
				assert.strictEqual(response.status, status);
				assert.strictEqual(response.bytes.length, 0);
			}),
		);
	}

	it.effect("carries the response URL a comparison walk continues from", () =>
		Effect.gen(function* () {
			const { client } = fakeClient(() => new Response("[]", { status: 200 }));
			const response = yield* sendOver(client)(wire("https://api.github.com/repos/o/r/compare/a...b?page=2"));
			assert.strictEqual(response.url, "https://api.github.com/repos/o/r/compare/a...b?page=2");
		}),
	);
});

describe("sendOver: headers and bodies", () => {
	it.effect("sends the headers as given, adds no content type and no trace context", () =>
		Effect.gen(function* () {
			const { client, seen } = fakeClient(() => new Response("{}", { status: 200 }));
			yield* sendOver(client)(
				wire("https://api.github.com/x", {
					headers: {
						authorization: `token ${TOKEN}`,
						"x-github-api-version": "2026-03-10",
						accept: "application/json",
					},
				}),
			);
			assert.deepStrictEqual(seen[0]?.headers, {
				authorization: `token ${TOKEN}`,
				"x-github-api-version": "2026-03-10",
				accept: "application/json",
			});
			assert.strictEqual(seen[0]?.method, "GET");
		}),
	);

	it.effect("sends a text body as its bytes under the given content type", () =>
		Effect.gen(function* () {
			const { client, seen } = fakeClient(() => new Response("{}", { status: 201 }));
			yield* sendOver(client)(
				wire("https://api.github.com/x", {
					method: "POST",
					headers: { "content-type": "application/json; charset=utf-8" },
					body: '{"name":"é"}',
				}),
			);
			assert.strictEqual(seen[0]?.method, "POST");
			assert.strictEqual(seen[0]?.headers["content-type"], "application/json; charset=utf-8");
			assert.strictEqual(text(seen[0]?.body ?? new Uint8Array()), '{"name":"é"}');
		}),
	);

	it.effect("adds no content type to a body sent without one", () =>
		Effect.gen(function* () {
			const { client, seen } = fakeClient(() => new Response("{}", { status: 201 }));
			yield* sendOver(client)(wire("https://api.github.com/x", { method: "POST", body: new Uint8Array([1]) }));
			assert.isUndefined(seen[0]?.headers["content-type"]);
		}),
	);

	it.effect("sends a byte body unchanged", () =>
		Effect.gen(function* () {
			const { client, seen } = fakeClient(() => new Response("{}", { status: 201 }));
			yield* sendOver(client)(
				wire("https://uploads.github.com/x", {
					method: "POST",
					headers: { "content-type": "application/octet-stream" },
					body: new Uint8Array([0, 255, 1, 254]),
				}),
			);
			assert.deepStrictEqual([...(seen[0]?.body ?? [])], [0, 255, 1, 254]);
		}),
	);

	it.effect("answers the response headers and JSON, text and binary bodies byte for byte", () =>
		Effect.gen(function* () {
			const binary = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0xff, 0x00]);
			const replies = [
				new Response('{"a":1}', {
					status: 200,
					headers: { "content-type": "application/json", "x-ratelimit-remaining": "9" },
				}),
				new Response("plain", { status: 200, headers: { "content-type": "text/plain" } }),
				new Response(binary, { status: 200, headers: { "content-type": "application/octet-stream" } }),
			];
			const { client } = fakeClient((_, index) => replies[index] ?? new Response(null, { status: 500 }));
			const send = sendOver(client);
			const json = yield* send(wire("https://api.github.com/a"));
			assert.strictEqual(json.headers["x-ratelimit-remaining"], "9");
			assert.strictEqual(json.headers["content-type"], "application/json");
			assert.strictEqual(text(json.bytes), '{"a":1}');
			assert.strictEqual(text((yield* send(wire("https://api.github.com/b"))).bytes), "plain");
			assert.deepStrictEqual([...(yield* send(wire("https://api.github.com/c"))).bytes], [...binary]);
		}),
	);
});

describe("sendOver: redirects", () => {
	const redirecting = (location: string) =>
		fakeClient((_, index) =>
			index === 0 ? new Response(null, { status: 302, headers: { location } }) : new Response("done", { status: 200 }),
		);

	it.effect("follows a redirect, answering the final response and URL", () =>
		Effect.gen(function* () {
			const { client, seen } = redirecting("https://api.github.com/moved");
			const response = yield* sendOver(client)(
				wire("https://api.github.com/x", { headers: { authorization: `token ${TOKEN}` } }),
			);
			assert.strictEqual(response.status, 200);
			assert.strictEqual(text(response.bytes), "done");
			assert.strictEqual(response.url, "https://api.github.com/moved");
			assert.strictEqual(seen[1]?.headers.authorization, `token ${TOKEN}`, "a same-origin hop keeps the credential");
		}),
	);

	it.effect("drops the credential on a redirect to another origin", () =>
		Effect.gen(function* () {
			const { client, seen } = redirecting("https://codeload.github.com/o/r/tar.gz/main");
			yield* sendOver(client)(wire("https://api.github.com/x", { headers: { authorization: `token ${TOKEN}` } }));
			assert.strictEqual(seen.length, 2);
			assert.isUndefined(seen[1]?.headers.authorization);
		}),
	);
});

describe("sendOver: an application client that filters statuses", () => {
	it.effect("answers a filtered 404 as the response it carried", () =>
		Effect.gen(function* () {
			const { client } = fakeClient(() => new Response('{"message":"Not Found"}', { status: 404 }));
			const response = yield* sendOver(HttpClient.filterStatusOk(client))(wire("https://api.github.com/x"));
			assert.strictEqual(response.status, 404);
			assert.strictEqual(text(response.bytes), '{"message":"Not Found"}');
		}),
	);
});

/** A client whose request never answers; it opens `arrived` and counts the aborts its signal delivers. */
const silentClient = () =>
	Effect.map(Deferred.make<void>(), (arrived) => {
		let aborts = 0;
		const client = HttpClient.make((_request, _url, signal) => {
			signal.addEventListener("abort", () => {
				aborts += 1;
			});
			return Deferred.succeed(arrived, undefined).pipe(Effect.andThen(Effect.never));
		});
		return { client, arrived, aborts: () => aborts };
	});

describe("sendOver: cancellation", () => {
	it.effect("interrupting the caller aborts the request in flight", () =>
		Effect.gen(function* () {
			const silent = yield* silentClient();
			const fiber = yield* Effect.forkChild(sendOver(silent.client)(wire("https://api.github.com/x")));
			yield* Deferred.await(silent.arrived);
			yield* Fiber.interrupt(fiber);
			assert.strictEqual(silent.aborts(), 1);
		}),
	);

	it.effect("interrupting the caller while the body is read aborts the request too", () =>
		Effect.gen(function* () {
			const reading = yield* Deferred.make<void>();
			let aborts = 0;
			const client = HttpClient.make((request, _url, signal) =>
				Effect.sync(() => {
					signal.addEventListener("abort", () => {
						aborts += 1;
					});
					const body = new ReadableStream<Uint8Array>({
						pull: () => {
							Deferred.doneUnsafe(reading, Effect.void);
							return new Promise<void>(() => {});
						},
					});
					return HttpClientResponse.fromWeb(request, new Response(body, { status: 200 }));
				}),
			);
			const fiber = yield* Effect.forkChild(sendOver(client)(wire("https://api.github.com/x")));
			yield* Deferred.await(reading);
			yield* Fiber.interrupt(fiber);
			const exit = yield* Fiber.await(fiber);
			assert.isTrue(exit._tag === "Failure" && Cause.hasInterruptsOnly(exit.cause), "it ends interrupted, not failed");
			assert.strictEqual(aborts, 1);
		}),
	);
});

describe("sendOver: a transport failure carries no credential", () => {
	const failing = HttpClient.make((request) =>
		Effect.fail(
			new HttpClientError.HttpClientError({
				reason: new HttpClientError.TransportError({
					request,
					description: `connect failed for ${request.url} with ${SECRET}`,
					cause: Object.assign(new Error(`socket closed; body was ${SECRET}`), { token: TOKEN }),
				}),
			}),
		),
	);

	it.effect("fails with a fresh GitHubTransportError: fixed message, reason tag, no cause, no request", () =>
		Effect.gen(function* () {
			const failure = yield* Effect.flip(
				sendOver(failing)(
					wire(`https://api.github.com/x?client_secret=${SECRET}`, {
						method: "POST",
						headers: { authorization: `token ${TOKEN}`, "content-type": "application/json" },
						body: JSON.stringify({ client_secret: SECRET, token: TOKEN }),
					}),
				),
			);
			assert.instanceOf(failure, GitHubTransportError);
			assert.strictEqual(failure.reason, "TransportError");
			assert.strictEqual(failure.message, "GitHub request failed (TransportError)");
			assert.isUndefined(failure.cause);
			assert.deepStrictEqual(Object.keys(failure).sort(), ["name", "reason"]);
			const renderings = [
				String(failure),
				JSON.stringify(failure),
				failure.stack ?? "",
				Cause.pretty(Cause.fail(failure)),
				Cause.pretty(Cause.die(failure)),
			];
			for (const rendering of renderings) {
				for (const credential of [SECRET, TOKEN, "authorization", "client_secret"]) {
					assert.notInclude(rendering, credential);
				}
			}
		}),
	);

	it.effect("names a client that died Defect, and nothing of the defect", () =>
		Effect.gen(function* () {
			const dying = HttpClient.make(() => Effect.die(new Error(`died holding ${SECRET}`)));
			const failure = yield* Effect.flip(sendOver(dying)(wire("https://api.github.com/x")));
			assert.strictEqual(failure.reason, "Defect");
			assert.notInclude(String(failure), SECRET);
		}),
	);
});
