// The keys of every converted module, and the strings an error, a span or a stored value may hold: the class
// identifiers, the service key and the tags, pinned whole.

import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { Redacted, Stream } from "effect";
import { Cause, Duration, Effect, Exit, Schema, Tracer } from "effect";
import * as ActionsOidc from "../src/ActionsOidc.js";
import * as ArtifactMetadata from "../src/ArtifactMetadata.js";
import * as Attestation from "../src/Attestation.js";
import * as AuthenticatedApp from "../src/AuthenticatedApp.js";
import * as BotIdentity from "../src/BotIdentity.js";
import * as ChangelogInfo from "../src/ChangelogInfo.js";
import * as CheckRun from "../src/CheckRun.js";
import * as CodeScanning from "../src/CodeScanning.js";
import * as DeploymentEnvironment from "../src/DeploymentEnvironment.js";
import * as GitBranch from "../src/GitBranch.js";
import * as GitCommit from "../src/GitCommit.js";
import * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubCommit from "../src/GitHubCommit.js";
import * as GitHubContent from "../src/GitHubContent.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GitHubIssue from "../src/GitHubIssue.js";
import * as GitHubRelease from "../src/GitHubRelease.js";
import * as GitHubRepository from "../src/GitHubRepository.js";
import * as GitHubUserAuth from "../src/GitHubUserAuth.js";
import * as GitTag from "../src/GitTag.js";
import * as GraphQL from "../src/GraphQL.js";
import * as InstallationTokenStore from "../src/InstallationTokenStore.js";
import * as IssueReferences from "../src/IssueReferences.js";
import * as Index from "../src/index.js";
import type { PaginatingRouteNamespaces } from "../src/internal/paginatingRoutes.js";
import * as MergeMethod from "../src/MergeMethod.js";
import * as PageOptions from "../src/PageOptions.js";
import * as PullRequest from "../src/PullRequest.js";
import * as PullRequestComment from "../src/PullRequestComment.js";
import * as Repo from "../src/Repo.js";
import * as RepositoryPatch from "../src/RepositoryPatch.js";
import * as RepositorySecret from "../src/RepositorySecret.js";
import * as RepositorySecurity from "../src/RepositorySecurity.js";
import * as RepositoryVariable from "../src/RepositoryVariable.js";
import * as Rest from "../src/Rest.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import * as Ruleset from "../src/Ruleset.js";
import * as TokenPermissions from "../src/TokenPermissions.js";
import * as GitHubFixtures from "../src/testing/GitHubFixtures.js";
import * as TestArtifactServer from "../src/testing/TestArtifactServer.js";
import * as Testing from "../src/testing.js";
import * as WorkflowArtifact from "../src/WorkflowArtifact.js";
import * as WorkflowDispatch from "../src/WorkflowDispatch.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const modules = {
	ActionsOidc,
	BotIdentity,
	CheckRun,
	GitHubApp,
	GitHubClient,
	RetryPolicy,
	TokenPermissions,
	ArtifactMetadata,
	Attestation,
	AuthenticatedApp,
	ChangelogInfo,
	GitHubIssue,
	GitHubRelease,
	GitHubUserAuth,
	InstallationTokenStore,
	PullRequest,
	PullRequestComment,
	WorkflowArtifact,
	WorkflowDispatch,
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
	it("lists each of the 39 modules as its namespace, and nothing else", () => {
		assert.lengthOf(Object.keys(modules), 39);
		assert.deepStrictEqual(keys(Index), keys(modules));
		const listed = new Map<string, unknown>(Object.entries(Index));
		for (const [name, module] of Object.entries(modules)) assert.strictEqual(listed.get(name), module, name);
	});

	it("names no test client, which ./testing alone publishes", () => {
		for (const name of keys(Testing)) assert.notProperty(Index, name);
		for (const name of ["layerFixture", "GitHubFixtures", "RawFailure"]) {
			assert.notProperty(GitHubClient, name);
			assert.isFalse(Object.hasOwn(GitHubClient.GitHubClient, name), name);
		}
	});

	it("gives one GitHubError class, whichever way it is reached", () => {
		const recorded = GitHubError.notFound("op", "x");
		assert.strictEqual(Index.GitHubError.GitHubError, GitHubError.GitHubError);
		assert.instanceOf(recorded, Index.GitHubError.GitHubError);
	});
});

