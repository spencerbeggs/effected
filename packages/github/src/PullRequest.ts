import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import type { CommitFile } from "./GitHubCommit.js";
import * as GitHubError from "./GitHubError.js";
import * as GraphQL from "./GraphQL.js";
import { filesOf } from "./internal/commitFile.js";
import { GRAPHQL_CONCURRENCY } from "./internal/graphqlConcurrency.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import * as MergeMethod from "./MergeMethod.js";
import { PageOptions } from "./PageOptions.js";
import { Repo } from "./Repo.js";

/**
 * The repository a pull request's head branch lives in.
 *
 * @remarks
 * `fork` answers "is the head somewhere other than the base repository?", not
 * GitHub's `repository.fork`. It is `true` exactly when the head repository's
 * id differs from the base repository's, which is GraphQL's
 * `isCrossRepository`. GitHub's own flag says only that a repository was
 * forked from another one, so it is `true` for a pull request opened inside a
 * fork from one of that fork's own branches, and `false` for a pull request
 * from an upstream repository into its fork. Neither of those is what a caller
 * deciding "is this head branch mine?" is asking.
 *
 * @public
 */
export class PullRequestHeadRepo extends Schema.Class<PullRequestHeadRepo>("PullRequestHeadRepo")({
	/** The login of the account that owns the head repository. */
	owner: Schema.String,
	/** The head repository's name, without the owner. */
	name: Schema.String,
	/** `true` when the head repository is not the base repository. */
	fork: Schema.Boolean,
}) {}

/**
 * A pull request, projected to what callers read.
 *
 * @remarks
 * This is the **domain** shape, and the only pull-request type this package
 * exports. It flattens GitHub's nested `head`/`base` objects to
 * `head`/`headSha` and `base`/`baseSha`, and spells the link `url`. If you are
 * writing a test double or a fixture, this is the type you build.
 *
 * @public
 */
export class PullRequestInfo extends Schema.Class<PullRequestInfo>("PullRequestInfo")({
	/** The number in `#123`. */
	number: Schema.Int,
	/** The GraphQL node id, which the auto-merge mutations need. */
	nodeId: Schema.String,
	/** The web URL. */
	url: Schema.String,
	title: Schema.String,
	state: Schema.Literals(["open", "closed"]),
	/** The source branch name. */
	head: Schema.String,
	/** The sha the source branch pointed at when GitHub answered. */
	headSha: Schema.String,
	/** The target branch name. */
	base: Schema.String,
	/** The sha the target branch pointed at when GitHub answered — the commit the pull request branches from. */
	baseSha: Schema.String,
	draft: Schema.Boolean,
	merged: Schema.Boolean,
	/**
	 * When it merged, if it did.
	 *
	 * @remarks
	 * An `Option`, not an optional field. Whether a pull request has merged is a
	 * fact GitHub always reports, so modelling it as "maybe absent" would be
	 * modelling a gap in our fixtures rather than a gap in the domain.
	 */
	mergedAt: Schema.Option(Schema.DateTimeUtcFromString),
	/** The description, when GitHub sent one. */
	body: Schema.optionalKey(Schema.String),
	/**
	 * The sha of the commit the merge produced; absent until the pull request
	 * has merged.
	 *
	 * @remarks
	 * The REST pull request object no longer carries `merge_commit_sha` under
	 * the api-version this package pins, so **every read leaves it absent unless
	 * asked.** `get`, `update`, `list` and `listAssociatedWithCommit` fill it
	 * from GraphQL's `PullRequest.mergeCommit.oid` only when called with
	 * `mergeCommits: true`, and only with that option can they fail with
	 * `GitHubGraphQLError`. A merged single read then costs one extra GraphQL
	 * round trip and a list one per 100 merged pull requests; an open or
	 * closed-unmerged pull request costs nothing. `create` and `upsert` never
	 * fill it.
	 *
	 * When the REST response does carry the field (a client pinned to an older
	 * api-version), it is used for a merged pull request with or without the
	 * option, and the GraphQL read is skipped.
	 *
	 * It is never the speculative test-merge commit GitHub computes for an open
	 * pull request, so `mergeCommitSha === sha` means "this commit is what the
	 * pull request merged as".
	 */
	mergeCommitSha: Schema.optionalKey(Schema.String),
	/**
	 * The repository the head branch lives in; none when that repository has
	 * been deleted.
	 *
	 * @remarks
	 * Every read and write that answers a pull request reports it, at no extra
	 * request. GitHub answers `head.repo: null` once a fork is deleted, and the
	 * pull request outlives it, so none is a real state and not a gap: treat it
	 * as "not the base repository".
	 *
	 * `head` alone is a branch name and says nothing about where the branch
	 * lives; check {@link PullRequestHeadRepo.fork} before treating a head as a
	 * branch of the current repository.
	 *
	 * The constructor defaults it to none, so a test double that omits it reads
	 * as a pull request whose head repository is gone. A double standing in for
	 * a same-repository pull request must pass it.
	 */
	headRepo: Schema.Option(PullRequestHeadRepo).pipe(Schema.withConstructorDefault(Effect.succeed(Option.none()))),
	/**
	 * The login of the account that opened the pull request; none when GitHub
	 * reports no user, as it does for a deleted account (the "ghost" author).
	 *
	 * @remarks
	 * Reported by every read and write that answers a pull request. The
	 * constructor defaults it to none.
	 */
	author: Schema.Option(Schema.String).pipe(Schema.withConstructorDefault(Effect.succeed(Option.none()))),
	/**
	 * How many commits the pull request holds; absent when the endpoint that
	 * answered does not report it.
	 *
	 * @remarks
	 * Present from the single-pull-request answers: `get`, `create`, `update`
	 * and so `upsert`. **Absent from every list read**: `list`,
	 * `listAssociatedWithCommit` and `listMergeStates` are answered by GitHub's
	 * list shape, which carries no count, and no extra request is made to fill
	 * it. Read the pull request with `get` when the count matters.
	 */
	commits: Schema.optionalKey(Schema.Int),
}) {}

