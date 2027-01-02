// @module-tag hostile
// How the GraphQL connection reads grow with the number of pages GitHub answers. Anyone can open issues and pull
// requests that link to one another, so the length of these lists is not the caller's to choose.
// `ConnectionTruncation.test.ts` holds the answers, and that a broken cursor ends the walk.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Effect, Option } from "effect";
import * as ChangelogInfo from "../src/ChangelogInfo.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubIssue from "../src/GitHubIssue.js";
import * as Repo from "../src/Repo.js";
import { REPO } from "./harness.js";

const PER_PAGE = 20;

/** A connection of `count` nodes, answered `PER_PAGE` at a time by a cursor that is an offset. */
const pageOf = (count: number, node: (number: number) => unknown, after: unknown) => {
	const from = typeof after === "string" ? Number(after) : 0;
	const to = Math.min(from + PER_PAGE, count);
	return {
		nodes: Array.from({ length: to - from }, (_, index) => node(from + index + 1)),
		pageInfo: { hasNextPage: to < count, endCursor: String(to) },
	};
};

const issue = (number: number) => ({ id: "I", number, title: "t", state: "OPEN", url: "u" });
const reference = (number: number) => ({
	source: { __typename: "PullRequest", number, repository: { nameWithOwner: "acme/widget" } },
});
const pull = (number: number) => ({ number, url: "u", mergedAt: "2026-01-01T00:00:00Z", author: null });

/** A client that answers `data` at once, decoded as a live answer is. */
const answering = (data: (after: unknown) => unknown) =>
	GitHubClient.layerTest({
		graphql: (document, variables) =>
			Effect.orDie(document.decode(data((variables as { readonly after?: unknown }).after))),
	});

// A batched lookup waits for its batch, which no synchronous run can do, so `ChangelogInfo.commit` has no growth check.
const READS: ReadonlyArray<readonly [string, (count: number) => Effect.Effect<number>, "sync" | "async"]> = [
	[
		"GitHubIssue.linkedIssues",
		(count) =>
			Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.linkedIssues(1)).pipe(
				Effect.map((found) => found.filter((entry) => entry.userLinked).length),
				Effect.provide(GitHubIssue.layer),
				Effect.provide(
					answering((after) => {
						const page = pageOf(count, issue, after);
						return { repository: { pullRequest: { allLinked: page, manuallyLinked: page, linked: page } } };
					}),
				),
				Effect.provide(Repo.layer(REPO)),
				Effect.orDie,
			),
		"sync",
	],
	[
		"GitHubIssue.isCrossReferencedBy",
		(count) =>
			Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.isCrossReferencedBy(1, count)).pipe(
				Effect.map((found) => (found ? count : 0)),
				Effect.provide(GitHubIssue.layer),
				Effect.provide(
					answering((after) => ({ repository: { issue: { timelineItems: pageOf(count, reference, after) } } })),
				),
				Effect.provide(Repo.layer(REPO)),
				Effect.orDie,
			),
		"sync",
	],
	[
		"ChangelogInfo.commit",
		(count) =>
			Effect.flatMap(ChangelogInfo.ChangelogInfo, (info) => info.commit("abcd")).pipe(
				// Every merge date is the same, so the first listed wins.
				Effect.map((found) => (Option.isSome(Option.flatMap(found, (commit) => commit.pull)) ? count : 0)),
				Effect.provide(ChangelogInfo.layer),
				Effect.provide(
					answering((after) => {
						const associatedPullRequests = pageOf(count, pull, after);
						const commit = { commitUrl: "u", associatedPullRequests, author: null };
						return { repo__0: { commit__abcd: commit }, repository: { object: { associatedPullRequests } } };
					}),
				),
				Effect.provide(Repo.layer(REPO)),
				Effect.orDie,
			),
		"async",
	],
];

describe("connection reads — many pages stay linear", () => {
	for (const [label, read, mode] of READS) {
		it.effect(`${label} reads every page`, () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* read(PER_PAGE * 50), PER_PAGE * 50);
			}),
		);

		if (mode === "async") continue;
		it.effect(`${label}: in time linear in the length of the list`, () =>
			Effect.gen(function* () {
				const context = yield* Effect.context<never>();
				Growth.assertOrder((count) => () => Effect.runSyncWith(context)(read(count)), {
					from: 1_000,
					order: 1,
					label,
				});
			}),
		);
	}
});