describe("the testing entry", () => {
	it("lists its two modules and nothing else", () => {
		assert.deepStrictEqual(keys(Testing), ["GitHubFixtures", "TestArtifactServer"]);
		assert.strictEqual(Testing.GitHubFixtures, GitHubFixtures);
		assert.strictEqual(Testing.TestArtifactServer, TestArtifactServer);
	});

	it("GitHubFixtures", () => {
		assert.deepStrictEqual(keys(GitHubFixtures), ["GitHubFixtures", "RawFailure", "layer", "makeRawFailure"]);
		assertSame<Parameters<typeof GitHubFixtures.layer>[0], GitHubFixtures.GitHubFixtures>();
		assertSame<GitHubFixtures.RecordedCall["kind"], "request" | "requestDecoded" | "paginate" | "graphql">();
		assert.instanceOf(GitHubFixtures.makeRawFailure({ status: 404 }), GitHubFixtures.RawFailure);
		// @ts-expect-error the constructor is closed: a table is written as an object literal
		assert.isObject(new GitHubFixtures.GitHubFixtures());
		assert.isFalse(Object.hasOwn(GitHubFixtures.GitHubFixtures, "failure"));
	});

	it("TestArtifactServer", () => {
		assert.deepStrictEqual(keys(TestArtifactServer), ["TestArtifactServer", "make"]);
		assertSame<Parameters<typeof TestArtifactServer.make>[0], TestArtifactServer.Options>();
		assertSame<keyof TestArtifactServer.Options, "artifacts" | "baseUrl">();
		assertSame<keyof TestArtifactServer.TestArtifactRequest, "host" | "artifactId" | "url" | "headers">();
		assert.instanceOf(TestArtifactServer.make({ artifacts: {} }), TestArtifactServer.TestArtifactServer);
		assert.isFalse(Object.hasOwn(TestArtifactServer.TestArtifactServer, "make"));
	});
});