/**
 * GitHub's `PullRequestReviewDecision`: what the required reviews say.
 *
 * @public
 */
export const ReviewDecision = Schema.Literals(["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED"]);

/**
 * GitHub's `MergeStateStatus`: whether the pull request can merge now, and if
 * not, why.
 *
 * @remarks
 * `BLOCKED` means a requirement is unmet (a review, a check, a rule);
 * `BEHIND` means the head is out of date with the base; `DIRTY` means the
 * merge has conflicts; `UNSTABLE` means it can merge with non-passing checks;
 * `HAS_HOOKS` means it can merge once pre-receive hooks pass; `CLEAN` means
 * it can merge; `UNKNOWN` means GitHub has not computed it yet, which is also
 * what a merged or closed pull request reports. `DRAFT` is deprecated by
 * GitHub but still in its enum.
 *
 * @public
 */
export const MergeStateStatus = Schema.Literals([
	"BEHIND",
	"BLOCKED",
	"CLEAN",
	"DIRTY",
	"DRAFT",
	"HAS_HOOKS",
	"UNKNOWN",
	"UNSTABLE",
]);

/**
 * GitHub's `MergeQueueEntryState`: where a queued pull request stands.
 *
 * @public
 */
export const MergeQueueEntryState = Schema.Literals([
	"AWAITING_CHECKS",
	"LOCKED",
	"MERGEABLE",
	"QUEUED",
	"UNMERGEABLE",
]);

/**
 * Auto-merge, as enabled on a pull request.
 *
 * @public
 */
export class AutoMergeRequest extends Schema.Class<AutoMergeRequest>("AutoMergeRequest")({
	/**
	 * How the pull request will merge, decoded from GitHub's capitals into the
	 * kit's lowercase {@link MergeMethod.(MergeMethod:type)}, so it goes straight into
	 * {@link PullRequestShape.setAutoMerge}.
	 */
	mergeMethod: MergeMethod.FromGitHub,
	/** When auto-merge was enabled, when GitHub reports it. */
	enabledAt: Schema.OptionFromNullOr(Schema.DateTimeUtcFromString),
}) {}

/**
 * A pull request's place in its base branch's merge queue.
 *
 * @public
 */
export class MergeQueueEntry extends Schema.Class<MergeQueueEntry>("MergeQueueEntry")({
	/** Where the entry stands. */
	state: MergeQueueEntryState,
	/** The entry's position in the queue, `0` at the head. */
	position: Schema.Int,
	/** When the pull request joined the queue. */
	enqueuedAt: Schema.DateTimeUtcFromString,
}) {}

/**
 * Where a pull request stands on its way to merging: the review decision,
 * auto-merge, the merge queue and GitHub's merge state.
 *
 * @remarks
 * These are GraphQL-only fields, so this is read beside {@link PullRequestInfo}
 * rather than on it: {@link PullRequestShape.mergeState} for one pull request,
 * {@link PullRequestShape.listMergeStates} for the open ones from a head.
 * The class is its own wire schema, decoded straight from GitHub's answer.
 *
 * It caches as JSON through a plain `Schema.fromJsonString(PullRequestMergeState)`:
 * its absent parts are `Schema.OptionFromNullOr`, which encode as `null`, and
 * its timestamps as ISO strings, so the encoded form is GitHub's own answer and
 * decodes back unchanged. That is not true of {@link Ruleset.BranchRulesSummary},
 * which needs `Schema.toCodecJson`.
 *
 * - `reviewDecision` is none when the base branch requires no review.
 * - `autoMergeRequest` is some exactly when auto-merge is enabled; turn it on
 *   or off with {@link PullRequestShape.setAutoMerge}.
 * - `mergeQueueEntry` is some exactly when the pull request is in a merge
 *   queue.
 *
 * @public
 */
export class PullRequestMergeState extends Schema.Class<PullRequestMergeState>("PullRequestMergeState")({
	/** The number in `#123`. */
	number: Schema.Int,
	/** What the required reviews say; none when no review is required. */
	reviewDecision: Schema.OptionFromNullOr(ReviewDecision),
	/** Whether the pull request can merge now, and if not, why. */
	mergeStateStatus: MergeStateStatus,
	/** Auto-merge, when enabled. */
	autoMergeRequest: Schema.OptionFromNullOr(AutoMergeRequest),
	/** The merge queue entry, when the pull request is queued. */
	mergeQueueEntry: Schema.OptionFromNullOr(MergeQueueEntry),
}) {}

/**
 * One open pull request and where it stands, as
 * {@link PullRequestShape.listMergeStates} answers.
 *
 * @public
 */
export interface PullRequestWithMergeState {
	readonly pullRequest: PullRequestInfo;
	readonly mergeState: PullRequestMergeState;
}

/**
 * What {@link PullRequestShape.upsert} did.
 *
 * @public
 */
export interface UpsertedPullRequest {
	/** The pull request, as created or as updated. */
	readonly pullRequest: PullRequestInfo;
	/** `true` when a new pull request was opened, `false` when an open one was updated. */
	readonly created: boolean;
}

const AutoMergeResponse = Schema.Struct({});

const EnableAutoMerge = GraphQL.makeDocument({
	name: "enablePullRequestAutoMerge",
	document: `mutation ($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod }) {
    clientMutationId
  }
}`,
	variables: Schema.Struct({ pullRequestId: Schema.String, mergeMethod: Schema.String }),
	response: AutoMergeResponse,
});

