/**
 * Typed GitHub REST and GraphQL for Effect: a route-keyed client, one error
 * taxonomy, GitHub App auth, and one resource service per GitHub noun.
 *
 * @remarks
 * `GitHubClient.request` types both the parameters and the returned `data` from
 * the route literal. Every REST failure is a `GitHubError` whose `kind` you
 * branch on. Resource services (`GitBranch`, `GitTag`, `CheckRun`,
 * `PullRequest`, `GitHubRelease` and others) turn multi-call sequences into one
 * call, and a configuration tier writes secrets, variables, rulesets,
 * deployment environments and security settings. `GitHubApp` mints and revokes
 * installation tokens, `AuthenticatedApp` reads the app itself and its webhook
 * deliveries, and `GitHubUserAuth` runs the OAuth web flow an app uses to act
 * as a user.
 *
 * {@link IssueReferences.harvest}, {@link IssueReferences.parseClosingList} and
 * the functions beside them read GitHub's issue references (`fixes #12`) out of
 * text. They are pure: no client, no layer and no Effect to run.
 *
 * @example
 * ```ts
 * import { GitHubClient } from "@effected/github";
 * import { Effect, Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* GitHubClient.GitHubClient;
 *   const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" });
 *   return repo.default_branch;
 * });
 *
 * // GITHUB_TOKEN is read through the ambient ConfigProvider.
 * const layer = GitHubClient.layerFromConfig().pipe(Layer.provide(FetchHttpClient.layer));
 * Effect.runPromise(program.pipe(Effect.provide(layer)));
 * ```
 *
 * @packageDocumentation
 */

/** Verifying the OIDC token a GitHub Actions run mints, and the claims it carries. */
export * as ActionsOidc from "./ActionsOidc.js";
/** Where published artifacts are stored, recorded at the organization level. */
export * as ArtifactMetadata from "./ArtifactMetadata.js";
/** Signed attestation bundles stored against a repository, and what is attested about a digest. */
export * as Attestation from "./Attestation.js";
/** The GitHub App itself, its webhook deliveries and removing an installation. */
export * as AuthenticatedApp from "./AuthenticatedApp.js";
/** The git identity a bot commits as, and its sign-off trailer. */
export * as BotIdentity from "./BotIdentity.js";
/** The commit and pull request facts a changelog line credits. */
export * as ChangelogInfo from "./ChangelogInfo.js";
/** Check runs: what a job reports on a commit. */
export * as CheckRun from "./CheckRun.js";
/** CodeQL default setup, and the languages GitHub detects in a repository. */
export * as CodeScanning from "./CodeScanning.js";
/** A repository's deployment environments. */
export * as DeploymentEnvironment from "./DeploymentEnvironment.js";
/** Branch refs, through GitHub's Git Database API. */
export * as GitBranch from "./GitBranch.js";
/** Commits and trees as Git Database objects, including one call that commits files onto a branch. */
export * as GitCommit from "./GitCommit.js";
/** GitHub App authentication: installation tokens, their cache, and clients that hold them. */
export * as GitHubApp from "./GitHubApp.js";
/** The typed client every resource service runs on, for REST and GraphQL. */
export * as GitHubClient from "./GitHubClient.js";
/** Reading, listing and comparing commits, and the files a commit touched. */
export * as GitHubCommit from "./GitHubCommit.js";
/** A text file read out of a repository at a ref. */
export * as GitHubContent from "./GitHubContent.js";
/** The error every REST call fails with, the values it is read by, and the functions that build it and match on it. */
export * as GitHubError from "./GitHubError.js";
/** Issues, their labels and comments, and the issues a pull request closes. */
export * as GitHubIssue from "./GitHubIssue.js";
/** Releases and their assets. */
export * as GitHubRelease from "./GitHubRelease.js";
/** A repository's settings, topics, custom properties and visibility. */
export * as GitHubRepository from "./GitHubRepository.js";
/** The OAuth web flow an app uses to act as a user. */
export * as GitHubUserAuth from "./GitHubUserAuth.js";
/** Tag refs, and the newest version-shaped tag. */
export * as GitTag from "./GitTag.js";
/** Typed GraphQL documents, the cursor walk over a connection, and the error a GraphQL call fails with. */
export * as GraphQL from "./GraphQL.js";
/** Where installation tokens are kept between request scopes. */
export * as InstallationTokenStore from "./InstallationTokenStore.js";
/** GitHub's issue references (`fixes #12`), read out of text by pure functions. */
export * as IssueReferences from "./IssueReferences.js";
/** How a pull request is merged, in the kit's spelling and read from GitHub's. */
export * as MergeMethod from "./MergeMethod.js";
/** How far a paginated read goes. */
export * as PageOptions from "./PageOptions.js";
/** Pull requests, their merge state and auto-merge. */
export * as PullRequest from "./PullRequest.js";
/** Comments on a pull request or issue, including one kept current through a marker. */
export * as PullRequestComment from "./PullRequestComment.js";
/** The repository a program acts on, as a value and as a service. */
export * as Repo from "./Repo.js";
/** The settings `GitHubRepository.updateSettings` sends, and the two functions that build them from a draft. */
export * as RepositoryPatch from "./RepositoryPatch.js";
/** Actions, Dependabot and Codespaces secrets, encrypted before they are sent. */
export * as RepositorySecret from "./RepositorySecret.js";
/** Dependabot alerts, Dependabot security fixes and private vulnerability reporting. */
export * as RepositorySecurity from "./RepositorySecurity.js";
/** Actions variables on a repository and on its environments. */
export * as RepositoryVariable from "./RepositoryVariable.js";
/** The types a REST route literal carries: its parameters, its response and the payload it answers. */
export * as Rest from "./Rest.js";
/** How the client retries a failed request. */
export * as RetryPolicy from "./RetryPolicy.js";
/** Repository rulesets, and the rules in force on a branch. */
export * as Ruleset from "./Ruleset.js";
/** The permissions a token was granted, compared with the ones a task needs. */
export * as TokenPermissions from "./TokenPermissions.js";
/** The artifacts workflow runs uploaded, read from outside a run. */
export * as WorkflowArtifact from "./WorkflowArtifact.js";
/** Dispatching workflows and following the runs they start. */
export * as WorkflowDispatch from "./WorkflowDispatch.js";