describe("the module surfaces", () => {
	it("ActionsOidc", () => {
		assert.deepStrictEqual(keys(ActionsOidc), ["Claims", "ClaimsFromWire", "ISSUER", "testClaims", "verify"]);
		assert.strictEqual(ActionsOidc.ISSUER, "https://token.actions.githubusercontent.com");
		assertSame<typeof ActionsOidc.ISSUER, "https://token.actions.githubusercontent.com">();
		assertSame<keyof ActionsOidc.VerifyOptions, "audience" | "clockTolerance">();
		assertSame<Effect.Success<ReturnType<typeof ActionsOidc.verify>>, ActionsOidc.Claims>();
	});

	it("BotIdentity", () => {
		assert.deepStrictEqual(keys(BotIdentity), ["BotIdentity", "fromApp", "githubActions"]);
		assert.instanceOf(BotIdentity.githubActions, BotIdentity.BotIdentity);
		assertSame<ReturnType<typeof BotIdentity.fromApp>, BotIdentity.BotIdentity>();
	});

	it("CheckRun", () => {
		assert.deepStrictEqual(keys(CheckRun), [
			"Action",
			"Actions",
			"Annotation",
			"AnnotationLevel",
			"CheckRun",
			"CheckRunRef",
			"Conclusion",
			"LIMIT_BYTES",
			"MAX_ANNOTATIONS",
			"Output",
			"ReportedConclusion",
			"ReportedOutput",
			"Status",
			"TRUNCATION_NOTICE",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assert.strictEqual(CheckRun.LIMIT_BYTES, 65_535);
		assert.strictEqual(CheckRun.MAX_ANNOTATIONS, 50);
		assert.strictEqual(CheckRun.TRUNCATION_NOTICE, "\n\n_…truncated (exceeded GitHub's 65535-byte check limit)._");
		assertSame<CheckRun.Actions, typeof CheckRun.Actions.Type>();
		assertSame<Parameters<CheckRun.Conclude>[2], CheckRun.CompleteOptions | undefined>();
		assertSame<Parameters<CheckRun.Shape["create"]>[2], CheckRun.CreateOptions | undefined>();
		assertSame<Parameters<CheckRun.Shape["update"]>[2], CheckRun.UpdateOptions | undefined>();
		assertSame<Parameters<CheckRun.Shape["list"]>[1], CheckRun.ListOptions | undefined>();
		assertSame<Effect.Success<ReturnType<CheckRun.Shape["updateIfOpen"]>>, CheckRun.GuardedUpdate>();
		assertSame<ReturnType<typeof CheckRun.makeTest>, CheckRun.Shape>();
	});

	it("GitHubApp", () => {
		assert.deepStrictEqual(keys(GitHubApp), [
			"BotUser",
			"GitHubApp",
			"GitHubAppError",
			"Identity",
			"Installation",
			"InstallationToken",
			"cachedToken",
			"layer",
			"layerAppClient",
			"layerCachedClient",
			"layerClient",
			"layerTest",
			"layerWith",
			"makeTest",
		]);
		assertSame<keyof GitHubApp.Options, "baseUrl" | "userAgent" | "retry" | "apiVersion">();
		assertSame<GitHubApp.Credentials["privateKey"], Redacted.Redacted<string>>();
		assertSame<Parameters<typeof GitHubApp.layerAppClient>[0], GitHubApp.Credentials>();
		assertSame<Parameters<typeof GitHubApp.layerClient>[0], GitHubApp.TokenRequest>();
		assertSame<Parameters<typeof GitHubApp.layerCachedClient>[0], GitHubApp.CachedTokenRequest>();
		assertSame<Effect.Success<ReturnType<typeof GitHubApp.cachedToken>>, GitHubApp.CachedToken>();
		assertSame<keyof GitHubApp.BotUserRequest, "slug" | "installationToken">();
		assertSame<ReturnType<typeof GitHubApp.makeTest>, GitHubApp.Shape>();
	});

	it("GitHubClient", () => {
		assert.deepStrictEqual(keys(GitHubClient), [
			"GitHubClient",
			"RateLimitSnapshot",
			"layerFromConfig",
			"layerFromToken",
			"layerTest",
			"makeTest",
		]);
		assertSame<Parameters<typeof GitHubClient.layerFromToken>[0], GitHubClient.Options>();
		assertSame<ReturnType<typeof GitHubClient.makeTest>, GitHubClient.Shape>();
	});

	it("RetryPolicy", () => {
		assert.deepStrictEqual(keys(RetryPolicy), ["RetryPolicy", "none", "standard"]);
		assert.strictEqual(RetryPolicy.standard.maxRetries, 4);
		assert.strictEqual(RetryPolicy.none.maxRetries, 0);
		assertSame<keyof RetryPolicy.RetryableFailure, "retryable" | "retryAfterMillis">();
	});

	it("TokenPermissions", () => {
		assert.deepStrictEqual(keys(TokenPermissions), [
			"ExtraPermission",
			"PermissionGap",
			"PermissionLevel",
			"PermissionResult",
			"TokenPermissionError",
			"TokenPermissions",
			"fromGitHub",
		]);
		assertSame<TokenPermissions.PermissionLevel, "read" | "write" | "admin">();
		assertSame<ReturnType<typeof TokenPermissions.fromGitHub>, TokenPermissions.TokenPermissions>();
	});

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
			"errorDecodeFailed",
			"errorFromThrowable",
			"errorRefused",
			"makeDocument",
			"paginateConnection",
			"paginateConnectionStream",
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
		assert.deepStrictEqual(keys(PageOptions), ["PageOptions", "all", "failOnConflict", "first"]);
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
		assert.deepStrictEqual(GitCommit.FileMode.literals, ["100644", "100755", "120000"]);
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
		assert.deepStrictEqual(GitHubCommit.FileStatus.literals, [
			"added",
			"removed",
			"modified",
			"renamed",
			"copied",
			"changed",
			"unchanged",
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
		assert.deepStrictEqual(
			[...GitHubRepository.securityAnalysisStatusFields],
			[
				"advanced_security",
				"code_security",
				"secret_scanning",
				"secret_scanning_push_protection",
				"secret_scanning_ai_detection",
				"secret_scanning_non_provider_patterns",
				"secret_scanning_delegated_alert_dismissal",
				"secret_scanning_delegated_bypass",
				"dependabot_security_updates",
			],
		);
		assert.deepStrictEqual(GitHubRepository.graphqlOnlySettings, {
			has_sponsorships: "hasSponsorshipsEnabled",
			has_pull_requests: "hasPullRequestsEnabled",
			has_discussions: "hasDiscussionsEnabled",
		});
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
		assertSame<keyof Ruleset.BypassActor, "actor_id" | "actor_type" | "bypass_mode">();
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

	it("ArtifactMetadata", () => {
		assert.deepStrictEqual(keys(ArtifactMetadata), [
			"ArtifactMetadata",
			"StorageRecordInput",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<ReturnType<typeof ArtifactMetadata.makeTest>, ArtifactMetadata.Shape>();
	});

	it("Attestation", () => {
		assert.deepStrictEqual(keys(Attestation), [
			"Attestation",
			"AttestationRecord",
			"ListEntry",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof Attestation.ListForSubjectOptions, "predicateType">();
		assertSame<ReturnType<typeof Attestation.makeTest>, Attestation.Shape>();
	});

	it("AuthenticatedApp", () => {
		assert.deepStrictEqual(keys(AuthenticatedApp), [
			"AppInfo",
			"AuthenticatedApp",
			"DeliveryAttempt",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof AuthenticatedApp.DeliveriesOptions, "status" | "page">();
		assertSame<ReturnType<typeof AuthenticatedApp.makeTest>, AuthenticatedApp.Shape>();
	});

	it("ChangelogInfo", () => {
		assert.deepStrictEqual(keys(ChangelogInfo), [
			"ChangelogInfo",
			"CommitChangelogInfo",
			"InvalidChangelogRefError",
			"PullRequestChangelogInfo",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<ReturnType<typeof ChangelogInfo.makeTest>, ChangelogInfo.Shape>();
	});

	it("GitHubIssue", () => {
		assert.deepStrictEqual(keys(GitHubIssue), [
			"CommentOnceResult",
			"GitHubIssue",
			"Info",
			"Label",
			"Linked",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof GitHubIssue.ListOptions, "state" | "labels" | "page">();
		assertSame<ReturnType<typeof GitHubIssue.makeTest>, GitHubIssue.Shape>();
	});

	it("GitHubRelease", () => {
		assert.deepStrictEqual(keys(GitHubRelease), ["Asset", "GitHubRelease", "Info", "layer", "layerTest", "makeTest"]);
		assertSame<
			keyof GitHubRelease.CreateOptions,
			"tag" | "name" | "body" | "draft" | "prerelease" | "generateReleaseNotes"
		>();
		assertSame<keyof GitHubRelease.ListOptions, "page">();
		assertSame<keyof GitHubRelease.Patch, "name" | "body" | "draft" | "prerelease">();
		assertSame<keyof GitHubRelease.AssetInput, "name" | "data" | "contentType" | "label">();
		assertSame<ReturnType<typeof GitHubRelease.makeTest>, GitHubRelease.Shape>();
	});

	it("GitHubUserAuth", () => {
		assert.deepStrictEqual(keys(GitHubUserAuth), [
			"ExpiringTokens",
			"GitHubUserAuth",
			"GitHubUserAuthFinalError",
			"GitHubUserAuthTemporaryError",
			"NonExpiringTokens",
			"Operation",
			"Tokens",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<GitHubUserAuth.Operation, "exchange" | "refresh" | "revokeGrant">();
		assertSame<GitHubUserAuth.Tokens, GitHubUserAuth.ExpiringTokens | GitHubUserAuth.NonExpiringTokens>();
		assertSame<
			GitHubUserAuth.GitHubUserAuthError,
			GitHubUserAuth.GitHubUserAuthFinalError | GitHubUserAuth.GitHubUserAuthTemporaryError
		>();
		assertSame<
			keyof GitHubUserAuth.Options,
			"clientId" | "clientSecret" | "tokenUrl" | "apiUrl" | "apiVersion" | "userAgent" | "timeout"
		>();
		assertSame<NonNullable<GitHubUserAuth.Options["timeout"]>, Duration.Input>();
		assertSame<keyof GitHubUserAuth.ExchangeRequest, "code" | "codeVerifier" | "redirectUri">();
		assertSame<keyof GitHubUserAuth.RefreshRequest, "refreshToken">();
		assertSame<keyof GitHubUserAuth.RevokeRequest, "accessToken">();
		assertSame<ReturnType<typeof GitHubUserAuth.makeTest>, GitHubUserAuth.Shape>();
	});

	it("InstallationTokenStore", () => {
		assert.deepStrictEqual(keys(InstallationTokenStore), [
			"InstallationTokenStore",
			"layerMemory",
			"layerTest",
			"makeTest",
		]);
		assertSame<ReturnType<typeof InstallationTokenStore.makeTest>, InstallationTokenStore.Shape>();
	});

	it("PullRequest", () => {
		assert.deepStrictEqual(keys(PullRequest), [
			"AutoMergeRequest",
			"HeadRepo",
			"Info",
			"MergeQueueEntry",
			"MergeQueueEntryState",
			"MergeState",
			"MergeStateStatus",
			"PullRequest",
			"ReviewDecision",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof PullRequest.CreateOptions, "title" | "head" | "base" | "body" | "draft">();
		assertSame<keyof PullRequest.UpsertOptions, "title" | "head" | "base" | "body" | "draft">();
		assertSame<keyof PullRequest.UpdateOptions, "mergeCommits">();
		assertSame<keyof PullRequest.MergeOptions, "method" | "commitTitle" | "commitMessage">();
		assertSame<keyof PullRequest.Patch, "title" | "body" | "state" | "base">();
		assertSame<keyof PullRequest.GetOptions, "mergeCommits">();
		assertSame<keyof PullRequest.ListOptions, "head" | "base" | "state" | "page" | "mergeCommits">();
		assertSame<keyof PullRequest.ListAssociatedWithCommitOptions, "page" | "mergeCommits">();
		assertSame<keyof PullRequest.ListMergeStatesOptions, "head" | "base" | "page">();
		assertSame<keyof PullRequest.WithMergeState, "pullRequest" | "mergeState">();
		assertSame<keyof PullRequest.Upserted, "pullRequest" | "created">();
		assertSame<ReturnType<typeof PullRequest.makeTest>, PullRequest.Shape>();
	});

	it("PullRequestComment", () => {
		assert.deepStrictEqual(keys(PullRequestComment), [
			"CommentMarker",
			"CommentRecord",
			"PullRequestComment",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<ReturnType<typeof PullRequestComment.makeTest>, PullRequestComment.Shape>();
	});

	it("WorkflowArtifact", () => {
		assert.deepStrictEqual(keys(WorkflowArtifact), [
			"ArtifactGoneError",
			"WorkflowArtifact",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof WorkflowArtifact.Options, "maxBytes">();
		assertSame<ReturnType<typeof WorkflowArtifact.makeTest>, WorkflowArtifact.Shape>();
	});

	it("WorkflowDispatch", () => {
		assert.deepStrictEqual(keys(WorkflowDispatch), [
			"DispatchedRun",
			"RunTimeoutError",
			"WorkflowDispatch",
			"WorkflowRunStatus",
			"layer",
			"layerTest",
			"makeTest",
		]);
		assertSame<keyof WorkflowDispatch.WorkflowInfo, "id" | "name" | "path" | "state">();
		assertSame<keyof WorkflowDispatch.PollOptions, "interval" | "timeout">();
		assertSame<keyof WorkflowDispatch.RerunOptions, "fromAttempt">();
		assertSame<keyof WorkflowDispatch.DispatchAndWaitOptions, "inputs" | "poll">();
		assertSame<ReturnType<typeof WorkflowDispatch.makeTest>, WorkflowDispatch.Shape>();
	});

	it("AuthenticatedApp.deliveries answers a stream of attempts", () => {
		assertSame<
			ReturnType<AuthenticatedApp.Shape["deliveries"]>,
			Stream.Stream<AuthenticatedApp.DeliveryAttempt, GitHubError.GitHubError>
		>();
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
			[BotIdentity.BotIdentity, ["forApp", "fromApp", "githubActions"]],
			[CheckRun.CheckRun, ["layer", "layerTest", "makeTest"]],
			[CheckRun.Output, ["LIMIT_BYTES", "MAX_ANNOTATIONS", "NOTICE"]],
			[
				GitHubApp.GitHubApp,
				[
					"appClientLayer",
					"cachedClientLayer",
					"cachedToken",
					"clientLayer",
					"layer",
					"layerTest",
					"layerWith",
					"makeTest",
				],
			],
			[GitHubApp.GitHubAppError, ["of"]],
			[GitHubClient.GitHubClient, ["layerFixture", "layerFromConfig", "layerFromToken", "layerTest", "makeTest"]],
			[RetryPolicy.RetryPolicy, ["default", "none", "standard"]],
			[TokenPermissions.TokenPermissions, ["fromGitHub"]],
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
			[ArtifactMetadata.ArtifactMetadata, ["layer", "layerTest", "makeTest"]],
			[Attestation.Attestation, ["layer", "layerTest", "makeTest"]],
			[AuthenticatedApp.AuthenticatedApp, ["layer", "layerTest", "makeTest"]],
			[ChangelogInfo.ChangelogInfo, ["layer", "layerTest", "makeTest"]],
			[GitHubIssue.GitHubIssue, ["layer", "layerTest", "makeTest"]],
			[GitHubRelease.GitHubRelease, ["layer", "layerTest", "makeTest"]],
			[GitHubUserAuth.GitHubUserAuth, ["layer", "layerTest", "makeTest"]],
			[PullRequest.PullRequest, ["layer", "layerTest", "makeTest"]],
			[PullRequestComment.PullRequestComment, ["layer", "layerTest", "makeTest"]],
			[WorkflowArtifact.WorkflowArtifact, ["layer", "layerTest", "makeTest"]],
			[WorkflowDispatch.WorkflowDispatch, ["layer", "layerTest", "makeTest"]],
			[InstallationTokenStore.InstallationTokenStore, ["layerMemory", "layerTest", "makeTest"]],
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
			AppInfo: AuthenticatedApp.AppInfo,
			DeliveryAttempt: AuthenticatedApp.DeliveryAttempt,
			AttestationRecord: Attestation.AttestationRecord,
			AttestationListEntry: Attestation.ListEntry,
			StorageRecordInput: ArtifactMetadata.StorageRecordInput,
			InvalidChangelogRefError: ChangelogInfo.InvalidChangelogRefError,
			CommitChangelogInfo: ChangelogInfo.CommitChangelogInfo,
			PullRequestChangelogInfo: ChangelogInfo.PullRequestChangelogInfo,
			ArtifactGoneError: WorkflowArtifact.ArtifactGoneError,
			CommentOnceResult: GitHubIssue.CommentOnceResult,
			IssueInfo: GitHubIssue.Info,
			LabelInfo: GitHubIssue.Label,
			LinkedIssue: GitHubIssue.Linked,
			ReleaseInfo: GitHubRelease.Info,
			ReleaseAsset: GitHubRelease.Asset,
			ExpiringUserTokens: GitHubUserAuth.ExpiringTokens,
			NonExpiringUserTokens: GitHubUserAuth.NonExpiringTokens,
			GitHubUserAuthFinalError: GitHubUserAuth.GitHubUserAuthFinalError,
			GitHubUserAuthTemporaryError: GitHubUserAuth.GitHubUserAuthTemporaryError,
			PullRequestHeadRepo: PullRequest.HeadRepo,
			PullRequestInfo: PullRequest.Info,
			AutoMergeRequest: PullRequest.AutoMergeRequest,
			MergeQueueEntry: PullRequest.MergeQueueEntry,
			PullRequestMergeState: PullRequest.MergeState,
			CommentMarker: PullRequestComment.CommentMarker,
			CommentRecord: PullRequestComment.CommentRecord,
			RunTimeoutError: WorkflowDispatch.RunTimeoutError,
			WorkflowRunStatus: WorkflowDispatch.WorkflowRunStatus,
			DispatchedRun: WorkflowDispatch.DispatchedRun,
			ActionsOidcClaims: ActionsOidc.Claims,
			BotIdentity: BotIdentity.BotIdentity,
			Annotation: CheckRun.Annotation,
			CheckRunAction: CheckRun.Action,
			CheckRunOutput: CheckRun.Output,
			CheckRunRef: CheckRun.CheckRunRef,
			ReportedCheckRunOutput: CheckRun.ReportedOutput,
			AppIdentity: GitHubApp.Identity,
			BotUser: GitHubApp.BotUser,
			GitHubAppError: GitHubApp.GitHubAppError,
			Installation: GitHubApp.Installation,
			InstallationToken: GitHubApp.InstallationToken,
			RateLimitSnapshot: GitHubClient.RateLimitSnapshot,
			RetryPolicy: RetryPolicy.RetryPolicy,
			ExtraPermission: TokenPermissions.ExtraPermission,
			PermissionGap: TokenPermissions.PermissionGap,
			PermissionResult: TokenPermissions.PermissionResult,
			TokenPermissionError: TokenPermissions.TokenPermissionError,
			TokenPermissions: TokenPermissions.TokenPermissions,
		};
		for (const [name, type] of Object.entries(classes)) assert.strictEqual(type.identifier, name);
	});

	it("the services keep their keys", () => {
		assert.strictEqual(Repo.Repo.key, "@effected/github/Repo");
		assert.strictEqual(CheckRun.CheckRun.key, "@effected/github/CheckRun");
		assert.strictEqual(GitHubApp.GitHubApp.key, "@effected/github/GitHubApp");
		assert.strictEqual(GitHubClient.GitHubClient.key, "@effected/github/GitHubClient");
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
		assert.strictEqual(ArtifactMetadata.ArtifactMetadata.key, "@effected/github/ArtifactMetadata");
		assert.strictEqual(Attestation.Attestation.key, "@effected/github/Attestation");
		assert.strictEqual(AuthenticatedApp.AuthenticatedApp.key, "@effected/github/AuthenticatedApp");
		assert.strictEqual(ChangelogInfo.ChangelogInfo.key, "@effected/github/ChangelogInfo");
		assert.strictEqual(GitHubIssue.GitHubIssue.key, "@effected/github/GitHubIssue");
		assert.strictEqual(GitHubRelease.GitHubRelease.key, "@effected/github/GitHubRelease");
		assert.strictEqual(GitHubUserAuth.GitHubUserAuth.key, "@effected/github/GitHubUserAuth");
		assert.strictEqual(InstallationTokenStore.InstallationTokenStore.key, "@effected/github/InstallationTokenStore");
		assert.strictEqual(PullRequest.PullRequest.key, "@effected/github/PullRequest");
		assert.strictEqual(PullRequestComment.PullRequestComment.key, "@effected/github/PullRequestComment");
		assert.strictEqual(WorkflowArtifact.WorkflowArtifact.key, "@effected/github/WorkflowArtifact");
		assert.strictEqual(WorkflowDispatch.WorkflowDispatch.key, "@effected/github/WorkflowDispatch");
	});

	it("the errors keep their tags and messages", () => {
		const errors = [
			GitHubError.notFound("op", "x"),
			GitHubError.decodeFailed("op", "bad"),
			GraphQL.errorRefused("op", "no"),
			GraphQL.errorDecodeFailed("op", "bad"),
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

	it("the errors of the run, sign-in and changelog modules keep their tags and messages", () => {
		const errors = [
			new ChangelogInfo.InvalidChangelogRefError({ ref: "pull", input: "0" }),
			new WorkflowArtifact.ArtifactGoneError({ artifactId: 7 }),
			new WorkflowDispatch.RunTimeoutError({ workflow: "ci.yml", ref: "main", timeout: Duration.seconds(5) }),
			new GitHubUserAuth.GitHubUserAuthFinalError({
				operation: "refresh",
				remedy: "reconnect",
				code: "bad_refresh_token",
				status: 200,
			}),
			new GitHubUserAuth.GitHubUserAuthTemporaryError({ operation: "exchange", kind: "timeout" }),
		];
		assert.deepStrictEqual(
			errors.map((error) => [error._tag, error.message]),
			[
				["InvalidChangelogRefError", "not a positive pull request number: 0"],
				["ArtifactGoneError", "artifact 7 has expired or was deleted"],
				["RunTimeoutError", "workflow ci.yml was not seen to finish within 5s"],
				[
					"GitHubUserAuthFinalError",
					"GitHub user auth refresh refused (bad_refresh_token, HTTP 200) — the user must authorize again",
				],
				["GitHubUserAuthTemporaryError", "GitHub user auth exchange failed temporarily: GitHub did not answer in time"],
			],
		);
	});

	it("the App and permission errors keep their tags and messages", () => {
		const gap = TokenPermissions.PermissionGap.make({ permission: "contents", required: "write" });
		const errors = [
			new GitHubApp.GitHubAppError({ kind: "token", reason: "no" }),
			new TokenPermissions.TokenPermissionError({
				kind: "insufficient",
				result: TokenPermissions.PermissionResult.make({ missing: [gap], extra: [] }),
			}),
		];
		assert.deepStrictEqual(
			errors.map((error) => [error._tag, error.message]),
			[
				["GitHubAppError", "GitHub App token failed: no"],
				["TokenPermissionError", "token is missing contents:write"],
			],
		);
	});

	it.effect("the fixture client names itself when a document has no fixture", () =>
		Effect.gen(function* () {
			const document = GraphQL.makeDocument({ name: "viewer", document: "{ viewer }", response: Schema.Unknown });
			const exit = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(document, {})).pipe(
				Effect.provide(GitHubFixtures.layer({})),
				Effect.exit,
			);
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isSuccess(exit)) return;
			const defect = Cause.squash(exit.cause);
			assert.instanceOf(defect, Error);
			assert.strictEqual(defect.message, "GitHubFixtures.layer: no graphql fixture for viewer");
		}),
	);

	it("the user token variants keep their discriminants", () => {
		assert.strictEqual(GitHubUserAuth.ExpiringTokens.fields.expiry.schema.literal, "expiring");
		assert.strictEqual(GitHubUserAuth.NonExpiringTokens.fields.expiry.schema.literal, "non-expiring");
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