const DisableAutoMerge = GraphQL.makeDocument({
	name: "disablePullRequestAutoMerge",
	document: `mutation ($pullRequestId: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) { clientMutationId }
}`,
	variables: Schema.Struct({ pullRequestId: Schema.String }),
	response: AutoMergeResponse,
});

/**
 * One answer per requested id, **in request order**: a merged pull request
 * carries its merge commit, and a node of another type answers `{}`.
 */
const MergeCommitsResponse = Schema.Struct({
	nodes: Schema.Array(
		Schema.NullOr(
			Schema.Struct({
				mergeCommit: Schema.optionalKey(Schema.NullOr(Schema.Struct({ oid: Schema.String }))),
			}),
		),
	),
});

const MergeCommits = GraphQL.makeDocument({
	name: "PullRequestMergeCommits",
	document: `query PullRequestMergeCommits($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest { mergeCommit { oid } }
  }
}`,
	variables: Schema.Struct({ ids: Schema.Array(Schema.String) }),
	response: MergeCommitsResponse,
});

/** The fields {@link PullRequestMergeState} decodes, shared by both documents. */
const MERGE_STATE_FIELDS = `number
    reviewDecision
    mergeStateStatus
    autoMergeRequest { mergeMethod enabledAt }
    mergeQueueEntry { state position enqueuedAt }`;

const MergeStateByNumber = GraphQL.makeDocument({
	name: "PullRequestMergeState",
	document: `query PullRequestMergeState($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
    ${MERGE_STATE_FIELDS}
    }
  }
}`,
	variables: Schema.Struct({ owner: Schema.String, repo: Schema.String, number: Schema.Number }),
	response: Schema.Struct({
		repository: Schema.NullOr(Schema.Struct({ pullRequest: Schema.NullOr(PullRequestMergeState) })),
	}),
});

/** One answer per requested pull request id, in request order. */
const MergeStatesByIds = GraphQL.makeDocument({
	name: "PullRequestMergeStates",
	document: `query PullRequestMergeStates($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
    ${MERGE_STATE_FIELDS}
    }
  }
}`,
	variables: Schema.Struct({ ids: Schema.Array(Schema.String) }),
	response: Schema.Struct({ nodes: Schema.Array(Schema.NullOr(PullRequestMergeState)) }),
});

/** GraphQL's `nodes(ids:)` accepts at most this many ids per call. */
const NODES_PER_QUERY = 100;

/** GraphQL spells the merge methods in capitals: the encode side of {@link MergeMethod.FromGitHub}. */
const toGitHubMergeMethod = Schema.encodeSync(MergeMethod.FromGitHub);

/**
 * What {@link PullRequestShape.create} opens.
 *
 * @public
 */
export interface CreatePullRequestOptions {
	/** The pull request's title. */
	readonly title: string;
	/** The branch with the changes: a name, or `owner:branch` for a fork's. */
	readonly head: string;
	/** The branch the changes go into. */
	readonly base: string;
	/** The description, in markdown. Unset, GitHub leaves it empty. */
	readonly body?: string | undefined;
	/** Open it as a draft. */
	readonly draft?: boolean | undefined;
}

/**
 * What {@link PullRequestShape.upsert} updates, or opens when there is none.
 *
 * @public
 */
export interface UpsertPullRequestOptions {
	/** The pull request's title. */
	readonly title: string;
	/** The branch with the changes: a name, or `owner:branch` for a fork's. */
	readonly head: string;
	/** The branch the changes go into. */
	readonly base: string;
	/** The description, in markdown. Unset, an open pull request keeps the one it has. */
	readonly body?: string | undefined;
	/** Open it as a draft. An open pull request stays as it is. */
	readonly draft?: boolean | undefined;
}

/**
 * The fields {@link PullRequestShape.update} changes; a field left out is not sent.
 *
 * @public
 */
export interface PullRequestPatch {
	/** The new title. */
	readonly title?: string | undefined;
	/** The new description, in markdown. */
	readonly body?: string | undefined;
	/** Close the pull request, or open it again. */
	readonly state?: "open" | "closed" | undefined;
	/** The branch the changes go into from now on. */
	readonly base?: string | undefined;
}

/**
 * Options for {@link PullRequestShape.update}.
 *
 * @public
 */
export interface UpdatePullRequestOptions {
	/** Fill `mergeCommitSha` on a merged pull request from GraphQL. Defaults to `false`. */
	readonly mergeCommits?: boolean | undefined;
}

/**
 * Options for {@link PullRequestShape.merge}.
 *
 * @public
 */
export interface MergePullRequestOptions {
	/** How to merge. Unset, GitHub chooses. */
	readonly method?: MergeMethod.MergeMethod | undefined;
	/** The merge commit's title. Unset, GitHub writes one. */
	readonly commitTitle?: string | undefined;
	/** The merge commit's message, below the title. Unset, GitHub writes one. */
	readonly commitMessage?: string | undefined;
}

/**
 * Options for {@link PullRequestShape.get}.
 *
 * @public
 */
export interface GetPullRequestOptions {
	/** Fill `mergeCommitSha` on a merged pull request from GraphQL. Defaults to `false`. */
	readonly mergeCommits?: boolean | undefined;
}

/**
 * Options for {@link PullRequestShape.list}.
 *
 * @public
 */
