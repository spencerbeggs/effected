import { assert, describe, it } from "@effect/vitest";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import * as PageOptions from "../src/PageOptions.js";
import * as PullRequest from "../src/PullRequest.js";
import * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { REPO, defectMessage, harness } from "./harness.js";

const drive = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (pulls: PullRequest.PullRequest["Service"]) => Effect.Effect<A, E, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies);
		const value = yield* Effect.provide(
			Effect.flatMap(PullRequest.PullRequest, use),
			PullRequest.layer.pipe(Layer.provideMerge(base)),
		);
		return { value, script };
	});

const driveFailure = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (pulls: PullRequest.PullRequest["Service"]) => Effect.Effect<A, E, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const { base } = harness(replies);
		return yield* Effect.flip(
			Effect.provide(Effect.flatMap(PullRequest.PullRequest, use), PullRequest.layer.pipe(Layer.provideMerge(base))),
		);
	});

/** A queued, approved pull request with auto-merge on, as GitHub's GraphQL answers it. */
const queued = (number: number) => ({
	number,
	reviewDecision: "APPROVED",
	mergeStateStatus: "BLOCKED",
	autoMergeRequest: { mergeMethod: "SQUASH", enabledAt: "2026-12-01T10:00:00Z" },
	mergeQueueEntry: { state: "AWAITING_CHECKS", position: 2, enqueuedAt: "2026-12-01T10:05:00Z" },
});

/** One waiting only on a review, with nothing enabled. */
const waiting = (number: number) => ({
	number,
	reviewDecision: "REVIEW_REQUIRED",
	mergeStateStatus: "BLOCKED",
	autoMergeRequest: null,
	mergeQueueEntry: null,
});

const restPull = (number: number) => ({
	number,
	node_id: `PR_${number}`,
	html_url: `https://x/${number}`,
	title: `pr ${number}`,
	state: "open",
	head: { ref: "okf/submit", sha: "head-sha", repo: { id: 1, name: "repo", owner: { login: "owner" } } },
	base: { ref: "main", sha: "base-sha", repo: { id: 1, name: "repo", owner: { login: "owner" } } },
	user: { login: "octocat" },
	draft: false,
	merged: false,
	merged_at: null,
});

describe("PullRequest.mergeState", () => {
	it.effect("reads review decision, auto-merge, merge queue entry and merge state in one GraphQL call", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: { data: { repository: { pullRequest: queued(42) } } } }],
				(pulls) => pulls.mergeState(42),
			);

			assert.strictEqual(script.count(), 1);
			assert.strictEqual(script.calls[0]?.path, "/graphql");
			const sent = JSON.parse(script.calls[0]?.body ?? "{}");
			assert.deepStrictEqual(sent.variables, { owner: "acme", repo: "widget", number: 42 });
			for (const field of ["reviewDecision", "mergeStateStatus", "autoMergeRequest", "mergeQueueEntry"]) {
				assert.include(sent.query, field);
			}

			assert.strictEqual(value.number, 42);
			assert.deepStrictEqual(value.reviewDecision, Option.some("APPROVED"));
			assert.strictEqual(value.mergeStateStatus, "BLOCKED");
			const auto = Option.getOrUndefined(value.autoMergeRequest);
			// GitHub's capitals decode into the kit's lowercase MergeMethod.
			assert.strictEqual(auto?.mergeMethod, "squash");
			assert.deepStrictEqual(
				Option.map(auto?.enabledAt ?? Option.none(), DateTime.formatIso),
				Option.some("2026-12-01T10:00:00.000Z"),
			);
			const entry = Option.getOrUndefined(value.mergeQueueEntry);
			assert.strictEqual(entry?.state, "AWAITING_CHECKS");
			assert.strictEqual(entry?.position, 2);
			assert.strictEqual(entry === undefined ? "" : DateTime.formatIso(entry.enqueuedAt), "2026-12-01T10:05:00.000Z");
		}),
	);

	it.effect("reads null review decision, auto-merge and queue entry as none", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[
					{
						status: 200,
						body: {
							data: {
								repository: {
									pullRequest: { ...waiting(7), reviewDecision: null, mergeStateStatus: "CLEAN" },
								},
							},
						},
					},
				],
				(pulls) => pulls.mergeState(7),
			);
			assert.isTrue(Option.isNone(value.reviewDecision));
			assert.isTrue(Option.isNone(value.autoMergeRequest));
			assert.isTrue(Option.isNone(value.mergeQueueEntry));
			assert.strictEqual(value.mergeStateStatus, "CLEAN");
		}),
	);

	it.effect("fails notFound when GitHub reports the pull request missing", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[
					{
						status: 200,
						body: {
							data: { repository: { pullRequest: null } },
							errors: [{ type: "NOT_FOUND", path: ["repository", "pullRequest"], message: "Could not resolve" }],
						},
					},
				],
				(pulls) => pulls.mergeState(9),
			);
			assert.strictEqual(error._tag, "GitHubGraphQLError");
			assert.strictEqual(error.kind, "notFound");
		}),
	);

	it.effect("fails notFound on a bare null pull request with no error entry", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[{ status: 200, body: { data: { repository: { pullRequest: null } } } }],
				(pulls) => pulls.mergeState(9),
			);
			assert.strictEqual(error.kind, "notFound");
			assert.strictEqual(error.operation, "PullRequestMergeState");
		}),
	);

	it.effect("fails decode on a merge state outside GitHub's enum", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[
					{
						status: 200,
						body: { data: { repository: { pullRequest: { ...waiting(3), mergeStateStatus: "MAYBE" } } } },
					},
				],
				(pulls) => pulls.mergeState(3),
			);
			assert.strictEqual(error.kind, "decode");
		}),
	);
});

