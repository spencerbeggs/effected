// The keys of every converted module, and the strings an error, a span or a stored value may hold: the class
// identifiers, the service key and the tags, pinned whole.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Schema, Tracer } from "effect";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import * as IssueReferences from "../src/IssueReferences.js";
import * as Index from "../src/index.js";
import type { PaginatingRouteNamespaces } from "../src/internal/paginatingRoutes.js";
import * as MergeMethod from "../src/MergeMethod.js";
import * as PageOptions from "../src/PageOptions.js";
import * as Repo from "../src/Repo.js";
import * as RepositoryPatch from "../src/RepositoryPatch.js";
import * as Rest from "../src/Rest.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = { GitHubError, GraphQL, IssueReferences, MergeMethod, PageOptions, Repo, RepositoryPatch, Rest };

describe("the index", () => {
	it("lists each converted module as its namespace", () => {
		const listed = new Map<string, unknown>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});
});

describe("the module surfaces", () => {
	it("GitHubError", () => {
		assert.deepStrictEqual(keys(GitHubError), [
			"GitHubError",
			"Kind",
			"ValidationCode",
			"ValidationEntry",
			"alreadyExists",
			"decodeFailed",
			"fromResponse",
			"hasKind",
			"hasValidationCode",
			"isBadCredentials",
			"notFound",
			"refused",
			"rejected",
		]);
	});

	it("GraphQL", () => {
		assert.deepStrictEqual(keys(GraphQL), [
			"Document",
			"ErrorEntry",
			"GitHubGraphQLError",
			"PageInfo",
			"decodeFailed",
			"errorFromThrowable",
			"makeDocument",
			"paginateConnection",
			"paginateConnectionStream",
			"refused",
		]);
		assertSame<
			GraphQL.Connection<string>,
			{
				readonly nodes: ReadonlyArray<string>;
				readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
			}
		>();
		assertSame<GraphQL.ConnectionVariables, { readonly first: number; readonly after: string | null }>();
	});

	it("a GraphQL document is built by makeDocument alone", () => {
		const document = GraphQL.makeDocument({ name: "x", document: "{ x }", response: Schema.Unknown });
		assert.isTrue(document instanceof GraphQL.Document);
		const { name, document: text, decode, encodeVariables, headers } = document;
		// @ts-expect-error the constructor is private: `makeDocument` builds a document
		assert.isDefined(new GraphQL.Document(name, text, decode, encodeVariables, headers));
	});

	it("IssueReferences", () => {
		assert.deepStrictEqual(keys(IssueReferences), [
			"closingKeywords",
			"collectReferenceLists",
			"harvest",
			"harvestLists",
			"keywordFamily",
			"parseBareLine",
			"parseBareLines",
			"parseClosingList",
			"parseClosingLists",
			"parseReferenceList",
			"parseReferenceLists",
			"referenceKeywords",
		]);
		assertSame<IssueReferences.KeywordFamily, "close" | "fix" | "resolve" | "ref">();
		assertSame<IssueReferences.ClosingKeyword, (typeof IssueReferences.closingKeywords)[number]>();
		assertSame<IssueReferences.ReferenceKeyword, (typeof IssueReferences.referenceKeywords)[number]>();
		assertSame<ReturnType<typeof IssueReferences.harvest>, ReadonlyArray<IssueReferences.IssueReference>>();
		assertSame<ReturnType<typeof IssueReferences.parseBareLines>, ReadonlyArray<IssueReferences.BareLineReference>>();
		assertSame<ReturnType<typeof IssueReferences.parseClosingLists>, ReadonlyArray<IssueReferences.ClosingList>>();
		assertSame<ReturnType<typeof IssueReferences.parseReferenceLists>, ReadonlyArray<IssueReferences.ReferenceList>>();
		assertSame<
			ReturnType<typeof IssueReferences.harvestLists>,
			ReadonlyArray<IssueReferences.HarvestedReferenceList>
		>();
	});

	it("MergeMethod, PageOptions and Repo", () => {
		assert.deepStrictEqual(keys(MergeMethod), ["FromGitHub", "MergeMethod"]);
		assertSame<MergeMethod.MergeMethod, "merge" | "squash" | "rebase">();
		assert.deepStrictEqual(keys(PageOptions), ["PageOptions", "all", "first"]);
		assert.deepStrictEqual(keys(Repo), [
			"InvalidRepoRefError",
			"Repo",
			"RepoRef",
			"layer",
			"layerFromConfig",
			"layerFromSlug",
			"makeRef",
			"parse",
			"parseResult",
			"provide",
		]);
	});

	it("RepositoryPatch", () => {
		assert.deepStrictEqual(keys(RepositoryPatch), ["RepositoryPatchError", "makeResult", "makeUnsafe"]);
	});

	it("Rest is types alone", () => {
		assert.deepStrictEqual(keys(Rest), []);
		assertSame<Rest.PaginatingRouteNamespaces, PaginatingRouteNamespaces>();
		assertSame<Rest.PaginatingRoute, keyof PaginatingRouteNamespaces & Rest.Route>();
		assertSame<
			Rest.Params<"GET /user">,
			Rest.Params<"GET /user"> & Rest.RequestExtras & { readonly baseUrl?: never }
		>();
		assertSame<Rest.Data<"GET /user">, Rest.Response<"GET /user">["data"]>();
		assertSame<Rest.Item<"GET /user/repos">, Rest.Data<"GET /user/repos">[number]>();
	});

	it("no class kept a static that is now an export", () => {
		const moved: ReadonlyArray<readonly [object, ReadonlyArray<string>]> = [
			[
				GitHubError.GitHubError,
				[
					"alreadyExists",
					"decode",
					"fromResponse",
					"hasKind",
					"hasValidationCode",
					"isBadCredentials",
					"notFound",
					"refused",
					"rejected",
				],
			],
			[GraphQL.Document, ["make"]],
			[GraphQL.GitHubGraphQLError, ["decode", "fromThrowable", "refused"]],
			[PageOptions.PageOptions, ["all", "first"]],
			[Repo.Repo, ["layer", "layerFromConfig", "layerFromSlug", "provide"]],
			[Repo.RepoRef, ["of", "parse", "parseResult"]],
		];
		for (const [type, names] of moved) {
			assert.deepStrictEqual(
				names.filter((name) => Object.hasOwn(type, name)),
				[],
			);
		}
	});
});