export interface ListPullRequestsOptions {
	/** Only pull requests from this branch: a bare ref of this repository, or `owner:ref`. */
	readonly head?: string | undefined;
	/** Only pull requests into this branch. */
	readonly base?: string | undefined;
	/** Only pull requests in this state. Unset, GitHub lists the open ones. */
	readonly state?: "open" | "closed" | "all" | undefined;
	/** How far to page. Unset, every page. */
	readonly page?: PageOptions | undefined;
	/** Fill `mergeCommitSha` on merged results from GraphQL. Defaults to `false`. */
	readonly mergeCommits?: boolean | undefined;
}

/**
 * Read, list, create, update, merge and label pull requests, and control
 * auto-merge.
 *
 * @public
 */
export interface PullRequestShape {
	/**
	 * Read one pull request. Fails `notFound` when it does not exist.
	 *
	 * @remarks
	 * **`mergeCommitSha` is absent unless `mergeCommits` is `true`** (or the
	 * REST answer carries it). Filling it for a merged pull request costs one
	 * GraphQL call, so it is opt-in, and the overloads say so: without the
	 * option the read makes no GraphQL call and fails only with `GitHubError`;
	 * with it, it can also fail with `GitHubGraphQLError`.
	 */
	readonly get: {
		(
			number: number,
			options?: GetPullRequestOptions & { readonly mergeCommits?: false | undefined },
		): Effect.Effect<PullRequestInfo, GitHubError.GitHubError, Repo>;
		(
			number: number,
			options?: GetPullRequestOptions,
		): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	};
	/**
	 * Open, closed or all pull requests, optionally filtered.
	 *
	 * @remarks
	 * `head` accepts **either** the qualified `owner:ref` GitHub's filter wants
	 * or a bare `ref`, which is qualified with the current repo's owner on the
	 * way out. So for a pull request opened **from the current repository**,
	 * feeding this method `PullRequestInfo.head` (the bare branch name)
	 * round-trips correctly; GitHub's own route ignores an unqualified ref.
	 *
	 * **The round trip does not hold for a fork-originated pull request.**
	 * `PullRequestInfo.head` is only the ref, so qualifying it here prefixes the
	 * *current* repo's owner and names a branch in the wrong account — the filter
	 * then matches nothing, silently. When the head may live in a fork, pass a
	 * qualified `owner:ref` built from `PullRequestInfo.headRepo`'s owner.
	 *
	 * **`mergeCommitSha` is absent on every result unless `mergeCommits` is
	 * `true`.** The REST list no longer carries it, and filling it costs one
	 * GraphQL call per 100 merged pull requests in the result, so it is opt-in,
	 * and the overloads say so: only with the option can this fail with
	 * `GitHubGraphQLError`.
	 */
	readonly list: {
		(
			options?: ListPullRequestsOptions & { readonly mergeCommits?: false | undefined },
		): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError, Repo>;
		(
			options?: ListPullRequestsOptions,
		): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	};
	/**
	 * The files a pull request changes.
	 *
	 * @remarks
	 * Each entry is a full {@link GitHubCommit.CommitFile} — path **and** status, plus the
	 * line counts and any pre-rename path — the same projection
	 * `GitHubCommit.changedFiles` returns, because GitHub answers both
	 * endpoints with the same `diff-entry` shape. Fails `decode` on a file status
	 * `FileStatus` does not list.
	 */
	readonly listFiles: (
		number: number,
		options?: { readonly page?: PageOptions | undefined },
	) => Effect.Effect<ReadonlyArray<CommitFile>, GitHubError.GitHubError, Repo>;
	/**
	 * The pull requests associated with a commit.
	 *
	 * @remarks
	 * Paginated: pass `page` to bound the walk.
	 *
	 * **`mergeCommitSha` is absent on every result unless `mergeCommits` is
	 * `true`**, at one GraphQL call per 100 merged pull requests — so a caller
	 * matching `sha` against the merge commit passes it. The overloads say
	 * that only with the option can this fail with `GitHubGraphQLError`.
	 */
	readonly listAssociatedWithCommit: {
		(
			sha: string,
			options?: {
				readonly page?: PageOptions | undefined;
				/** Fill `mergeCommitSha` on merged results from GraphQL. Defaults to `false`. */
				readonly mergeCommits?: false | undefined;
			},
		): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError, Repo>;
		(
			sha: string,
			options?: {
				readonly page?: PageOptions | undefined;
				/** Fill `mergeCommitSha` on merged results from GraphQL. Defaults to `false`. */
				readonly mergeCommits?: boolean | undefined;
			},
		): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	};
	/** Open a pull request from `head` into `base`. */
	readonly create: (input: CreatePullRequestOptions) => Effect.Effect<PullRequestInfo, GitHubError.GitHubError, Repo>;
	/**
	 * Patch a pull request; only the fields given are sent.
	 *
	 * @remarks
	 * **`mergeCommitSha` is absent unless `mergeCommits` is `true`**, as on
	 * {@link PullRequestShape.get}: only with the option does a merged answer
	 * cost a GraphQL call, and only with it can this fail with
	 * `GitHubGraphQLError`.
	 */
	readonly update: {
		(
			number: number,
			patch: PullRequestPatch,
			options?: UpdatePullRequestOptions & { readonly mergeCommits?: false | undefined },
		): Effect.Effect<PullRequestInfo, GitHubError.GitHubError, Repo>;
		(
			number: number,
			patch: PullRequestPatch,
			options?: UpdatePullRequestOptions,
		): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	};
	/**
	 * Update the open pull request for `head`→`base`, or open one.
	 *
	 * @remarks
	 * When a pull request is already open, only `title` and `body` are updated;
	 * `draft` applies only when a new pull request is opened. The answer never
	 * carries a GraphQL-filled `mergeCommitSha`: the pull request it touches is
	 * open, so it has none to fill.
	 */
	readonly upsert: (
		input: UpsertPullRequestOptions,
	) => Effect.Effect<UpsertedPullRequest, GitHubError.GitHubError, Repo>;
	/** Merge a pull request and return the merge commit sha. `method` defaults to GitHub's choice. */
	readonly merge: (
		number: number,
		options?: MergePullRequestOptions,
	) => Effect.Effect<string, GitHubError.GitHubError, Repo>;
	/** Add labels to a pull request (as an issue), keeping the ones already there. */
	readonly addLabels: (
		number: number,
		labels: ReadonlyArray<string>,
	) => Effect.Effect<void, GitHubError.GitHubError, Repo>;
	/** Request reviews from users and/or teams (team slugs). */
	readonly requestReviewers: (
		number: number,
		reviewers: {
			readonly users?: ReadonlyArray<string> | undefined;
			readonly teams?: ReadonlyArray<string> | undefined;
		},
	) => Effect.Effect<void, GitHubError.GitHubError, Repo>;
	/**
	 * Where one pull request stands on its way to merging.
	 *
	 * @remarks
	 * One GraphQL read of `reviewDecision`, `autoMergeRequest`,
	 * `mergeQueueEntry` and `mergeStateStatus`, which the REST
	 * {@link PullRequestShape.get} does not carry. A number the repository does
	 * not have fails `GitHubGraphQLError` with `kind: "notFound"`.
	 */
	readonly mergeState: (number: number) => Effect.Effect<PullRequestMergeState, GraphQL.GitHubGraphQLError, Repo>;
	/**
	 * The open pull requests from `head`, each with where it stands.
	 *
	 * @remarks
	 * The REST {@link PullRequestShape.list} filtered to open pull requests
	 * from `head` (and `base`, when given), then one GraphQL `nodes(ids:)` read
	 * per 100 of them for their {@link PullRequestMergeState}; no open pull
	 * request costs no GraphQL read. `head` takes a bare ref or `owner:ref`,
	 * qualified as `list` qualifies it, so a fork's head needs `owner:ref`.
	 * `page` bounds the REST walk.
	 */
	readonly listMergeStates: (options: {
		readonly head: string;
		readonly base?: string | undefined;
		readonly page?: PageOptions | undefined;
	}) => Effect.Effect<
		ReadonlyArray<PullRequestWithMergeState>,
		GitHubError.GitHubError | GraphQL.GitHubGraphQLError,
		Repo
	>;
	/**
	 * Turn auto-merge on or off.
	 *
	 * @remarks
	 * An explicit call, not an option on `create`/`update`, so a create that
	 * worked is never reported as failed because auto-merge was refused. Pass
	 * `"off"` to disable it.
	 */
	readonly setAutoMerge: (
		pullRequest: PullRequestInfo,
		method: MergeMethod.MergeMethod | "off",
	) => Effect.Effect<void, GraphQL.GitHubGraphQLError, Repo>;
}

