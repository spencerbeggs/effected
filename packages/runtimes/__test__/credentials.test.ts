import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Layer, Redacted } from "effect";
import { FetchHttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import { GitHubAuth, GitHubReleaseFeed } from "../src/index.js";

const TOKEN = "ghp_SECRET_runtime_feed_token_0b5e";
const AUTH = GitHubAuth.layerToken(Redacted.make(TOKEN));

/** A fake `fetch` driving the real client, recording each request's `authorization`. */
const withFetch = (fake: typeof globalThis.fetch) =>
	GitHubReleaseFeed.layer.pipe(
		Layer.provide(
			Layer.mergeAll(AUTH, FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake)))),
		),
	);

const listing = Effect.gen(function* () {
	const client = yield* GitHubReleaseFeed.GitHubReleaseFeed;
	return yield* client.listReleases("oven-sh", "bun", { perPage: 2 });
});

/** Every string reachable from `value` through own data properties, `Headers` included. */
const reachableStrings = (value: unknown, seen = new Set<unknown>()): ReadonlyArray<string> => {
	if (typeof value === "string") return [value];
	if ((typeof value !== "object" && typeof value !== "function") || value === null || seen.has(value)) return [];
	seen.add(value);
	return Reflect.ownKeys(value).flatMap((key) => {
		const descriptor = Object.getOwnPropertyDescriptor(value, key);
		return descriptor !== undefined && "value" in descriptor ? reachableStrings(descriptor.value, seen) : [];
	});
};

const everyString = (value: unknown): ReadonlyArray<string> => [
	...reachableStrings(value),
	String(value),
	JSON.stringify(value) ?? "",
	inspect(value, { depth: 12, showHidden: true }),
];

describe("GitHubReleaseFeed keeps no token on a failure", () => {
	it.effect("a transport failure: NetworkError's cause keeps the request, minus the token", () =>
		Effect.gen(function* () {
			const sent: Array<string | null> = [];
			const fake: typeof globalThis.fetch = async (_input, init) => {
				sent.push(new Headers(init?.headers).get("authorization"));
				throw new TypeError("fetch failed");
			};
			const error = yield* Effect.flip(listing.pipe(Effect.provide(withFetch(fake))));
			assert.strictEqual(sent[0], `Bearer ${TOKEN}`, "the token was really sent");
			assert.instanceOf(error, GitHubReleaseFeed.NetworkError);
			const cause = (error as GitHubReleaseFeed.NetworkError).cause;
			if (!HttpClientError.isHttpClientError(cause)) return assert.fail("expected the HttpClientError cause");
			assert.strictEqual(cause.request.method, "GET");
			assert.include(cause.request.url, "api.github.com");
			assert.strictEqual(cause.request.headers.authorization, "REDACTED");
			const strings = everyString(error);
			assert.isAbove(strings.length, 3);
			for (const s of strings) assert.notInclude(s, TOKEN);
		}),
	);

	it.effect("a malformed body: ResponseParseError's cause keeps the request, minus the token", () =>
		Effect.gen(function* () {
			const fake: typeof globalThis.fetch = async () => new Response("{ not json", { status: 200 });
			const error = yield* Effect.flip(listing.pipe(Effect.provide(withFetch(fake))));
			assert.instanceOf(error, GitHubReleaseFeed.ResponseParseError);
			const cause = (error as GitHubReleaseFeed.ResponseParseError).cause;
			if (!HttpClientError.isHttpClientError(cause)) return assert.fail("expected the HttpClientError cause");
			assert.strictEqual(cause.request.headers.authorization, "REDACTED");
			for (const s of everyString(error)) assert.notInclude(s, TOKEN);
		}),
	);

	it.effect("a body that is not JSON is quoted nowhere in the ResponseParseError", () =>
		Effect.gen(function* () {
			const fake: typeof globalThis.fetch = async () => new Response("s3cretBody-4f1d", { status: 200 });
			const error = yield* Effect.flip(listing.pipe(Effect.provide(withFetch(fake))));
			assert.instanceOf(error, GitHubReleaseFeed.ResponseParseError);
			const strings = [...everyString(error), Cause.pretty(Cause.fail(error))];
			for (const s of strings) assert.notInclude(s, "s3cretBo");
			assert.isTrue(strings.some((s) => s.includes("SyntaxError: invalid JSON")));
		}),
	);

	it("a message names the URL without its userinfo, query or fragment, and the status when there is one", () => {
		const url = `https://ci:${TOKEN}@host.test/dist/index.json?token=${TOKEN}&page=${TOKEN}#${TOKEN}`;
		const shown = "https://REDACTED:REDACTED@host.test/dist/index.json";
		const status = new GitHubReleaseFeed.NetworkError({ url, status: 503, cause: "HTTP 503" });
		const down = new GitHubReleaseFeed.NetworkError({ url, cause: new Error("down") });
		const parse = new GitHubReleaseFeed.ResponseParseError({ source: url, cause: new Error(`got ${TOKEN}`) });
		assert.strictEqual(status.message, `the request to ${shown} answered HTTP 503`);
		assert.strictEqual(down.message, `the request to ${shown} could not be completed`);
		assert.strictEqual(parse.message, `the response from ${shown} is not in the expected shape`);
		assert.strictEqual(status.url, url, "the field keeps the URL as it was given");
		assert.strictEqual(parse.source, url, "the field keeps the URL as it was given");
	});

	it.effect("a failed status and a refused body name their feed when printed, and quote no body", () =>
		Effect.gen(function* () {
			const feed = "https://api.github.com/repos/oven-sh/bun/releases";
			const answers = (body: string, status: number): Effect.Effect<string> =>
				Effect.flip(listing.pipe(Effect.provide(withFetch(async () => new Response(body, { status }))))).pipe(
					Effect.map((error) => Cause.pretty(Cause.fail(error))),
					Effect.orDie,
				);
			const failed = yield* answers("s3cretBody-4f1d", 500);
			assert.include(failed, `NetworkError: the request to ${feed} answered HTTP 500\n`);
			const misshapen = yield* answers('{"s3cretBody-4f1d":"s3cretBody-4f1d"}', 200);
			assert.include(misshapen, `ResponseParseError: the response from ${feed} is not in the expected shape\n`);
			for (const printed of [failed, misshapen]) assert.notInclude(printed, "s3cretBody");
		}),
	);

	it("positive control: the walk finds a token on core's own error", () => {
		const raw = new HttpClientError.HttpClientError({
			reason: new HttpClientError.TransportError({
				request: HttpClientRequest.get("https://api.github.com/x").pipe(HttpClientRequest.bearerToken(TOKEN)),
			}),
		});
		assert.isTrue(
			reachableStrings(raw).some((s) => s.includes(TOKEN)),
			"core keeps the live request",
		);
	});
});