// A renamed class or moved function keeps every string below.
describe("the strings that outlive a build", () => {
	it("every schema class keeps its identifier", () => {
		const classes = {
			GitHubError: GitHubError.GitHubError,
			GitHubGraphQLError: GraphQL.GitHubGraphQLError,
			GitHubValidationEntry: GitHubError.ValidationEntry,
			GraphQLErrorEntry: GraphQL.ErrorEntry,
			InvalidRepoRefError: Repo.InvalidRepoRefError,
			PageOptions: PageOptions.PageOptions,
			RepoRef: Repo.RepoRef,
			RepositoryPatchError: RepositoryPatch.RepositoryPatchError,
		};
		for (const [name, type] of Object.entries(classes)) assert.strictEqual(type.identifier, name);
	});

	it("the service keeps its key", () => {
		assert.strictEqual(Repo.Repo.key, "@effected/github/Repo");
	});

	it("the errors keep their tags and messages", () => {
		const errors = [
			GitHubError.notFound("op", "x"),
			GitHubError.decodeFailed("op", "bad"),
			GraphQL.refused("op", "no"),
			GraphQL.decodeFailed("op", "bad"),
			new Repo.InvalidRepoRefError({ input: "a" }),
			new RepositoryPatch.RepositoryPatchError({ key: "url", kind: "reserved", reason: "no" }),
		];
		assert.deepStrictEqual(
			errors.map((error) => error._tag),
			[
				"GitHubError",
				"GitHubError",
				"GitHubGraphQLError",
				"GitHubGraphQLError",
				"InvalidRepoRefError",
				"RepositoryPatchError",
			],
		);
		assert.deepStrictEqual(
			errors.slice(0, 5).map((error) => error.message),
			[
				"op failed (404): x not found",
				"op failed: bad",
				"op failed: no",
				"op failed: bad",
				'not an owner/repo slug: "a"',
			],
		);
	});

	it("a document's header refusal keeps its prefix", () => {
		assert.throws(
			() =>
				GraphQL.makeDocument({
					name: "x",
					document: "{ x }",
					response: Schema.Unknown,
					headers: { Host: "evil" },
				}),
			RangeError,
			'GraphQLDocument "x" may not set the "host" header: the client owns the credential and the request body',
		);
	});

	it.effect("Repo.parse keeps its span name", () =>
		Effect.gen(function* () {
			const names: Array<string> = [];
			const tracer = Tracer.make({
				span: (options) => {
					names.push(options.name);
					return new Tracer.NativeSpan(options);
				},
			});
			yield* Repo.parse("acme/widget").pipe(Effect.withTracer(tracer));
			assert.deepStrictEqual(names, ["effected.github.RepoRef.parse"]);
		}),
	);
});