/**
 * Read, list, create, update, merge and label pull requests, and control
 * auto-merge.
 *
 * @remarks
 * Provide it with {@link PullRequest.layer}, which needs a `GitHubClient`; each
 * method also needs a `Repo` in `R`.
 *
 * @example
 * ```ts
 * import { PullRequest } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const openOrUpdate = Effect.gen(function* () {
 *   const pulls = yield* PullRequest;
 *   const { pullRequest, created } = yield* pulls.upsert({
 *     title: "chore: release",
 *     head: "changeset-release/main",
 *     base: "main",
 *   });
 *   yield* pulls.setAutoMerge(pullRequest, "squash");
 *   return created;
 * });
 * ```
 *
 * @public
 */
export class PullRequest extends Context.Service<PullRequest, PullRequestShape>()("@effected/github/PullRequest") {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<PullRequest, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<PullRequestShape> = {}): PullRequestShape => ({
		get: overrides.get ?? (() => dies("get")),
		list: overrides.list ?? (() => dies("list")),
		listFiles: overrides.listFiles ?? (() => dies("listFiles")),
		listAssociatedWithCommit: overrides.listAssociatedWithCommit ?? (() => dies("listAssociatedWithCommit")),
		create: overrides.create ?? (() => dies("create")),
		update: overrides.update ?? (() => dies("update")),
		upsert: overrides.upsert ?? (() => dies("upsert")),
		merge: overrides.merge ?? (() => dies("merge")),
		addLabels: overrides.addLabels ?? (() => dies("addLabels")),
		requestReviewers: overrides.requestReviewers ?? (() => dies("requestReviewers")),
		mergeState: overrides.mergeState ?? (() => dies("mergeState")),
		listMergeStates: overrides.listMergeStates ?? (() => dies("listMergeStates")),
		setAutoMerge: overrides.setAutoMerge ?? (() => dies("setAutoMerge")),
	});

	/** {@link PullRequest.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<PullRequestShape> = {}): Layer.Layer<PullRequest> =>
		Layer.succeed(PullRequest, PullRequest.makeTest(overrides));
}

const dies = unstubbed("PullRequest.makeTest");

/**
 * The raw REST wire shape, as GitHub answers it — **not** the domain type.
 * {@link PullRequestInfo} is what callers read; `project` below is the one
 * conversion between them. Private on purpose: nothing outside this module
 * should hold a value of this shape.
 */
interface RawRepo {
	/** octokit types it `number | bigint`; one JSON parse yields the same type for head and base. */
	readonly id: number | bigint;
	readonly name: string;
	readonly owner: { readonly login: string };
}

