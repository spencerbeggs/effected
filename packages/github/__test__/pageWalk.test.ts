import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Redacted, Stream } from "effect";
import * as GitHubClient from "../src/GitHubClient.js";
import * as PageOptions from "../src/PageOptions.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import type { Reply, ScriptedFetch } from "./fixtures.js";
import { fetchClient, linkNext, scriptedFetch } from "./fixtures.js";

/**
 * The live client's `Link`-header walk (`internal/transport.ts`), driven over
 * scripted HTTP: the response shapes it normalises, the continuations it
 * follows, and where it stops. It feeds the same `paginate` engine the fixture
 * double does; the host confinement of a followed `Link` is pinned in
 * `TokenConfinement.test.ts`.
 */

const COORDS = { owner: "acme", repo: "widget" };

const withClient = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (client: GitHubClient.GitHubClient["Service"], script: ScriptedFetch) => Effect.Effect<A, E>,
	baseUrl?: string,
): Effect.Effect<A, E> =>
	Effect.gen(function* () {
		const script = scriptedFetch(replies);
		const layer = GitHubClient.layerFromToken({
			token: Redacted.make("ghs_walk"),
			retry: RetryPolicy.none,
			...(baseUrl !== undefined ? { baseUrl } : {}),
		}).pipe(Layer.provide(fetchClient(script.fetch)));
		return yield* Effect.provide(
			Effect.flatMap(GitHubClient.GitHubClient, (client) => use(client, script)),
			layer,
		);
	});

