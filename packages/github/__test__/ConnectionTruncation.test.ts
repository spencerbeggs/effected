import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import * as ChangelogInfo from "../src/ChangelogInfo.js";
import * as GitHubIssue from "../src/GitHubIssue.js";
import type { Reply } from "./fixtures.js";
import { harness } from "./harness.js";

const ok = (data: unknown): Reply => ({ status: 200, body: { data } });
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);
const more = (endCursor: string) => ({ pageInfo: { hasNextPage: true, endCursor } });
const last = { pageInfo: { hasNextPage: false, endCursor: null } };

/** One service over scripted replies, with the variables of every query it sent. */
const drive = <A, E, R>(replies: ReadonlyArray<Reply>, run: Effect.Effect<A, E, R>) => {
	const { script, base } = harness(replies);
	const layer = Layer.mergeAll(GitHubIssue.layer, ChangelogInfo.layer).pipe(Layer.provideMerge(base));
	return {
		script,
		sent: () => script.calls.map((call) => JSON.parse(call.body ?? "{}").variables),
		run: run.pipe(Effect.provide(layer as unknown as Layer.Layer<R>)),
	};
};

const issue = (number: number) => ({
	id: `I_${number}`,
	number,
	title: `issue ${number}`,
	state: "OPEN",
	url: `https://x/${number}`,
});
const linked = (pullRequest: Record<string, unknown>) => ok({ repository: { pullRequest } });
const linkedIssues = Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.linkedIssues(7));

const referencedBy = (numbers: ReadonlyArray<number | null>, page: typeof last | ReturnType<typeof more>) =>
	ok({
		repository: {
			issue: {
				timelineItems: {
					nodes: numbers.map((number) =>
						number === null
							? null
							: { source: { __typename: "PullRequest", number, repository: { nameWithOwner: "acme/widget" } } },
					),
					...page,
				},
			},
		},
	});
const isCrossReferencedBy = Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.isCrossReferencedBy(1, 120));

const pull = (number: number, mergedAt: string | null) => ({
	number,
	url: `https://x/pull/${number}`,
	mergedAt,
	author: { login: `u${number}`, url: `https://x/u${number}` },
});
const commitAnswer = (associatedPullRequests: unknown) =>
	ok({ repo__0: { commit__abcd: { commitUrl: "https://x/c", associatedPullRequests, author: null } } });
const pullsPage = (associatedPullRequests: unknown) => ok({ repository: { object: { associatedPullRequests } } });
const commit = Effect.flatMap(ChangelogInfo.ChangelogInfo, (info) => info.commit("abcd"));

