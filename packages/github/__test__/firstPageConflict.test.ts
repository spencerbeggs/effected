import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Stream } from "effect";
import * as Attestation from "../src/Attestation.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubCommit from "../src/GitHubCommit.js";
import type * as GitHubError from "../src/GitHubError.js";
import * as PageOptions from "../src/PageOptions.js";
import * as Repo from "../src/Repo.js";
import { GitHubFixtures } from "../src/testing.js";
import type { Reply } from "./fixtures.js";
import { linkNext } from "./fixtures.js";
import { REPO, harness } from "./harness.js";

/**
 * What a 409 on a list's first page means, which the caller says through
 * `PageOptions.firstPageConflict`. Every case runs over the live client and the
 * fixture double, so the two cannot read the option differently.
 */

const ATTESTATIONS = "GET /repos/{owner}/{repo}/attestations/{subject_digest}";
const COMMITS = "GET /repos/{owner}/{repo}/commits";
const PARAMS = { owner: REPO.owner, repo: REPO.repo, subject_digest: "sha256:abc" };
const CONFLICT = { status: 409, body: { message: "Conflict" } };

const FAIL = PageOptions.PageOptions.make({ firstPageConflict: "fail" });
const EMPTY = PageOptions.PageOptions.make({ firstPageConflict: "empty" });

const recorded = GitHubFixtures.makeRawFailure(CONFLICT);

const clients: ReadonlyArray<readonly [string, () => Layer.Layer<GitHubClient.GitHubClient | Repo.Repo>]> = [
	["the live client", () => harness([CONFLICT]).base],
	[
		"the fixture client",
		() =>
			Layer.mergeAll(
				GitHubFixtures.layer({ paginate: { [ATTESTATIONS]: recorded, [COMMITS]: recorded } }),
				Repo.layer(REPO),
			),
	],
];

const reads = (route: typeof ATTESTATIONS | typeof COMMITS, options?: PageOptions.PageOptions) =>
	[
		Effect.flatMap(GitHubClient.GitHubClient, (client) => client.paginate(route, PARAMS, options)),
		Effect.flatMap(GitHubClient.GitHubClient, (client) =>
			Stream.runCollect(client.paginateStream(route, PARAMS, options)),
		),
	] as ReadonlyArray<Effect.Effect<ReadonlyArray<unknown>, GitHubError.GitHubError, GitHubClient.GitHubClient>>;

for (const [name, base] of clients) {
	describe(`a 409 on the first page, over ${name}`, () => {
		it.effect("fails Attestation.listForSubject", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flatMap(Attestation.Attestation, (attestations) =>
					attestations.listForSubject("abc"),
				).pipe(Effect.flip, Effect.provide(Attestation.layer.pipe(Layer.provideMerge(base()))));
				assert.deepStrictEqual([error.status, error.kind], [409, "rejected"]);
			}),
		);

		it.effect("is an empty GitHubCommit.list, unless its page says fail", () =>
			Effect.gen(function* () {
				const list = (page?: PageOptions.PageOptions) =>
					Effect.flatMap(GitHubCommit.GitHubCommit, (commits) => commits.list({ page })).pipe(
						Effect.provide(GitHubCommit.layer.pipe(Layer.provideMerge(base()))),
					);
				assert.deepStrictEqual(yield* list(), []);
				assert.strictEqual((yield* Effect.flip(list(FAIL))).status, 409);
			}),
		);

		it.effect("is an empty list for a raw read that says nothing, on any route", () =>
			Effect.gen(function* () {
				for (const route of [ATTESTATIONS, COMMITS] as const) {
					for (const options of [undefined, PageOptions.all, EMPTY]) {
						for (const read of reads(route, options)) {
							assert.deepStrictEqual(yield* read.pipe(Effect.provide(base())), [], route);
						}
					}
				}
			}),
		);

		it.effect("fails a raw read that says fail, on any route", () =>
			Effect.gen(function* () {
				for (const route of [ATTESTATIONS, COMMITS] as const) {
					for (const read of reads(route, FAIL)) {
						const error = yield* read.pipe(Effect.flip, Effect.provide(base()));
						assert.deepStrictEqual([error.status, error.kind, error.operation], [409, "rejected", route]);
					}
				}
			}),
		);
	});
}

// A fixture records a whole collection or a failure of its first page, so only the live client has a second page to fail.
describe("a 409 on a later page", () => {
	it.effect("fails the walk, whatever the first page would have meant", () =>
		Effect.gen(function* () {
			const first: Reply = {
				status: 200,
				body: [{ sha: "a" }],
				headers: linkNext("https://api.github.com/repositories/1/commits?page=2"),
			};
			for (const options of [undefined, EMPTY, FAIL]) {
				for (const read of reads(COMMITS, options)) {
					const { script, base } = harness([first, CONFLICT]);
					const error = yield* read.pipe(Effect.flip, Effect.provide(base));
					assert.strictEqual(error.status, 409);
					assert.strictEqual(script.count(), 2);
				}
			}
		}),
	);
});