describe("MergeMethod round trip", () => {
	it.effect("an enabled auto-merge's method goes straight back into setAutoMerge", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[
					{ status: 200, body: [restPull(5)] },
					{
						status: 200,
						body: {
							data: {
								nodes: [{ ...waiting(5), autoMergeRequest: { mergeMethod: "REBASE", enabledAt: null } }],
							},
						},
					},
					{ status: 200, body: { data: { enablePullRequestAutoMerge: { clientMutationId: null } } } },
				],
				(pulls) =>
					Effect.gen(function* () {
						const [entry] = yield* pulls.listMergeStates({ head: "okf/submit" });
						if (entry === undefined) return yield* Effect.die("expected one pull request");
						const auto = Option.getOrUndefined(entry.mergeState.autoMergeRequest);
						if (auto === undefined) return yield* Effect.die("expected auto-merge");
						assert.strictEqual(auto.mergeMethod, "rebase");
						assert.isTrue(Option.isNone(auto.enabledAt));
						yield* pulls.setAutoMerge(entry.pullRequest, auto.mergeMethod);
					}),
			);
			assert.deepStrictEqual(JSON.parse(script.calls[2]?.body ?? "{}").variables, {
				pullRequestId: "PR_5",
				mergeMethod: "REBASE",
			});
		}),
	);

	it.effect("fails decode on a merge method outside GitHub's enum", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[
					{
						status: 200,
						body: {
							data: {
								repository: {
									pullRequest: { ...waiting(3), autoMergeRequest: { mergeMethod: "squash", enabledAt: null } },
								},
							},
						},
					},
				],
				(pulls) => pulls.mergeState(3),
			);
			assert.strictEqual(error.kind, "decode");
		}),
	);
});