describe("a connection longer than one page is read to its end", () => {
	it.effect("linkedIssues: every linked issue, and who linked the late ones", () =>
		Effect.gen(function* () {
			const first = { nodes: range(1, 100).map(issue) };
			const { run, sent } = drive(
				[
					linked({ allLinked: { ...first, ...more("a") }, manuallyLinked: { ...first, ...more("m") } }),
					linked({ linked: { ...first, ...more("a") } }),
					linked({ linked: { nodes: range(101, 130).map(issue), ...last } }),
					linked({ linked: { ...first, ...more("m") } }),
					linked({ linked: { nodes: [issue(125)], ...last } }),
				],
				linkedIssues,
			);
			const issues = yield* run;
			assert.deepStrictEqual(
				issues.map((found) => found.number),
				range(1, 130),
			);
			assert.deepStrictEqual(
				issues.filter((found) => found.number > 100 && found.userLinked).map((found) => found.number),
				[125],
			);
			assert.deepStrictEqual(
				sent().map(({ after, userLinkedOnly }) => [after, userLinkedOnly]),
				[
					[undefined, undefined],
					[null, false],
					["a", false],
					[null, true],
					["m", true],
				],
			);
		}),
	);

	it.effect("linkedIssues: one request when one page holds them all", () =>
		Effect.gen(function* () {
			const { run, script } = drive(
				[linked({ allLinked: { nodes: [issue(1)], ...last }, manuallyLinked: { nodes: [], ...last } })],
				linkedIssues,
			);
			assert.lengthOf(yield* run, 1);
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("isCrossReferencedBy: a reference on a later page is found, and nothing after it is asked for", () =>
		Effect.gen(function* () {
			const { run, sent } = drive(
				[referencedBy(range(1, 100), more("a")), referencedBy(range(101, 200), more("b")), referencedBy([], last)],
				isCrossReferencedBy,
			);
			assert.isTrue(yield* run);
			assert.deepStrictEqual(
				sent().map(({ after }) => after),
				[null, "a"],
			);
		}),
	);

	it.effect("isCrossReferencedBy: false only after the last page", () =>
		Effect.gen(function* () {
			const { run, script } = drive(
				[referencedBy(range(1, 100), more("a")), referencedBy([101], last)],
				isCrossReferencedBy,
			);
			assert.isFalse(yield* run);
			assert.strictEqual(script.count(), 2);
		}),
	);

	it.effect("ChangelogInfo.commit: credits the earliest merge, whichever page it is on", () =>
		Effect.gen(function* () {
			const first = range(1, 50).map((number) => pull(number, "2026-02-01T00:00:00Z"));
			const { run, script } = drive(
				[
					commitAnswer({ nodes: first, ...more("a") }),
					pullsPage({ nodes: [...first, null], ...more("b") }),
					pullsPage({ nodes: [pull(60, "2026-01-01T00:00:00Z"), pull(61, null)], ...last }),
				],
				commit,
			);
			const info = Option.getOrThrow(yield* run);
			assert.deepStrictEqual(info.pull, Option.some(60));
			assert.deepStrictEqual(info.user, Option.some("u60"));
			assert.strictEqual(script.count(), 3);
		}),
	);
});

describe("a node GitHub answers as null is passed over", () => {
	it.effect("linkedIssues: on the one page that holds them all, in either list", () =>
		Effect.gen(function* () {
			const { script, run } = drive(
				[
					linked({
						allLinked: { nodes: [null, issue(1), null, issue(2)], ...last },
						manuallyLinked: { nodes: [null, issue(2)], ...last },
					}),
				],
				linkedIssues,
			);
			assert.deepStrictEqual(
				(yield* run).map(({ number, userLinked }) => [number, userLinked]),
				[
					[1, false],
					[2, true],
				],
			);
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("linkedIssues: on a later page", () =>
		Effect.gen(function* () {
			const { script, run } = drive(
				[
					linked({
						allLinked: { nodes: [null, issue(1)], ...more("a") },
						manuallyLinked: { nodes: [], ...last },
					}),
					linked({ linked: { nodes: [null, issue(1)], ...more("a") } }),
					linked({ linked: { nodes: [null, issue(2)], ...last } }),
				],
				linkedIssues,
			);
			assert.deepStrictEqual(
				(yield* run).map(({ number }) => number),
				[1, 2],
			);
			assert.strictEqual(script.count(), 3);
		}),
	);

	it.effect("isCrossReferencedBy: answers from the nodes that are there", () =>
		Effect.gen(function* () {
			assert.isTrue(yield* drive([referencedBy([null, 120], last)], isCrossReferencedBy).run);
			assert.isFalse(yield* drive([referencedBy([null, 119], last)], isCrossReferencedBy).run);
			const paged = drive([referencedBy([null], more("a")), referencedBy([null, 120], last)], isCrossReferencedBy);
			assert.isTrue(yield* paged.run);
			assert.strictEqual(paged.script.count(), 2);
		}),
	);
});

describe("a connection whose cursors break ends, and fails the decode", () => {
	for (const [what, second] of [
		["repeats a cursor", more("a")],
		["names no cursor", { pageInfo: { hasNextPage: true, endCursor: null } }],
	] as const) {
		for (const [name, run, first, later] of [
			[
				"linkedIssues",
				linkedIssues,
				linked({ allLinked: { nodes: [], ...more("a") }, manuallyLinked: { nodes: [], ...last } }),
				(page: typeof second) => linked({ linked: { nodes: [issue(1)], ...page } }),
			],
			["isCrossReferencedBy", isCrossReferencedBy, undefined, (page: typeof second) => referencedBy([1], page)],
			[
				"ChangelogInfo.commit",
				commit,
				commitAnswer({ nodes: [], ...more("a") }),
				(page: typeof second) => pullsPage({ nodes: [pull(1, null)], ...page }),
			],
		] as const) {
			it.effect(`${name}: a page that ${what}`, () =>
				Effect.gen(function* () {
					const replies = [
						...(first === undefined ? [] : [first]),
						later(more("a")),
						...range(1, 20).map(() => later(second)),
					];
					const driven = drive(
						replies,
						run as Effect.Effect<
							unknown,
							{ readonly kind: string },
							GitHubIssue.GitHubIssue | ChangelogInfo.ChangelogInfo
						>,
					);
					const error = yield* Effect.flip(driven.run);
					assert.strictEqual(error.kind, "decode");
					assert.isAtMost(driven.script.count(), 3);
				}),
			);
		}
	}
});
