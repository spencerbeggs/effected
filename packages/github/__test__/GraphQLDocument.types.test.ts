import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { Effect, Stream } from "effect";
import { Schema } from "effect";
import type * as GitHubClient from "../src/GitHubClient.js";
import type { Connection, Document, GitHubGraphQLError } from "../src/GraphQL.js";
import { PageInfo, makeDocument, paginateConnection, paginateConnectionStream } from "../src/GraphQL.js";

declare const client: GitHubClient.Shape;

interface Answer {
	readonly viewer: string;
}
const Answer = Schema.Struct({ viewer: Schema.String });
const Page = Schema.Struct({ nodes: Schema.Array(Schema.String), pageInfo: PageInfo });
const same = (page: typeof Page.Type) => page;

describe("a document made without variables takes none", () => {
	const options = { name: "viewer", document: "query { viewer }", response: Answer } as const;

	it("whatever the annotation or the type arguments claim", () => {
		// @ts-expect-error the annotation names a variable the call does not declare
		const annotated: Document<Answer, { readonly owner: string }> = makeDocument(options);
		// @ts-expect-error the type argument names a variable the call does not declare
		const stated = makeDocument<Answer, Answer, { readonly owner: string }>(options);
		// @ts-expect-error an open record is a claim too
		const open: Document<Answer, Record<string, unknown>> = makeDocument(options);
		// @ts-expect-error leaving it undefined declares nothing
		const absent: Document<Answer, { readonly owner: string }> = makeDocument({
			...options,
			variables: undefined,
		});
		assert.lengthOf([annotated, stated, open, absent], 4);
	});

	it("and an annotation that agrees compiles", () => {
		const none: Document<Answer, Record<string, never>> = makeDocument(options);
		const one: Document<Answer, { readonly owner: string }> = makeDocument({
			...options,
			variables: Schema.Struct({ owner: Schema.String }),
		});
		assert.lengthOf([none, one], 2);
	});
});

const Issues = makeDocument({
	name: "issues",
	document: "query { x }",
	variables: Schema.Struct({
		owner: Schema.String,
		milestone: Schema.NullOr(Schema.String),
		assignee: Schema.optionalKey(Schema.String),
		labels: Schema.Array(Schema.String),
		first: Schema.Int,
		after: Schema.NullOr(Schema.String),
	}),
	response: Page,
});
// Typed as the document types it, so only the array case itself tests an array literal.
const none: ReadonlyArray<string> = [];
const nullable: string | null = null as string | null;
const base = { owner: "acme", milestone: nullable, labels: none };
const cursor = { first: 1, after: null };

describe("a call accepts every value the document's variables accept", () => {
	it("client.graphql", () => {
		const calls = [
			() => client.graphql(Issues, { ...base, ...cursor }),
			() => client.graphql(Issues, { owner: "acme", labels: none, milestone: "x", ...cursor }),
			() =>
				client.graphql(Issues, { owner: "acme", labels: none, milestone: nullable, assignee: "octocat", ...cursor }),
			() => client.graphql(Issues, { owner: "acme", labels: ["bug"], milestone: nullable, ...cursor }),
		];
		assert.lengthOf(calls, 4);
	});

	it("paginateConnection and paginateConnectionStream", () => {
		const calls = [
			() => paginateConnection(client, Issues, base, same),
			() => paginateConnection(client, Issues, { owner: "acme", labels: none, milestone: "x" }, same),
			() =>
				paginateConnection(client, Issues, { owner: "acme", labels: none, milestone: nullable, assignee: "o" }, same),
			() => paginateConnection(client, Issues, { owner: "acme", labels: ["bug"], milestone: nullable }, same),
			() => paginateConnectionStream(client, Issues, { owner: "acme", labels: none, milestone: "x" }, same),
			() =>
				paginateConnectionStream(
					client,
					Issues,
					{ owner: "acme", labels: none, milestone: nullable, assignee: "o" },
					same,
				),
			() => paginateConnectionStream(client, Issues, { owner: "acme", labels: ["bug"], milestone: nullable }, same),
		];
		assert.lengthOf(calls, 7);
	});

	it("and answers the connection's nodes", () => {
		const collected = () => paginateConnection(client, Issues, base, same);
		const streamed = () => paginateConnectionStream(client, Issues, base, same);
		assertSame<ReturnType<typeof collected>, Effect.Effect<ReadonlyArray<string>, GitHubGraphQLError>>();
		assertSame<ReturnType<typeof streamed>, Stream.Stream<string, GitHubGraphQLError>>();
	});

	it("and not the null a nullable node can be", () => {
		const nullable = (page: typeof Page.Type): Connection<string | null> => page;
		const collected = () => paginateConnection(client, Issues, base, nullable);
		const streamed = () => paginateConnectionStream(client, Issues, base, nullable);
		assertSame<ReturnType<typeof collected>, Effect.Effect<ReadonlyArray<string>, GitHubGraphQLError>>();
		assertSame<ReturnType<typeof streamed>, Stream.Stream<string, GitHubGraphQLError>>();
	});
});

describe("a walk still rejects what its document does not take", () => {
	it("an extra key, a missing key, a wrong type", () => {
		const calls = [
			// @ts-expect-error an undeclared variable
			() => paginateConnection(client, Issues, { owner: "acme", labels: none, milestone: null, stray: 1 }, same),
			// @ts-expect-error a missing variable
			() => paginateConnection(client, Issues, { owner: "acme", labels: none }, same),
			// @ts-expect-error a wrong type
			() => paginateConnection(client, Issues, { owner: "acme", labels: [1], milestone: null }, same),
			// @ts-expect-error the walk sends first and after itself
			() => paginateConnection(client, Issues, { owner: "acme", labels: none, milestone: null, after: "c" }, same),
			// @ts-expect-error an undeclared variable
			() => paginateConnectionStream(client, Issues, { owner: "acme", labels: none, milestone: null, stray: 1 }, same),
			// @ts-expect-error a missing variable
			() => paginateConnectionStream(client, Issues, { owner: "acme", labels: none }, same),
			// @ts-expect-error a wrong type
			() => paginateConnectionStream(client, Issues, { owner: 1, labels: none, milestone: null }, same),
		];
		assert.lengthOf(calls, 7);
	});

	it("a document whose cursor cannot be what the walk sends", () => {
		const NoNull = makeDocument({
			name: "noNull",
			document: "query { x }",
			variables: Schema.Struct({ owner: Schema.String, first: Schema.Int, after: Schema.String }),
			response: Page,
		});
		const calls = [
			// @ts-expect-error the first page sends a null cursor
			() => paginateConnection(client, NoNull, { owner: "acme" }, same),
			// @ts-expect-error the first page sends a null cursor
			() => paginateConnectionStream(client, NoNull, { owner: "acme" }, same),
		];
		assert.lengthOf(calls, 2);
	});
});