describe("PullRequest.listMergeStates", () => {
	it.effect("joins each open pull request from head to its merge state, in order", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[
					{ status: 200, body: [restPull(11), restPull(12)] },
					{ status: 200, body: { data: { nodes: [queued(11), waiting(12)] } } },
				],
				(pulls) => pulls.listMergeStates({ head: "okf/submit", base: "main" }),
			);

			assert.strictEqual(script.count(), 2);
			const query = script.queryOf(0);
			assert.strictEqual(query.get("state"), "open");
			assert.strictEqual(query.get("head"), "acme:okf/submit");
			assert.strictEqual(query.get("base"), "main");
			assert.deepStrictEqual(JSON.parse(script.calls[1]?.body ?? "{}").variables, { ids: ["PR_11", "PR_12"] });

			assert.deepStrictEqual(
				value.map(({ pullRequest, mergeState }) => [pullRequest.number, mergeState.number]),
				[
					[11, 11],
					[12, 12],
				],
			);
			assert.isTrue(Option.isSome(value[0]?.mergeState.mergeQueueEntry ?? Option.none()));
			assert.deepStrictEqual(value[1]?.mergeState.reviewDecision, Option.some("REVIEW_REQUIRED"));
		}),
	);

	it.effect("costs no GraphQL read when no pull request is open from head", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive([{ status: 200, body: [] }], (pulls) =>
				pulls.listMergeStates({ head: "nobody:branch" }),
			);
			assert.deepStrictEqual(value, []);
			assert.strictEqual(script.count(), 1);
			assert.strictEqual(script.queryOf(0).get("head"), "nobody:branch");
		}),
	);

	it.effect("forwards page options to the REST walk", () =>
		Effect.gen(function* () {
			const { script } = yield* drive(
				[
					{ status: 200, body: [restPull(1)] },
					{ status: 200, body: { data: { nodes: [waiting(1)] } } },
				],
				(pulls) => pulls.listMergeStates({ head: "okf/submit", page: PageOptions.first(1) }),
			);
			assert.strictEqual(script.queryOf(0).get("per_page"), "1");
		}),
	);

	it.effect("fails decode when nodes(ids:) answers the wrong number of entries", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[
					{ status: 200, body: [restPull(1), restPull(2)] },
					{ status: 200, body: { data: { nodes: [waiting(1)] } } },
				],
				(pulls) => pulls.listMergeStates({ head: "okf/submit" }),
			);
			assert.strictEqual(error._tag, "GitHubGraphQLError");
			assert.strictEqual(error.kind, "decode");
		}),
	);

	it.effect("fails decode rather than dropping a pull request nodes(ids:) answered null for", () =>
		Effect.gen(function* () {
			const error = yield* driveFailure(
				[
					{ status: 200, body: [restPull(1), restPull(2)] },
					{ status: 200, body: { data: { nodes: [waiting(1), null] } } },
				],
				(pulls) => pulls.listMergeStates({ head: "okf/submit" }),
			);
			assert.strictEqual(error._tag, "GitHubGraphQLError");
			assert.strictEqual(error.kind, "decode");
			assert.include(error.reason, "#2");
		}),
	);
});

describe("PullRequest.makeTest", () => {
	it.effect("dies naming mergeState and listMergeStates when they are not stubbed", () =>
		Effect.gen(function* () {
			const double = PullRequest.makeTest();
			const one = yield* Effect.exit(double.mergeState(1).pipe(Effect.provide(Repo.layer(REPO))));
			const many = yield* Effect.exit(double.listMergeStates({ head: "x" }).pipe(Effect.provide(Repo.layer(REPO))));
			assert.include(defectMessage(one) ?? "", "mergeState()");
			assert.include(defectMessage(many) ?? "", "listMergeStates()");
		}),
	);
});

describe("PullRequest.MergeState JSON caching", () => {
	it.effect("round-trips through a plain fromJsonString, its encoded form GitHub's own answer", () =>
		Effect.gen(function* () {
			const state = yield* Schema.decodeUnknownEffect(PullRequest.MergeState)(queued(4));
			const Json = Schema.fromJsonString(PullRequest.MergeState);
			const text = yield* Schema.encodeEffect(Json)(state);
			assert.deepStrictEqual(JSON.parse(text), {
				...queued(4),
				autoMergeRequest: { mergeMethod: "SQUASH", enabledAt: "2026-12-01T10:00:00.000Z" },
				mergeQueueEntry: { state: "AWAITING_CHECKS", position: 2, enqueuedAt: "2026-12-01T10:05:00.000Z" },
			});
			const back = yield* Schema.decodeEffect(Json)(text);
			assert.instanceOf(back, PullRequest.MergeState);
			assert.deepStrictEqual(back, state);
		}),
	);
});
