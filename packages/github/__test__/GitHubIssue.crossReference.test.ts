import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import * as GitHubIssue from "../src/GitHubIssue.js";
import { harness } from "./harness.js";

/** Is acme/widget's issue 1 referenced by its pull request 42, when `sources` are what its timeline names? */
const referenced = (sources: ReadonlyArray<object>, nameWithOwner?: string) => {
	const timelineItems = {
		nodes: sources.map((source) => ({ source: { __typename: "PullRequest", number: 42, ...source } })),
		pageInfo: { hasNextPage: false, endCursor: null },
	};
	const { script, base } = harness([
		{ status: 200, body: { data: { repository: { nameWithOwner, issue: { timelineItems } } } } },
	]);
	return Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.isCrossReferencedBy(1, 42)).pipe(
		Effect.provide(GitHubIssue.layer.pipe(Layer.provideMerge(base))),
		Effect.map((answer) => ({ answer, query: String(JSON.parse(script.calls[0]?.body ?? "{}").query) })),
	);
};
const from = (nameWithOwner: string) => ({ repository: { nameWithOwner } });

describe("GitHubIssue.isCrossReferencedBy and the repository of the pull request", () => {
	it.effect("passes over the same number in another repository", () =>
		Effect.gen(function* () {
			for (const name of ["acme/other", "someone/widget"]) {
				const { answer, query } = yield* referenced([from(name)]);
				assert.isFalse(answer, name);
				assert.match(query, /on PullRequest \{ number repository \{ nameWithOwner \} \}/);
			}
			assert.isTrue((yield* referenced([from("acme/other"), from("acme/widget")])).answer);
		}),
	);

	it.effect("compares owner and name without case", () =>
		Effect.gen(function* () {
			assert.isTrue((yield* referenced([from("acme/widget")])).answer);
			assert.isTrue((yield* referenced([from("Acme/Widget")])).answer);
		}),
	);

	it.effect("finds the pull request of a repository that is asked for by its old name", () =>
		Effect.gen(function* () {
			assert.isTrue((yield* referenced([from("acme/gadget")], "acme/gadget")).answer);
			assert.isFalse((yield* referenced([from("acme/widget")], "acme/gadget")).answer);
		}),
	);

	it.effect("passes over a source whose repository GitHub does not name", () =>
		Effect.gen(function* () {
			assert.isFalse((yield* referenced([{}])).answer);
		}),
	);
});
