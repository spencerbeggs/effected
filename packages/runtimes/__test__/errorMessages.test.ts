import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import { GitHubAuth, GitHubReleaseFeed, NodeSchedule, ResolvedVersions } from "../src/index.js";
import * as RuntimeChecksum from "../src/RuntimeChecksum.js";

/*
 * Every error prints an explanation. An empty message leaves a log line, such as the snapshot fallback's warning,
 * holding a bare error name. A message says only what the error's own fields hold, and never a credential or a
 * response's text. `NetworkError` and `ResponseParseError` are in `credentials.test.ts`.
 */

const TOKEN = "ghp_SECRET_message_token_7c21";

describe("error messages", () => {
	it("AuthenticationError says whether a token was rejected or none was sent", () => {
		assert.strictEqual(
			new GitHubReleaseFeed.AuthenticationError({ method: "token" }).message,
			"GitHub rejected the token the request was sent with",
		);
		assert.strictEqual(
			new GitHubReleaseFeed.AuthenticationError({ method: "anonymous" }).message,
			"GitHub rejected the request, which was sent without a token",
		);
	});

	it("RateLimitError names the quota and the wait, each only when GitHub said", () => {
		const refused = "GitHub's rate limit refused the request";
		assert.strictEqual(
			new GitHubReleaseFeed.RateLimitError({ limit: 60, remaining: 0, retryAfter: 30 }).message,
			`${refused}: 0 of 60 requests left in the window, retry after 30s`,
		);
		assert.strictEqual(
			new GitHubReleaseFeed.RateLimitError({ limit: 60, remaining: 0 }).message,
			`${refused}: 0 of 60 requests left in the window`,
		);
		// A response with no quota header leaves the limit at zero, which is not a quota.
		assert.strictEqual(
			new GitHubReleaseFeed.RateLimitError({ limit: 0, remaining: 0, retryAfter: 0 }).message,
			`${refused}: retry after 0s`,
		);
		assert.strictEqual(new GitHubReleaseFeed.RateLimitError({ limit: 0, remaining: 0 }).message, refused);
	});

	it("NoMatchingVersionError names the runtime, the range and the phases searched", () => {
		assert.strictEqual(
			new ResolvedVersions.NoMatchingVersionError({ runtime: "bun", constraint: "^99" }).message,
			'no bun release matches "^99"',
		);
		assert.strictEqual(
			new ResolvedVersions.NoMatchingVersionError({
				runtime: "node",
				constraint: "^99",
				phases: ["current", "active-lts"],
			}).message,
			'no node release matches "^99" in the phases current, active-lts',
		);
	});

	it("UnresolvableDefaultError names the runtime and the default asked for", () => {
		assert.strictEqual(
			new ResolvedVersions.UnresolvableDefaultError({ runtime: "deno", defaultVersion: "^99" }).message,
			'no deno release matches the default version "^99"',
		);
	});

	it("FreshnessError names the runtime, and leaves its cause's text to the cause", () => {
		const url = `https://ci:${TOKEN}@host.test/index.json?token=${TOKEN}`;
		const error = new ResolvedVersions.FreshnessError({
			runtime: "node",
			cause: new GitHubReleaseFeed.NetworkError({ url, status: 401, cause: "HTTP" }),
		});
		assert.strictEqual(error.message, "fresh node release data was required, and the live feed could not provide it");
		const printed = Cause.pretty(Cause.fail(error));
		assert.include(printed, "https://REDACTED:REDACTED@host.test/index.json answered HTTP 401");
		assert.notInclude(printed, TOKEN);
	});

	it.effect("InvalidScheduleDateError names the entry and the field, and quotes none of the feed's value", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				NodeSchedule.fromData({ v20: { start: `not a date ${TOKEN}`, end: "2026-04-30" } }),
			);
			assert.instanceOf(error, NodeSchedule.InvalidScheduleDateError);
			assert.strictEqual(error.message, 'the "start" date of "v20" in the Node.js release schedule cannot be parsed');
			assert.include(error.value, TOKEN, "the field keeps the value");
		}),
	);

	it.effect("a 401 prints its explanation, with no token, header or body text", () =>
		Effect.gen(function* () {
			const sent: Array<string | null> = [];
			const fake: typeof globalThis.fetch = async (_input, init) => {
				sent.push(new Headers(init?.headers).get("authorization"));
				return new Response(`{"message":"s3cretBody ${TOKEN}"}`, {
					status: 401,
					headers: { "x-request": "s3cretHeader" },
				});
			};
			const layer = GitHubReleaseFeed.layer.pipe(
				Layer.provide([
					GitHubAuth.layerToken(Redacted.make(TOKEN)),
					FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake))),
				]),
			);
			const error = yield* Effect.flatMap(GitHubReleaseFeed.GitHubReleaseFeed, (feed) =>
				feed.listReleases("oven-sh", "bun"),
			).pipe(Effect.provide(layer), Effect.flip);
			assert.deepStrictEqual(sent, [`Bearer ${TOKEN}`], "the token was really sent");
			const printed = Cause.pretty(Cause.fail(error));
			assert.include(printed, "AuthenticationError: GitHub rejected the token the request was sent with");
			for (const secret of [TOKEN, "s3cretBody", "s3cretHeader"]) assert.notInclude(printed, secret);
		}),
	);
});

describe("checksum errors", () => {
	it("show the checksum URL without its userinfo, query or fragment", () => {
		const url = "https://user:ghp_checksumSECRET1@mirror.example/dist/v1/SHASUMS256.txt?token=ghp_checksumSECRET2#frag";
		const fetchError = new RuntimeChecksum.ChecksumFetchError({ url, reason: "status", status: 503 });
		const fileError = new RuntimeChecksum.ChecksumFileError({ url, reason: "missing", name: "node.tar.gz" });
		for (const error of [fetchError, fileError]) {
			assert.include(error.message, "mirror.example/dist/v1/SHASUMS256.txt");
			assert.notInclude(error.message, "ghp_checksumSECRET1");
			assert.notInclude(error.message, "ghp_checksumSECRET2");
			assert.notInclude(error.message, "frag");
			assert.strictEqual(error.url, url);
		}
	});
});