describe("the Link-header walk", () => {
	it.effect("follows rel=next among several relations, with the first page's headers", () =>
		withClient(
			[
				{
					status: 200,
					body: [{ number: 1 }],
					headers: {
						link: '<https://api.github.com/repositories/1/pulls?page=2>; rel="next last", <https://api.github.com/repositories/1/pulls?page=1>; rel="first"',
					},
				},
				{ status: 200, body: [{ number: 2 }] },
			],
			(client, script) =>
				Effect.gen(function* () {
					const pulls = yield* client.paginate("GET /repos/{owner}/{repo}/pulls", COORDS);
					assert.deepStrictEqual(
						pulls.map((pull) => pull.number),
						[1, 2],
					);
					assert.strictEqual(script.calls[1]?.url, "https://api.github.com/repositories/1/pulls?page=2");
					assert.deepStrictEqual(
						script.calls[1]?.headers,
						script.calls[0]?.headers,
						"every page sends the same headers",
					);
				}),
		),
	);

	it.effect("fails the walk when a page names one already read, whether the last page or an earlier one", () =>
		Effect.gen(function* () {
			const at = (page: number) => `https://api.github.com/repositories/1/pulls?page=${page}`;
			const pulls = (number: number, next: number): Reply => ({
				status: 200,
				body: [{ number }],
				headers: linkNext(at(next)),
			});
			// A walk that loops ends on the 500, past the replies it was meant to ask for.
			for (const replies of [
				[pulls(1, 2), pulls(2, 2), { status: 500 }],
				[pulls(1, 2), pulls(2, 3), pulls(3, 2), { status: 500 }],
			]) {
				yield* withClient(replies, (client, script) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(client.paginate("GET /repos/{owner}/{repo}/pulls", COORDS));
						assert.deepStrictEqual([error.kind, error.status], ["decode", undefined]);
						assert.strictEqual(script.count(), replies.length - 1);
					}),
				);
				// A bound that is reached first asks for nothing more, so nothing is wrong yet.
				const bounded = yield* withClient(replies, (client) =>
					client.paginate("GET /repos/{owner}/{repo}/pulls", COORDS, PageOptions.PageOptions.make({ maxPages: 2 })),
				);
				assert.strictEqual(bounded.length, 2);
			}
		}),
	);

	it.effect("a 409 is an empty repository on the first page, and a failure on a later one", () =>
		Effect.gen(function* () {
			const empty: Reply = { status: 409, body: { message: "Git Repository is empty." } };
			const commits = (replies: ReadonlyArray<Reply>) =>
				withClient(replies, (client) => client.paginate("GET /repos/{owner}/{repo}/commits", COORDS));
			assert.deepStrictEqual(yield* commits([empty]), []);
			const first: Reply = {
				status: 200,
				body: [{ sha: "a" }],
				headers: linkNext("https://api.github.com/repositories/1/commits?page=2"),
			};
			const error = yield* Effect.flip(commits([first, empty]));
			assert.strictEqual(error.status, 409);
		}),
	);

	it.effect("a relative next link stays under the configured base", () =>
		withClient(
			[
				{ status: 200, body: [{ number: 1 }], headers: { link: '</repositories/1/pulls?page=2>; rel="next"' } },
				{ status: 200, body: [{ number: 2 }] },
			],
			(client, script) =>
				Effect.gen(function* () {
					yield* client.paginate("GET /repos/{owner}/{repo}/pulls", COORDS);
					assert.strictEqual(script.calls[1]?.url, "https://ghe.example/api/v3/repositories/1/pulls?page=2");
				}),
			"https://ghe.example/api/v3",
		),
	);

	it.effect("a search-shaped envelope yields its inner array", () =>
		withClient(
			[
				{
					status: 200,
					body: { total_count: 3, incomplete_results: false, items: [{ number: 1 }, { number: 2 }] },
					headers: linkNext("https://api.github.com/search/issues?q=x&page=2"),
				},
				{ status: 200, body: { total_count: 3, incomplete_results: false, items: [{ number: 3 }] } },
			],
			(client) =>
				Effect.gen(function* () {
					const issues = yield* client.paginate("GET /search/issues", { q: "x" });
					assert.deepStrictEqual(
						issues.map((issue) => issue.number),
						[1, 2, 3],
					);
				}),
		),
	);

	it.effect("an installation envelope yields its repositories, and an envelope with no array is an empty page", () =>
		withClient(
			[
				{ status: 200, body: { total_count: 1, repository_selection: "all", repositories: [{ id: 7 }] } },
				{ status: 200, body: { total_count: 0 } },
			],
			(client) =>
				Effect.gen(function* () {
					const first = yield* client.paginate("GET /installation/repositories", {});
					assert.deepStrictEqual(
						first.map((repository) => repository.id),
						[7],
					);
					assert.deepStrictEqual(yield* client.paginate("GET /installation/repositories", {}), []);
				}),
		),
	);

	it.effect("a comparison continues by page number on its own URL until total_commits is reached", () =>
		withClient(
			[
				{ status: 200, body: { total_commits: 6, commits: [{ sha: "a" }, { sha: "b" }] } },
				{ status: 200, body: { total_commits: 6, commits: [{ sha: "c" }, { sha: "d" }] } },
				{ status: 200, body: { total_commits: 6, commits: [{ sha: "e" }, { sha: "f" }] } },
				{ status: 500 },
			],
			(client, script) =>
				Effect.gen(function* () {
					const commits = yield* Stream.runCollect(
						client.paginateStream(
							"GET /repos/{owner}/{repo}/compare/{basehead}",
							{ ...COORDS, basehead: "a...b" },
							PageOptions.PageOptions.make({ perPage: 2 }),
						),
					);
					assert.deepStrictEqual(
						commits.map((commit) => commit.sha),
						["a", "b", "c", "d", "e", "f"],
					);
					assert.strictEqual(script.count(), 3, "it stops once page * per_page reaches total_commits exactly");
					assert.strictEqual(script.queryOf(1).get("page"), "2");
					assert.strictEqual(script.queryOf(2).get("page"), "3");
					assert.strictEqual(script.queryOf(2).get("per_page"), "2");
				}),
		),
	);

	it.effect("a comparison as GitHub sends it, with addresses and files beside the commits, yields the commits", () =>
		withClient(
			[
				{
					status: 200,
					body: {
						url: "https://api.github.com/repos/acme/widget/compare/a...b",
						status: "ahead",
						total_commits: 1,
						commits: [{ sha: "a" }],
						files: [{ filename: "x" }],
					},
				},
			],
			(client) =>
				Effect.gen(function* () {
					const commits = yield* client.paginate("GET /repos/{owner}/{repo}/compare/{basehead}", {
						...COORDS,
						basehead: "a...b",
					});
					assert.deepStrictEqual(
						commits.map((commit) => commit.sha),
						["a"],
					);
				}),
		),
	);

	it.effect("an envelope with addresses or another count beside its one array yields that array", () =>
		withClient(
			[
				{
					status: 200,
					body: { state: "success", statuses: [{ id: 1 }], sha: "a", total_count: 1, repository: {}, url: "https://x" },
				},
				{ status: 200, body: { total_seats: 1, seats: [{ plan_type: "business" }] } },
			],
			(client) =>
				Effect.gen(function* () {
					const statuses = yield* client.paginate("GET /repos/{owner}/{repo}/commits/{ref}/status", {
						...COORDS,
						ref: "a",
					});
					assert.deepStrictEqual<unknown>(statuses, [{ id: 1 }]);
					const seats = yield* client.paginate("GET /orgs/{org}/copilot/billing/seats", { org: "acme" });
					assert.deepStrictEqual<unknown>(seats, [{ plan_type: "business" }]);
				}),
		),
	);

	it.effect("a comparison page whose own URL does not parse fails with a PageUrlError as the cause", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([{ status: 200, body: { total_commits: 6, commits: [{ sha: "a" }] } }]);
			const fetch: typeof globalThis.fetch = async (input, init) => {
				const scripted = await script.fetch(input, init);
				// A copy: the scripted response already has its own, fixed, `url`.
				const response = new Response(scripted.body, scripted);
				Object.defineProperty(response, "url", { value: "no url" });
				return response;
			};
			const layer = GitHubClient.layerFromToken({ token: Redacted.make("ghs_walk"), retry: RetryPolicy.none }).pipe(
				Layer.provide(fetchClient(fetch)),
			);
			const error = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.paginate("GET /repos/{owner}/{repo}/compare/{basehead}", { ...COORDS, basehead: "a...b" }),
			).pipe(Effect.provide(layer), Effect.flip);
			assert.strictEqual(error.kind, "transport");
			assert.strictEqual((error.cause as Error).name, "PageUrlError");
		}),
	);

	it.effect("a success reply that holds no list fails the walk instead of reading as an empty one", () =>
		Effect.gen(function* () {
			for (const body of [null, 5, "text", {}, { message: "x" }, { total_count: 1, items: null }]) {
				yield* withClient([{ status: 200, body }], (client) =>
					Effect.gen(function* () {
						const error = yield* Effect.flip(client.paginate("GET /repos/{owner}/{repo}/commits", COORDS));
						assert.strictEqual(error.kind, "decode", JSON.stringify(body));
					}),
				);
			}
			yield* withClient([{ status: 204 }], (client) =>
				Effect.gen(function* () {
					assert.deepStrictEqual(yield* client.paginate("GET /repos/{owner}/{repo}/commits", COORDS), []);
				}),
			);
		}),
	);

	it.effect("a 409 (an empty repository's commit listing) ends the walk empty, not failed", () =>
		withClient([{ status: 409, body: { message: "Git Repository is empty." } }], (client, script) =>
			Effect.gen(function* () {
				assert.deepStrictEqual(yield* client.paginate("GET /repos/{owner}/{repo}/commits", COORDS), []);
				assert.strictEqual(script.count(), 1);
			}),
		),
	);

	it.effect("control: any other failure fails the walk, classified", () =>
		withClient([{ status: 404, body: { message: "Not Found" } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(client.paginate("GET /repos/{owner}/{repo}/commits", COORDS));
				assert.strictEqual(error.kind, "notFound");
				assert.strictEqual(error.reason, "Not Found");
			}),
		),
	);
});
