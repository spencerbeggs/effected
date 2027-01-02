// The keys of every converted module, and the strings an error, a span or a stored value may hold: the class
// identifiers, the service key and the tags, pinned whole.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Schema, Tracer } from "effect";
import * as CodeScanning from "../src/CodeScanning.js";
import * as DeploymentEnvironment from "../src/DeploymentEnvironment.js";
import * as GitBranch from "../src/GitBranch.js";
import * as GitCommit from "../src/GitCommit.js";
import * as GitHubCommit from "../src/GitHubCommit.js";
import * as GitHubContent from "../src/GitHubContent.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GitHubRepository from "../src/GitHubRepository.js";
import * as GitTag from "../src/GitTag.js";
import * as GraphQL from "../src/GraphQL.js";
import * as IssueReferences from "../src/IssueReferences.js";
import * as Index from "../src/index.js";
import type { PaginatingRouteNamespaces } from "../src/internal/paginatingRoutes.js";
import * as MergeMethod from "../src/MergeMethod.js";
import * as PageOptions from "../src/PageOptions.js";
import * as Repo from "../src/Repo.js";
import * as RepositoryPatch from "../src/RepositoryPatch.js";
import * as RepositorySecret from "../src/RepositorySecret.js";
import * as RepositorySecurity from "../src/RepositorySecurity.js";
import * as RepositoryVariable from "../src/RepositoryVariable.js";
import * as Rest from "../src/Rest.js";
import * as Ruleset from "../src/Ruleset.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	CodeScanning,
	DeploymentEnvironment,
	GitBranch,
	GitCommit,
	GitHubCommit,
	GitHubContent,
	GitHubError,
	GitHubRepository,
	GitTag,
	GraphQL,
	IssueReferences,
	MergeMethod,
	PageOptions,
	Repo,
	RepositoryPatch,
	RepositorySecret,
	RepositorySecurity,
	RepositoryVariable,
	Rest,
	Ruleset,
};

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

	it("CodeScanning", () => {
		assert.deepStrictEqual(keys(CodeScanning), ["CodeScanning", "layer", "layerTest", "makeTest"]);
		assertSame<
			keyof CodeScanning.Setup,
			"state" | "languages" | "query_suite" | "threat_model" | "runner_type" | "runner_label"
		>();
		assertSame<ReturnType<typeof CodeScanning.makeTest>, CodeScanning.Shape>();
	});

	it("DeploymentEnvironment", () => {
		assert.deepStrictEqual(keys(DeploymentEnvironment), ["DeploymentEnvironment", "layer", "layerTest", "makeTest"]);
		assertSame<keyof DeploymentEnvironment.Info, "name">();
		assertSame<ReturnType<typeof DeploymentEnvironment.makeTest>, DeploymentEnvironment.Shape>();
	});

	it("GitBranch", () => {
		assert.deepStrictEqual(keys(GitBranch), ["GitBranch", "layer", "layerTest", "makeTest"]);
		assertSame<GitBranch.Outcome, "created" | "reset">();
		assertSame<keyof GitBranch.CreateLinkedOptions, "issueNodeId" | "repositoryNodeId" | "name" | "sha">();
		assertSame<ReturnType<typeof GitBranch.makeTest>, GitBranch.Shape>();
	});

	it("GitCommit", () => {
		assert.deepStrictEqual(keys(GitCommit), [
			"CommitRef",
			"CreatedCommit",
			"FileChange",
			"FileContent",
			"FileDeletion",
			"FileMode",
			"GitCommit",
			"TreeEntry",
			"TreeTruncatedError",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof GitCommit.ReadTreeOptions, "recursive">();
		assertSame<keyof GitCommit.CreateTreeOptions, "changes" | "baseTree">();
		assertSame<keyof GitCommit.CreateCommitOptions, "message" | "tree" | "parents">();
		assertSame<keyof GitCommit.CommitFilesOptions, "branch" | "message" | "changes">();
		assertSame<ReturnType<typeof GitCommit.makeTest>, GitCommit.Shape>();
	});

	it("GitHubCommit", () => {
		assert.deepStrictEqual(keys(GitHubCommit), [
			"CommitComparison",
			"CommitFile",
			"CommitSummary",
			"FileStatus",
			"GitHubCommit",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof GitHubCommit.ListOptions, "ref" | "path" | "page">();
		assertSame<ReturnType<typeof GitHubCommit.makeTest>, GitHubCommit.Shape>();
	});

	it("GitHubContent", () => {
		assert.deepStrictEqual(keys(GitHubContent), ["GitHubContent", "layer", "layerTest", "makeTest"]);
		assertSame<keyof GitHubContent.GetFileOptions, "ref">();
		assertSame<ReturnType<typeof GitHubContent.makeTest>, GitHubContent.Shape>();
	});

	it("GitHubRepository", () => {
		assert.deepStrictEqual(keys(GitHubRepository), [
			"CustomPropertyValue",
			"GitHubRepository",
			"Visibility",
			"graphqlOnlySettings",
			"layer",
			"layerTest",
			"makeTest",
			"securityAnalysisStatusFields",
			"transformSecurityAndAnalysis",
		]);
		assertSame<GitHubRepository.Visibility, "public" | "private" | "internal">();
		assertSame<GitHubRepository.OwnerType, "User" | "Organization">();
		assertSame<GitHubRepository.Settings, Rest.Data<"GET /repos/{owner}/{repo}">>();
		assertSame<keyof GitHubRepository.AppliedSettings, "rest" | "graphql" | "ignored" | "unverified">();
		assertSame<keyof GitHubRepository.ApplySettingsOptions, "unknownKeys">();
		assertSame<ReturnType<typeof GitHubRepository.makeTest>, GitHubRepository.Shape>();
	});

	it("GitTag", () => {
		assert.deepStrictEqual(keys(GitTag), [
			"GitTag",
			"SemverTag",
			"TagRef",
			"layer",
			"layerTest",
			"makeTest",
			"versionFromTag",
		]);
		assertSame<keyof GitTag.ListOptions, "prefix" | "page">();
		assertSame<keyof GitTag.LatestSemverOptions, "prefix" | "includePrerelease" | "extract" | "page">();
		assertSame<GitTag.VersionFromTag, typeof GitTag.versionFromTag>();
		assertSame<ReturnType<typeof GitTag.makeTest>, GitTag.Shape>();
	});

	it("RepositorySecret", () => {
		assert.deepStrictEqual(keys(RepositorySecret), ["RepositorySecret", "layer", "layerTest", "makeTest"]);
		assertSame<keyof RepositorySecret.Info, "name">();
		assertSame<RepositorySecret.SecretScope, "actions" | "dependabot" | "codespaces">();
		assertSame<ReturnType<typeof RepositorySecret.makeTest>, RepositorySecret.Shape>();
	});

	it("RepositorySecurity", () => {
		assert.deepStrictEqual(keys(RepositorySecurity), ["RepositorySecurity", "layer", "layerTest", "makeTest"]);
		assertSame<keyof RepositorySecurity.Options, "enabled">();
		assertSame<ReturnType<typeof RepositorySecurity.makeTest>, RepositorySecurity.Shape>();
	});

	it("RepositoryVariable", () => {
		assert.deepStrictEqual(keys(RepositoryVariable), ["RepositoryVariable", "layer", "layerTest", "makeTest"]);
		assertSame<keyof RepositoryVariable.Info, "name" | "value">();
		assertSame<ReturnType<typeof RepositoryVariable.makeTest>, RepositoryVariable.Shape>();
	});

	it("Ruleset", () => {
		assert.deepStrictEqual(keys(Ruleset), [
			"BranchRulesSummary",
			"CreationRule",
			"DeletionRule",
			"MergeQueueRule",
			"NonFastForwardRule",
			"OtherBranchRule",
			"PullRequestRule",
			"RequiredDeploymentsRule",
			"RequiredLinearHistoryRule",
			"RequiredSignaturesRule",
			"RequiredStatusCheck",
			"RequiredStatusChecksRule",
			"RuleOrigin",
			"Ruleset",
			"UpdateRule",
			"layer",
			"layerTest",
			"makeTest",
			"summaryFromRules",
		]);
		assertSame<keyof Ruleset.Info, "id" | "name" | "source_type">();
		assertSame<keyof Ruleset.Payload, "name" | "target" | "enforcement" | "conditions" | "rules" | "bypass_actors">();
		assertSame<ReturnType<typeof Ruleset.summaryFromRules>, Ruleset.BranchRulesSummary>();
		assertSame<Ruleset.BranchRule["_tag"], keyof typeof ruleTags>();
		assertSame<ReturnType<typeof Ruleset.makeTest>, Ruleset.Shape>();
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
			[CodeScanning.CodeScanning, ["layer", "layerTest", "makeTest"]],
			[DeploymentEnvironment.DeploymentEnvironment, ["layer", "layerTest", "makeTest"]],
			[GitBranch.GitBranch, ["layer", "layerTest", "makeTest"]],
			[GitCommit.GitCommit, ["layer", "layerTest", "makeTest"]],
			[GitHubCommit.GitHubCommit, ["layer", "layerTest", "makeTest"]],
			[GitHubContent.GitHubContent, ["layer", "layerTest", "makeTest"]],
			[GitHubRepository.GitHubRepository, ["layer", "layerTest", "makeTest"]],
			[GitTag.GitTag, ["layer", "layerTest", "makeTest"]],
			[RepositorySecret.RepositorySecret, ["layer", "layerTest", "makeTest"]],
			[RepositorySecurity.RepositorySecurity, ["layer", "layerTest", "makeTest"]],
			[RepositoryVariable.RepositoryVariable, ["layer", "layerTest", "makeTest"]],
			[Ruleset.Ruleset, ["layer", "layerTest", "makeTest"]],
			[Ruleset.BranchRulesSummary, ["fromRules"]],
		];
		for (const [type, names] of moved) {
			assert.deepStrictEqual(
				names.filter((name) => Object.hasOwn(type, name)),
				[],
			);
		}
	});
});

// The `_tag` of each rule a branch read answers, keyed so the type check holds the list to the union.
const ruleTags = {
	CreationRule: Ruleset.CreationRule,
	UpdateRule: Ruleset.UpdateRule,
	DeletionRule: Ruleset.DeletionRule,
	RequiredLinearHistoryRule: Ruleset.RequiredLinearHistoryRule,
	MergeQueueRule: Ruleset.MergeQueueRule,
	RequiredDeploymentsRule: Ruleset.RequiredDeploymentsRule,
	RequiredSignaturesRule: Ruleset.RequiredSignaturesRule,
	PullRequestRule: Ruleset.PullRequestRule,
	RequiredStatusChecksRule: Ruleset.RequiredStatusChecksRule,
	NonFastForwardRule: Ruleset.NonFastForwardRule,
	OtherBranchRule: Ruleset.OtherBranchRule,
};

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
			CommitRef: GitCommit.CommitRef,
			CreatedCommit: GitCommit.CreatedCommit,
			FileContent: GitCommit.FileContent,
			FileDeletion: GitCommit.FileDeletion,
			TreeEntry: GitCommit.TreeEntry,
			TreeTruncatedError: GitCommit.TreeTruncatedError,
			CommitComparison: GitHubCommit.CommitComparison,
			CommitFile: GitHubCommit.CommitFile,
			CommitSummary: GitHubCommit.CommitSummary,
			CustomPropertyValue: GitHubRepository.CustomPropertyValue,
			SemverTag: GitTag.SemverTag,
			TagRef: GitTag.TagRef,
			BranchRulesSummary: Ruleset.BranchRulesSummary,
			CreationRule: Ruleset.CreationRule,
			DeletionRule: Ruleset.DeletionRule,
			MergeQueueRule: Ruleset.MergeQueueRule,
			NonFastForwardRule: Ruleset.NonFastForwardRule,
			OtherBranchRule: Ruleset.OtherBranchRule,
			PullRequestRule: Ruleset.PullRequestRule,
			RequiredDeploymentsRule: Ruleset.RequiredDeploymentsRule,
			RequiredLinearHistoryRule: Ruleset.RequiredLinearHistoryRule,
			RequiredSignaturesRule: Ruleset.RequiredSignaturesRule,
			RequiredStatusCheck: Ruleset.RequiredStatusCheck,
			RequiredStatusChecksRule: Ruleset.RequiredStatusChecksRule,
			RuleOrigin: Ruleset.RuleOrigin,
			UpdateRule: Ruleset.UpdateRule,
		};
		for (const [name, type] of Object.entries(classes)) assert.strictEqual(type.identifier, name);
	});

	it("the services keep their keys", () => {
		assert.strictEqual(Repo.Repo.key, "@effected/github/Repo");
		assert.strictEqual(CodeScanning.CodeScanning.key, "@effected/github/CodeScanning");
		assert.strictEqual(DeploymentEnvironment.DeploymentEnvironment.key, "@effected/github/DeploymentEnvironment");
		assert.strictEqual(GitBranch.GitBranch.key, "@effected/github/GitBranch");
		assert.strictEqual(GitCommit.GitCommit.key, "@effected/github/GitCommit");
		assert.strictEqual(GitHubCommit.GitHubCommit.key, "@effected/github/GitHubCommit");
		assert.strictEqual(GitHubContent.GitHubContent.key, "@effected/github/GitHubContent");
		assert.strictEqual(GitHubRepository.GitHubRepository.key, "@effected/github/GitHubRepository");
		assert.strictEqual(GitTag.GitTag.key, "@effected/github/GitTag");
		assert.strictEqual(RepositorySecret.RepositorySecret.key, "@effected/github/RepositorySecret");
		assert.strictEqual(RepositorySecurity.RepositorySecurity.key, "@effected/github/RepositorySecurity");
		assert.strictEqual(RepositoryVariable.RepositoryVariable.key, "@effected/github/RepositoryVariable");
		assert.strictEqual(Ruleset.Ruleset.key, "@effected/github/Ruleset");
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

	it("the values that are not errors keep their tags", () => {
		assert.strictEqual(new GitCommit.FileContent({ path: "a", content: "" })._tag, "FileContent");
		assert.strictEqual(new GitCommit.FileDeletion({ path: "a" })._tag, "FileDeletion");
		for (const [tag, type] of Object.entries(ruleTags)) {
			assert.strictEqual(type.fields._tag.schema.literal, tag);
		}
	});

	it("a cut-off tree keeps its tag and message", () => {
		const error = new GitCommit.TreeTruncatedError({ tree: "abc" });
		assert.strictEqual(error._tag, "TreeTruncatedError");
		assert.strictEqual(
			error.message,
			"GitHub cut off the tree of abc: it holds more entries than one response carries",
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
