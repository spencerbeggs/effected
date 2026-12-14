import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import type { GitHubError } from "../src/GitHubError.js";
import { GitHubGraphQLError } from "../src/GraphQL.js";
import type { PullRequestShape } from "../src/PullRequest.js";
import { PullRequest } from "../src/PullRequest.js";

/** Whether two types are the same type, both ways. */
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** The error channel of an effect-valued expression. */
type ErrorOf<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

declare const pulls: PullRequestShape;
declare const flag: boolean;
declare const forwarded: { readonly mergeCommits?: boolean | undefined } | undefined;

// The checks are compile-time; these bindings exist so the typecheck sees each call's type.
const get = () => pulls.get(1);
const getFalse = () => pulls.get(1, { mergeCommits: false });
const getTrue = () => pulls.get(1, { mergeCommits: true });
const getFlag = () => pulls.get(1, { mergeCommits: flag });
const getForwarded = () => pulls.get(1, forwarded);
const list = () => pulls.list({ state: "closed" });
const listTrue = () => pulls.list({ state: "closed", mergeCommits: true });
const associated = () => pulls.listAssociatedWithCommit("abc");
const associatedTrue = () => pulls.listAssociatedWithCommit("abc", { mergeCommits: true });
const update = () => pulls.update(1, { title: "t" });
const updateTrue = () => pulls.update(1, { title: "t" }, { mergeCommits: true });
const upsert = () => pulls.upsert({ title: "t", head: "h", base: "b" });

describe("PullRequest mergeCommits overloads", () => {
	it("leave GitHubGraphQLError out of the error channel unless mergeCommits can be true", () => {
		const narrow: [
			Equals<ErrorOf<ReturnType<typeof get>>, GitHubError>,
			Equals<ErrorOf<ReturnType<typeof getFalse>>, GitHubError>,
			Equals<ErrorOf<ReturnType<typeof list>>, GitHubError>,
			Equals<ErrorOf<ReturnType<typeof associated>>, GitHubError>,
			Equals<ErrorOf<ReturnType<typeof update>>, GitHubError>,
			Equals<ErrorOf<ReturnType<typeof upsert>>, GitHubError>,
		] = [true, true, true, true, true, true];
		const wide: [
			Equals<ErrorOf<ReturnType<typeof getTrue>>, GitHubError | GitHubGraphQLError>,
			Equals<ErrorOf<ReturnType<typeof getFlag>>, GitHubError | GitHubGraphQLError>,
			Equals<ErrorOf<ReturnType<typeof getForwarded>>, GitHubError | GitHubGraphQLError>,
			Equals<ErrorOf<ReturnType<typeof listTrue>>, GitHubError | GitHubGraphQLError>,
			Equals<ErrorOf<ReturnType<typeof associatedTrue>>, GitHubError | GitHubGraphQLError>,
			Equals<ErrorOf<ReturnType<typeof updateTrue>>, GitHubError | GitHubGraphQLError>,
		] = [true, true, true, true, true, true];
		// @ts-expect-error a call without the option cannot fail with GitHubGraphQLError
		const graphQLFromBareGet: Equals<ErrorOf<ReturnType<typeof get>>, GitHubError | GitHubGraphQLError> = true;
		assert.deepStrictEqual([...narrow, ...wide, graphQLFromBareGet], Array(13).fill(true));
	});

	it("hold through a makeTest double, whose stub cannot fail the narrow call with a GraphQL error", () => {
		const double = PullRequest.makeTest({ get: () => Effect.never });
		const viaDouble = () => double.get(1);
		const bare: Equals<ErrorOf<ReturnType<typeof viaDouble>>, GitHubError> = true;
		const refused = new GitHubGraphQLError({ kind: "notFound", operation: "Q", reason: "r", errors: [] });
		PullRequest.makeTest({
			// @ts-expect-error a stub that fails with GitHubGraphQLError breaks the no-option overload
			get: (_number: number) => Effect.fail(refused),
		});
		assert.isTrue(bare);
		assert.isFunction(double.get);
	});
});
