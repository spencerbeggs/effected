import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import * as ChangelogInfo from "../src/ChangelogInfo.js";
import * as GitBranch from "../src/GitBranch.js";
import * as GitHubIssue from "../src/GitHubIssue.js";
import * as GitHubRepository from "../src/GitHubRepository.js";
import * as PullRequest from "../src/PullRequest.js";
import type * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { graphqlBodies } from "./graphqlBodies.js";
import { harness } from "./harness.js";

// Every document the package owns, sent by the service that owns it through the
// live client. `graphqlBodies.ts` holds the bodies, key order included, so a
// variable a document's schema does not declare, which would be dropped on the
// way out, fails here.

const ok = (data: unknown): Reply => ({ status: 200, body: { data } });
const more = (endCursor: string) => ({ pageInfo: { hasNextPage: true, endCursor } });
const last = { pageInfo: { hasNextPage: false, endCursor: null } };

const pull = (number: number, extra: Record<string, unknown> = {}) => ({
	number,
	node_id: `PR_${number}`,
	html_url: `https://x/${number}`,
	title: `pr ${number}`,
	state: "open",
	head: { ref: "feature", sha: "head-sha", repo: { id: 1, name: "widget", owner: { login: "acme" } } },
	base: { ref: "main", sha: "base-sha", repo: { id: 1, name: "widget", owner: { login: "acme" } } },
	user: { login: "octocat" },
	draft: false,
	merged: false,
	merged_at: null,
	...extra,
});
const mergeState = (number: number) => ({
	number,
	reviewDecision: null,
	mergeStateStatus: "CLEAN",
	autoMergeRequest: null,
	mergeQueueEntry: null,
});
const linkedPage = (page: object) => ok({ repository: { pullRequest: { linked: { nodes: [], ...page } } } });
const timeline = (page: object) => ok({ repository: { issue: { timelineItems: { nodes: [], ...page } } } });
const pulls = (page: object) => ok({ repository: { object: { associatedPullRequests: { nodes: [], ...page } } } });

type Services =
	| ChangelogInfo.ChangelogInfo
	| GitBranch.GitBranch
	| GitHubIssue.GitHubIssue
	| GitHubRepository.GitHubRepository
	| PullRequest.PullRequest
	| Repo.Repo;

const services = Layer.mergeAll(
	ChangelogInfo.layer,
	GitBranch.layer,
	GitHubIssue.layer,
	GitHubRepository.layer,
	PullRequest.layer,
);

const CASES: {
	readonly [name in keyof typeof graphqlBodies]: readonly [
		replies: ReadonlyArray<Reply>,
		call: Effect.Effect<unknown, unknown, Services>,
	];
} = {
	"ChangelogInfo.commit: the batch, then two pages": [
		[
			ok({
				repo__0: {
					commit__abcd: { commitUrl: "https://x/c", associatedPullRequests: { nodes: [], ...more("a") }, author: null },
				},
			}),
			pulls(more("b")),
			pulls(last),
		],
		Effect.flatMap(ChangelogInfo.ChangelogInfo, (info) => info.commit("abcd")),
	],
	"ChangelogInfo.pullRequest": [
		[
			ok({
				repo__0: {
					pull__7: { url: "https://x/7", mergedAt: null, author: null, mergeCommit: null },
				},
			}),
		],
		Effect.flatMap(ChangelogInfo.ChangelogInfo, (info) => info.pullRequest(7)),
	],
	"GitBranch.createLinked": [
		[ok({})],
		Effect.flatMap(GitBranch.GitBranch, (branches) =>
			branches.createLinked({ issueNodeId: "I_1", repositoryNodeId: "R_1", name: "fix/it", sha: "abc" }),
		),
	],
	"GitHubIssue.linkedIssues: the first read, then two pages of each list": [
		[
			ok({
				repository: {
					pullRequest: { allLinked: { nodes: [], ...more("a") }, manuallyLinked: { nodes: [], ...more("m") } },
				},
			}),
			linkedPage(more("a")),
			linkedPage(last),
			linkedPage(more("m")),
			linkedPage(last),
		],
		Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.linkedIssues(7)),
	],
	"GitHubIssue.isCrossReferencedBy: two pages": [
		[timeline(more("a")), timeline(last)],
		Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.isCrossReferencedBy(1, 120)),
	],
	"GitHubRepository.applySettings: an open input": [
		[{ status: 200, body: { node_id: "R_1" } }, ok({ updateRepository: { repository: { id: "R_1" } } })],
		Effect.flatMap(GitHubRepository.GitHubRepository, (repository) =>
			repository.applySettings({
				has_sponsorships: true,
				has_pull_requests: { nested: [1, null, { deep: "yes" }], dropped: undefined },
			}),
		),
	],
	"PullRequest.setAutoMerge: on": [
		[{ status: 200, body: pull(3) }, ok({})],
		Effect.flatMap(PullRequest.PullRequest, (service) =>
			Effect.flatMap(service.get(3), (found) => service.setAutoMerge(found, "squash")),
		),
	],
	"PullRequest.setAutoMerge: off": [
		[{ status: 200, body: pull(3) }, ok({})],
		Effect.flatMap(PullRequest.PullRequest, (service) =>
			Effect.flatMap(service.get(3), (found) => service.setAutoMerge(found, "off")),
		),
	],
	"PullRequest.get: merge commits": [
		[
			{ status: 200, body: pull(4, { state: "closed", merged: true, merged_at: "2026-01-01T00:00:00Z" }) },
			ok({ nodes: [{ mergeCommit: { oid: "merge-sha" } }] }),
		],
		Effect.flatMap(PullRequest.PullRequest, (service) => service.get(4, { mergeCommits: true })),
	],
	"PullRequest.mergeState": [
		[ok({ repository: { pullRequest: mergeState(42) } })],
		Effect.flatMap(PullRequest.PullRequest, (service) => service.mergeState(42)),
	],
	"PullRequest.listMergeStates": [
		[{ status: 200, body: [pull(1), pull(2)] }, ok({ nodes: [mergeState(1), mergeState(2)] })],
		Effect.flatMap(PullRequest.PullRequest, (service) => service.listMergeStates({ head: "acme:feature" })),
	],
};

describe("the JSON body of each document the package owns", () => {
	for (const name of Object.keys(CASES) as ReadonlyArray<keyof typeof CASES>) {
		it.effect(name, () =>
			Effect.gen(function* () {
				const [replies, call] = CASES[name];
				const { script, base } = harness(replies);
				yield* Effect.provide(call, services.pipe(Layer.provideMerge(base)));
				const sent = script.calls.filter((made) => made.path === "/graphql").map((made) => made.body);
				assert.deepStrictEqual(
					sent,
					graphqlBodies[name].map((body) => JSON.stringify(body)),
				);
			}),
		);
	}
});