interface RawPull {
	readonly number: number;
	readonly node_id: string;
	readonly html_url: string;
	readonly title: string;
	readonly state: string;
	readonly head: {
		readonly ref: string;
		readonly sha: string;
		/** `null` once the head repository (a fork) is deleted, whatever the generated types say. */
		readonly repo?: RawRepo | null | undefined;
	};
	readonly base: { readonly ref: string; readonly sha: string; readonly repo: RawRepo };
	/** `null` for a deleted account. */
	readonly user?: { readonly login: string } | null | undefined;
	/** Only on the single-pull-request shape; the list shape has no count. */
	readonly commits?: number | undefined;
	readonly draft?: boolean | undefined;
	readonly merged?: boolean | undefined;
	readonly merged_at?: string | null | undefined;
	readonly body?: string | null | undefined;
	readonly merge_commit_sha?: string | null | undefined;
}

const project = (raw: RawPull): Effect.Effect<PullRequestInfo, GitHubError.GitHubError> =>
	Effect.try({
		try: () => {
			const merged = raw.merged ?? raw.merged_at != null;
			const headRepo = raw.head.repo;
			return PullRequestInfo.make({
				number: raw.number,
				nodeId: raw.node_id,
				url: raw.html_url,
				title: raw.title,
				state: raw.state === "closed" ? "closed" : "open",
				head: raw.head.ref,
				headSha: raw.head.sha,
				base: raw.base.ref,
				baseSha: raw.base.sha,
				draft: raw.draft ?? false,
				merged,
				// Constructed rather than decoded: the Type side of
				// `Schema.Option(DateTimeUtcFromString)` is an `Option<DateTime.Utc>`,
				// and GitHub's wire form is a nullable ISO string — two different
				// shapes, so the conversion belongs here rather than in a codec that
				// would have to describe GitHub's encoding as if it were ours.
				mergedAt: raw.merged_at == null ? Option.none() : Option.some(DateTime.makeUnsafe(raw.merged_at)),
				...(raw.body != null ? { body: raw.body } : {}),
				// Only for a merged pull request: on an open one an older api-version
				// reports the speculative test-merge commit, which is not a merge.
				...(raw.merge_commit_sha != null && merged ? { mergeCommitSha: raw.merge_commit_sha } : {}),
				headRepo:
					headRepo == null
						? Option.none()
						: Option.some(
								PullRequestHeadRepo.make({
									owner: headRepo.owner.login,
									name: headRepo.name,
									// By id, not by name: a rename or a transfer changes the name
									// GitHub reports and never the id.
									fork: headRepo.id !== raw.base.repo.id,
								}),
							),
				author: raw.user == null ? Option.none() : Option.some(raw.user.login),
				...(raw.commits !== undefined ? { commits: raw.commits } : {}),
			});
		},
		catch: (error) => GitHubError.decodeFailed("PullRequest", "GitHub returned an unexpected pull request", error),
	});

/** `owner:branch` is what GitHub's `head` filter wants for a cross-fork search. */
const qualifyHead = (owner: string, head: string): string => (head.includes(":") ? head : `${owner}:${head}`);

/*
 * The implementation's spelling of the options of {@link PullRequestShape}'s
 * `listAssociatedWithCommit`. Private: the public interface restates them, so no declaration
 * it emits names a non-exported type. `M` narrows `mergeCommits` for the overload that makes
 * no GraphQL call.
 */
interface AssociatedOptions<M extends boolean | undefined = boolean | undefined> {
	readonly page?: PageOptions | undefined;
	readonly mergeCommits?: M;
}

