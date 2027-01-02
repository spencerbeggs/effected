import { assert, describe, it } from "@effect/vitest";
import { assertNotSame, assertSame } from "@effected/testing";
import { Effect } from "effect";
import type * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import * as PullRequest from "../src/PullRequest.js";

/** The error channel of an effect-valued expression. */
type ErrorOf<T> = T extends Effect.Effect<infer _A, infer E, infer _R> ? E : never;

declare const pulls: PullRequest.Shape;
declare const flag: boolean;
declare const forwarded: { readonly mergeCommits?: boolean | undefined } | undefined;

// The checks are compile-time; these bindings exist so the typecheck sees each call's type.
const get = () => pulls.get(1);
const getFalse = () => pulls.get(1, { mergeCommits: false });
const getTrue = () => pulls.get(1, { mergeCommits: true });
const getFlag = () => pulls.get(1, { mergeCommits: flag });
const getForwarded = () => pulls.get(1, forwarded);
const list = () => pulls.list({ state: "closed" });
const listFalse = () => pulls.list({ state: "closed", mergeCommits: false });
const listFlag = () => pulls.list({ state: "closed", mergeCommits: flag });
const listForwarded = () => pulls.list(forwarded);
const listTrue = () => pulls.list({ state: "closed", mergeCommits: true });
const associated = () => pulls.listAssociatedWithCommit("abc");
const associatedFalse = () => pulls.listAssociatedWithCommit("abc", { mergeCommits: false });
const associatedTrue = () => pulls.listAssociatedWithCommit("abc", { mergeCommits: true });
const associatedFlag = () => pulls.listAssociatedWithCommit("abc", { mergeCommits: flag });
const associatedForwarded = () => pulls.listAssociatedWithCommit("abc", forwarded);
const update = () => pulls.update(1, { title: "t" });
const updateTrue = () => pulls.update(1, { title: "t" }, { mergeCommits: true });
const upsert = () => pulls.upsert({ title: "t", head: "h", base: "b" });

describe("PullRequest mergeCommits overloads", () => {
	it("leave GitHubGraphQLError out of the error channel unless mergeCommits can be true", () => {
		assertSame<ErrorOf<ReturnType<typeof get>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof getFalse>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof list>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof associated>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof update>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof upsert>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof getTrue>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof getFlag>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof getForwarded>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof associatedFalse>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof associatedFlag>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof associatedForwarded>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof listFalse>>, GitHubError.GitHubError>();
		assertSame<ErrorOf<ReturnType<typeof listTrue>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof listFlag>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof listForwarded>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof associatedTrue>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assertSame<ErrorOf<ReturnType<typeof updateTrue>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		// A call without the option cannot fail with GitHubGraphQLError.
		assertNotSame<ErrorOf<ReturnType<typeof get>>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError>();
		assert.isFunction(get);
	});

	it("hold through a makeTest double, whose stub cannot fail the narrow call with a GraphQL error", () => {
		const double = PullRequest.makeTest({ get: () => Effect.never });
		const viaDouble = () => double.get(1);
		assertSame<ErrorOf<ReturnType<typeof viaDouble>>, GitHubError.GitHubError>();
		const refused = new GraphQL.GitHubGraphQLError({ kind: "notFound", operation: "Q", reason: "r", errors: [] });
		PullRequest.makeTest({
			// @ts-expect-error a stub that fails with GitHubGraphQLError breaks the no-option overload
			get: (_number: number) => Effect.fail(refused),
		});
		assert.isFunction(double.get);
	});
});
