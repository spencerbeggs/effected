import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Layer, Result } from "effect";
import { TestClock } from "effect/testing";
import * as ChangelogInfo from "../src/ChangelogInfo.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GraphQL from "../src/GraphQL.js";
import * as Repo from "../src/Repo.js";
import { REPO } from "./harness.js";

const pull = (number: number) => ({
	number,
	url: `https://x/pull/${number}`,
	mergedAt: "2026-02-01T00:00:00Z",
	author: null,
});

/** GitHub, where every commit has a second page of pull requests, whose read takes a second and fails for `broken`. */
const lookUp = (shas: ReadonlyArray<string>, options: { readonly broken?: string; readonly malformed?: string }) =>
	Effect.gen(function* () {
		const reads = { now: 0, most: 0, all: 0, batches: 0 };
		const client = GitHubClient.layerTest({
			graphql: (document, variables) => {
				const { sha } = variables as { readonly sha?: string };
				if (sha === undefined) {
					reads.batches += 1;
					const commits = shas.map((asked) => [
						`commit__${asked}`,
						asked === options.malformed
							? { commitUrl: 1 }
							: {
									commitUrl: `https://x/commit/${asked}`,
									associatedPullRequests: { nodes: [pull(1)], pageInfo: { hasNextPage: true } },
									author: null,
								},
					]);
					return Effect.orDie(document.decode({ repo__0: Object.fromEntries(commits) }));
				}
				const page = { nodes: [pull(shas.indexOf(sha) + 10)], pageInfo: { hasNextPage: false, endCursor: null } };
				return Effect.gen(function* () {
					reads.all += 1;
					reads.now += 1;
					reads.most = Math.max(reads.most, reads.now);
					yield* Effect.sleep(Duration.seconds(1));
					reads.now -= 1;
					if (sha === options.broken) {
						return yield* new GraphQL.GitHubGraphQLError({
							kind: "transport",
							operation: document.name,
							reason: "502",
							errors: [],
						});
					}
					return yield* Effect.orDie(document.decode({ repository: { object: { associatedPullRequests: page } } }));
				});
			},
		});
		const fiber = yield* Effect.flatMap(ChangelogInfo.ChangelogInfo, (info) =>
			Effect.forEach(shas, (sha) => Effect.result(info.commit(sha)), { concurrency: "unbounded" }),
		).pipe(
			Effect.provide(ChangelogInfo.layer.pipe(Layer.provide(client), Layer.merge(Repo.layer(REPO)))),
			Effect.forkChild,
		);
		yield* TestClock.adjust(Duration.minutes(1));
		const answers = (yield* Fiber.join(fiber)).map((result) => {
			if (Result.isSuccess(result)) return "found";
			return result.failure._tag === "GitHubGraphQLError" ? result.failure.kind : result.failure._tag;
		});
		return { answers, reads };
	});

const SHAS = ["aaaa1111", "bbbb2222", "cccc3333"];

describe("ChangelogInfo.commit reading the rest of each commit's pull requests", () => {
	it.effect("fails only the commit whose read failed", () =>
		Effect.gen(function* () {
			const { answers, reads } = yield* lookUp(SHAS, { broken: "bbbb2222" });
			assert.deepStrictEqual(answers, ["found", "transport", "found"]);
			assert.strictEqual(reads.batches, 1, "control: they were one batch");
			assert.strictEqual(reads.all, 3);
		}),
	);

	it.effect("fails only the commit whose answer cannot be read", () =>
		Effect.gen(function* () {
			const { answers } = yield* lookUp(SHAS, { malformed: "bbbb2222" });
			assert.deepStrictEqual(answers, ["found", "decode", "found"]);
		}),
	);

	it.effect("answers a commit asked for twice the same both times", () =>
		Effect.gen(function* () {
			const { answers, reads } = yield* lookUp(["aaaa1111", "bbbb2222", "bbbb2222"], { broken: "bbbb2222" });
			assert.deepStrictEqual(answers, ["found", "transport", "transport"]);
			assert.strictEqual(reads.all, 2);
		}),
	);

	it.effect("reads several commits at a time, and no more than four", () =>
		Effect.gen(function* () {
			const shas = Array.from({ length: 10 }, (_, index) => `abcdef0${index}`);
			const { answers, reads } = yield* lookUp(shas, {});
			assert.deepStrictEqual(new Set(answers), new Set(["found"]));
			assert.strictEqual(reads.all, 10);
			assert.strictEqual(reads.most, 4);
		}),
	);
});
