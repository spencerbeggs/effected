import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Metric, Redacted, Schema } from "effect";
import { GitHubClient } from "../src/GitHubClient.js";
import { GraphQLDocument } from "../src/GraphQL.js";
import { RetryPolicy } from "../src/Resilience.js";
import type { Reply } from "./fixtures.js";
import { linkNext, scriptedFetch } from "./fixtures.js";

/**
 * The outbound HTTP instruments, driven through the real octokit transport.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

/** The snapshot entries of one instrument, as attributes and state. */
const series = (id: string) =>
	Effect.map(Metric.snapshot, (all) =>
		all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
	);

const requests = (method: string, statusClass: string, count: number) => ({
	attributes: { unit: "{request}", "http.request.method": method, status_class: statusClass },
	state: { count, incremental: true },
});

const INSTANT_RETRY = RetryPolicy.make({
	maxRetries: 2,
	baseDelay: Duration.zero,
	maxDelay: Duration.zero,
	respectRetryAfter: false,
	maxServerAdvisedDelay: Duration.zero,
});

const withClient = <A, E>(
	fetch: typeof globalThis.fetch,
	use: (client: GitHubClient["Service"]) => Effect.Effect<A, E>,
	retry: RetryPolicy | "off" = "off",
) =>
	Effect.provide(
		Effect.flatMap(GitHubClient, use),
		GitHubClient.layerFromToken({ token: Redacted.make("ghs_test"), fetch, retry }),
	);

const scripted = (replies: ReadonlyArray<Reply>) => scriptedFetch(replies).fetch;

const REPO = { owner: "o", repo: "r" } as const;

describe("GitHubClient outbound HTTP metrics", () => {
	it.effect("counts a 2xx attempt by method and status class and times it once", () =>
		isolated(
			Effect.gen(function* () {
				yield* withClient(scripted([{ status: 200, body: {} }]), (client) =>
					client.request("GET /repos/{owner}/{repo}", REPO),
				);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("GET", "2xx", 1)]);
				const [duration] = yield* series("effected.github.http.duration");
				assert.deepStrictEqual(duration?.attributes, { unit: "s", "http.request.method": "GET" });
				assert.strictEqual((duration?.state as { count: number } | undefined)?.count, 1);
				assert.deepStrictEqual(yield* series("effected.github.http.retries"), []);
			}),
		),
	);

	it.effect("counts a 4xx attempt as 4xx", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flip(
					withClient(scripted([{ status: 404, body: { message: "Not Found" } }]), (client) =>
						client.request("DELETE /repos/{owner}/{repo}", REPO),
					),
				);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("DELETE", "4xx", 1)]);
			}),
		),
	);

	it.effect("counts a transport failure as error", () =>
		isolated(
			Effect.gen(function* () {
				const offline: typeof globalThis.fetch = () => Promise.reject(new TypeError("fetch failed"));
				yield* Effect.flip(withClient(offline, (client) => client.request("GET /repos/{owner}/{repo}", REPO)));
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("GET", "error", 1)]);
			}),
		),
	);

	it.effect("counts each retry and each attempt it makes", () =>
		isolated(
			Effect.gen(function* () {
				yield* withClient(
					scripted([{ status: 503 }, { status: 502 }, { status: 200, body: {} }]),
					(client) => client.request("GET /repos/{owner}/{repo}", REPO),
					INSTANT_RETRY,
				);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [
					requests("GET", "5xx", 2),
					requests("GET", "2xx", 1),
				]);
				assert.deepStrictEqual(yield* series("effected.github.http.retries"), [
					{ attributes: { unit: "{retry}", "http.request.method": "GET" }, state: { count: 2, incremental: true } },
				]);
			}),
		),
	);

	it.effect("counts one attempt per page sent, and nothing for the walk's end", () =>
		isolated(
			Effect.gen(function* () {
				yield* withClient(
					scripted([
						{
							status: 200,
							body: [{ number: 1 }],
							headers: linkNext("https://api.github.com/repositories/1/pulls?page=2"),
						},
						{ status: 200, body: [{ number: 2 }] },
					]),
					(client) => client.paginate("GET /repos/{owner}/{repo}/pulls", REPO),
				);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("GET", "2xx", 2)]);
			}),
		),
	);

	it.effect("counts a GraphQL call as a POST, its errors-in-body answer as 2xx", () =>
		isolated(
			Effect.gen(function* () {
				const Viewer = GraphQLDocument.make({
					name: "viewerLogin",
					document: "query { viewer { login } }",
					response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
				})<Record<string, never>>();
				yield* withClient(scripted([{ status: 200, body: { data: { viewer: { login: "octocat" } } } }]), (client) =>
					client.graphql(Viewer, {}),
				);
				yield* Effect.flip(
					withClient(scripted([{ status: 200, body: { errors: [{ message: "nope" }] } }]), (client) =>
						client.graphql(Viewer, {}),
					),
				);
				assert.deepStrictEqual(yield* series("effected.github.http.requests"), [requests("POST", "2xx", 2)]);
			}),
		),
	);
});