const make = (client: GitHubClient["Service"]): PullRequestShape => {
	/**
	 * Answer a `nodes(ids:)` document for every id, in as few calls as the
	 * batch limit allows, in id order.
	 *
	 * @remarks
	 * `nodes(ids:)` answers positionally — one entry per id, in order, `null`
	 * for an id that resolves to nothing — so each answer is joined to the id
	 * at its index. An answer of the wrong length cannot be joined that way and
	 * fails as a decode error rather than pairing answers with the wrong pulls.
	 */
	const nodesFor = <N>(
		document: GraphQL.Document<{ readonly nodes: ReadonlyArray<N> }, { readonly ids: ReadonlyArray<string> }>,
		ids: ReadonlyArray<string>,
	): Effect.Effect<ReadonlyArray<N>, GraphQL.GitHubGraphQLError> => {
		const batches: Array<ReadonlyArray<string>> = [];
		for (let i = 0; i < ids.length; i += NODES_PER_QUERY) batches.push(ids.slice(i, i + NODES_PER_QUERY));
		return Effect.forEach(
			batches,
			(batch) =>
				Effect.flatMap(client.graphql(document, { ids: batch }), (answer) =>
					answer.nodes.length === batch.length
						? Effect.succeed(answer.nodes)
						: Effect.fail(
								GraphQL.decodeFailed(
									document.name,
									`nodes(ids:) answered ${answer.nodes.length} entries for ${batch.length} ids`,
								),
							),
				),
			{ concurrency: GRAPHQL_CONCURRENCY },
		).pipe(Effect.map((answers) => answers.flat()));
	};

	/**
	 * Fill `mergeCommitSha` for every merged pull request that lacks it, from
	 * GraphQL.
	 *
	 * @remarks
	 * The REST object stopped carrying `merge_commit_sha`, and the field is an
	 * `optionalKey`, so without this it would decode clean as always-absent —
	 * a silent break for anything matching a commit against it. Nothing is
	 * requested when no pull request in the batch needs it.
	 */
	const withMergeCommits = (
		pulls: ReadonlyArray<PullRequestInfo>,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GraphQL.GitHubGraphQLError> => {
		const ids = pulls.filter((pull) => pull.merged && pull.mergeCommitSha === undefined).map((pull) => pull.nodeId);
		if (ids.length === 0) return Effect.succeed(pulls);
		return Effect.map(nodesFor(MergeCommits, ids), (nodes) => {
			const oids = new Map<string, string>();
			ids.forEach((id, index) => {
				const oid = nodes[index]?.mergeCommit?.oid;
				if (oid !== undefined) oids.set(id, oid);
			});
			return pulls.map((pull) => {
				const oid = pull.mergeCommitSha === undefined ? oids.get(pull.nodeId) : undefined;
				return oid === undefined ? pull : PullRequestInfo.make({ ...pull, mergeCommitSha: oid });
			});
		});
	};

	const withMergeCommit = (pull: PullRequestInfo): Effect.Effect<PullRequestInfo, GraphQL.GitHubGraphQLError> =>
		Effect.map(withMergeCommits([pull]), (pulls) => pulls[0] ?? pull);

	/**
	 * Whether a call asked for the fill. The one test every opt-in member makes:
	 * the overloads type a call whose `mergeCommits` is not `true` as unable to
	 * fail with `GitHubGraphQLError`, so nothing else may reach the fill.
	 */
	const fillAsked = (options: { readonly mergeCommits?: boolean | undefined } | undefined): boolean =>
		options?.mergeCommits === true;

	const listFilled = Effect.fn("effected.github.PullRequest.list")(function* (options?: ListPullRequestsOptions) {
		const { owner, repo } = yield* Repo;
		const raw = yield* client.paginate(
			"GET /repos/{owner}/{repo}/pulls",
			{
				owner,
				repo,
				...(options?.state !== undefined ? { state: options.state } : {}),
				...(options?.head !== undefined ? { head: qualifyHead(owner, options.head) } : {}),
				...(options?.base !== undefined ? { base: options.base } : {}),
			},
			options?.page,
		);
		const pulls = yield* Effect.forEach(raw, project);
		return fillAsked(options) ? yield* withMergeCommits(pulls) : pulls;
	}, SpanSeal.seal);

	// Each opt-in member is an overload pair over one `Effect.fn` body: the body's
	// error channel is the wide one, and only `fillAsked` reaches the GraphQL
	// fill, so the narrow signature is what the body does without it.
	function list(
		options?: ListPullRequestsOptions & { readonly mergeCommits?: false | undefined },
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError, Repo>;
	function list(
		options?: ListPullRequestsOptions,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	function list(
		options?: ListPullRequestsOptions,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo> {
		return listFilled(options);
	}

	const create = Effect.fn("effected.github.PullRequest.create")(function* (input: CreatePullRequestOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.head]: input.head,
			[Attr.base]: input.base,
		});
		const created = yield* client.request("POST /repos/{owner}/{repo}/pulls", {
			owner,
			repo,
			title: input.title,
			head: input.head,
			base: input.base,
			...(input.body !== undefined ? { body: input.body } : {}),
			...(input.draft !== undefined ? { draft: input.draft } : {}),
		});
		return yield* project(created);
	}, SpanSeal.seal);

	const updateFilled = Effect.fn("effected.github.PullRequest.update")(function* (
		number: number,
		patch: PullRequestPatch,
		options?: UpdatePullRequestOptions,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: number });
		const updated = yield* client.request("PATCH /repos/{owner}/{repo}/pulls/{pull_number}", {
			owner,
			repo,
			pull_number: number,
			// Conditional spreads, not `...patch`: under exactOptionalPropertyTypes a
			// present-but-undefined key is not the same as an absent one, and octokit's
			// generated parameter types say so.
			...(patch.title !== undefined ? { title: patch.title } : {}),
			...(patch.body !== undefined ? { body: patch.body } : {}),
			...(patch.state !== undefined ? { state: patch.state } : {}),
			...(patch.base !== undefined ? { base: patch.base } : {}),
		});
		const pull = yield* project(updated);
		return fillAsked(options) ? yield* withMergeCommit(pull) : pull;
	}, SpanSeal.seal);

	function update(
		number: number,
		patch: PullRequestPatch,
		options?: UpdatePullRequestOptions & { readonly mergeCommits?: false | undefined },
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError, Repo>;
	function update(
		number: number,
		patch: PullRequestPatch,
		options?: UpdatePullRequestOptions,
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	function update(
		number: number,
		patch: PullRequestPatch,
		options?: UpdatePullRequestOptions,
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo> {
		return updateFilled(number, patch, options);
	}

	const getFilled = Effect.fn("effected.github.PullRequest.get")(function* (
		number: number,
		options?: GetPullRequestOptions,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: number });
		const raw = yield* client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
			owner,
			repo,
			pull_number: number,
		});
		const pull = yield* project(raw);
		return fillAsked(options) ? yield* withMergeCommit(pull) : pull;
	}, SpanSeal.seal);

	function get(
		number: number,
		options?: GetPullRequestOptions & { readonly mergeCommits?: false | undefined },
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError, Repo>;
	function get(
		number: number,
		options?: GetPullRequestOptions,
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	function get(
		number: number,
		options?: GetPullRequestOptions,
	): Effect.Effect<PullRequestInfo, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo> {
		return getFilled(number, options);
	}

	const associatedFilled = Effect.fn("effected.github.PullRequest.listAssociatedWithCommit")(function* (
		sha: string,
		options?: AssociatedOptions,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.sha]: sha });
		const raw = yield* client.paginate(
			"GET /repos/{owner}/{repo}/commits/{commit_sha}/pulls",
			{ owner, repo, commit_sha: sha },
			options?.page,
		);
		const pulls = yield* Effect.forEach(raw, project);
		return fillAsked(options) ? yield* withMergeCommits(pulls) : pulls;
	}, SpanSeal.seal);

	function listAssociatedWithCommit(
		sha: string,
		options?: AssociatedOptions<false | undefined>,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError, Repo>;
	function listAssociatedWithCommit(
		sha: string,
		options?: AssociatedOptions,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo>;
	function listAssociatedWithCommit(
		sha: string,
		options?: AssociatedOptions,
	): Effect.Effect<ReadonlyArray<PullRequestInfo>, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo> {
		return associatedFilled(sha, options);
	}

	return {
		list,
		create,
		update,
		get,
		listAssociatedWithCommit,
		listFiles: Effect.fn("effected.github.PullRequest.listFiles")(function* (
			number: number,
			options?: { readonly page?: PageOptions | undefined },
		) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: number });
			const files = yield* client.paginate(
				"GET /repos/{owner}/{repo}/pulls/{pull_number}/files",
				{ owner, repo, pull_number: number },
				options?.page,
			);
			// The same `diff-entry` wire shape the single-commit read answers with,
			// so the same projection turns it into `CommitFile`s.
			return yield* filesOf("PullRequest.listFiles", files);
		}, SpanSeal.seal),

		upsert: Effect.fn("effected.github.PullRequest.upsert")(function* (input: UpsertPullRequestOptions) {
			const existing = yield* list({
				head: input.head,
				base: input.base,
				state: "open",
				page: PageOptions.make({ perPage: 1, maxPages: 1 }),
			});
			const found = existing[0];
			if (found === undefined) {
				return { pullRequest: yield* create(input), created: true };
			}
			const patch = {
				title: input.title,
				...(input.body !== undefined ? { body: input.body } : {}),
			};
			return { pullRequest: yield* update(found.number, patch), created: false };
		}, SpanSeal.seal),

		merge: Effect.fn("effected.github.PullRequest.merge")(function* (
			number: number,
			options?: MergePullRequestOptions,
		) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({
				[Attr.owner]: owner,
				[Attr.repo]: repo,
				[Attr.pullNumber]: number,
				[Attr.mergeMethod]: options?.method ?? "merge",
			});
			const merged = yield* client.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge", {
				owner,
				repo,
				pull_number: number,
				...(options?.method !== undefined ? { merge_method: options.method } : {}),
				...(options?.commitTitle !== undefined ? { commit_title: options.commitTitle } : {}),
				...(options?.commitMessage !== undefined ? { commit_message: options.commitMessage } : {}),
			});
			return merged.sha;
		}, SpanSeal.seal),

		addLabels: Effect.fn("effected.github.PullRequest.addLabels")(function* (
			number: number,
			labels: ReadonlyArray<string>,
		) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({
				[Attr.owner]: owner,
				[Attr.repo]: repo,
				[Attr.pullNumber]: number,
				[Attr.labelCount]: labels.length,
			});
			yield* client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/labels", {
				owner,
				repo,
				issue_number: number,
				labels: [...labels],
			});
		}, SpanSeal.seal),

		requestReviewers: Effect.fn("effected.github.PullRequest.requestReviewers")(function* (
			number: number,
			reviewers: {
				readonly users?: ReadonlyArray<string> | undefined;
				readonly teams?: ReadonlyArray<string> | undefined;
			},
		) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: number });
			yield* client.request("POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers", {
				owner,
				repo,
				pull_number: number,
				...(reviewers.users !== undefined ? { reviewers: [...reviewers.users] } : {}),
				...(reviewers.teams !== undefined ? { team_reviewers: [...reviewers.teams] } : {}),
			});
		}, SpanSeal.seal),

		mergeState: Effect.fn("effected.github.PullRequest.mergeState")(function* (number: number) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: number });
			const answer = yield* client.graphql(MergeStateByNumber, { owner, repo, number });
			const state = answer.repository?.pullRequest;
			if (state == null) {
				// GitHub normally reports a missing pull request as a NOT_FOUND
				// error entry; a bare null is the same answer without one.
				return yield* new GraphQL.GitHubGraphQLError({
					kind: "notFound",
					operation: MergeStateByNumber.name,
					reason: `pull request #${number} in ${owner}/${repo} not found`,
					errors: [],
				});
			}
			return state;
		}, SpanSeal.seal),

		listMergeStates: Effect.fn("effected.github.PullRequest.listMergeStates")(function* (options: {
			readonly head: string;
			readonly base?: string | undefined;
			readonly page?: PageOptions | undefined;
		}) {
			const pulls = yield* list({
				head: options.head,
				state: "open",
				...(options.base !== undefined ? { base: options.base } : {}),
				...(options.page !== undefined ? { page: options.page } : {}),
			});
			if (pulls.length === 0) return [];
			const states = yield* nodesFor(
				MergeStatesByIds,
				pulls.map((pull) => pull.nodeId),
			);
			const joined: Array<PullRequestWithMergeState> = [];
			for (const [index, pullRequest] of pulls.entries()) {
				const mergeState = states[index];
				if (mergeState == null) {
					return yield* GraphQL.decodeFailed(
						MergeStatesByIds.name,
						`nodes(ids:) answered null for pull request #${pullRequest.number}`,
					);
				}
				joined.push({ pullRequest, mergeState });
			}
			return joined;
		}, SpanSeal.seal),

		setAutoMerge: Effect.fn("effected.github.PullRequest.setAutoMerge")(function* (
			pullRequest: PullRequestInfo,
			method: MergeMethod.MergeMethod | "off",
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.pullNumber]: pullRequest.number, [Attr.mergeMethod]: method });
			if (method === "off") {
				yield* client.graphql(DisableAutoMerge, { pullRequestId: pullRequest.nodeId });
				return;
			}
			yield* client.graphql(EnableAutoMerge, {
				pullRequestId: pullRequest.nodeId,
				mergeMethod: toGitHubMergeMethod(method),
			});
		}, SpanSeal.seal),
	};
};
