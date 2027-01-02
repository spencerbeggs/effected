import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
import * as GraphQL from "./GraphQL.js";
import { numericId } from "./internal/ids.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import type { PageOptions } from "./PageOptions.js";
import type { CommentMarker } from "./PullRequestComment.js";
import { CommentRecord } from "./PullRequestComment.js";
import { Repo } from "./Repo.js";

/**
 * An issue, projected to what callers read.
 *
 * @public
 */
export class Info extends Schema.Class<Info>("IssueInfo")({
	number: Schema.Int,
	title: Schema.String,
	state: Schema.Literals(["open", "closed"]),
	/** Label names, normalized from GitHub's `string | { name }` union. */
	labels: Schema.Array(Schema.String),
	url: Schema.String,
	/** The GraphQL node id. */
	nodeId: Schema.String,
}) {}

/**
 * An issue a pull request closes.
 *
 * @public
 */
export class Linked extends Schema.Class<Linked>("LinkedIssue")({
	number: Schema.Int,
	title: Schema.String,
	state: Schema.String,
	url: Schema.String,
	nodeId: Schema.String,
	/**
	 * Whether a human wrote the link, rather than GitHub inferring it from the
	 * branch or commit messages.
	 *
	 * @remarks
	 * Resolved by querying the pull request's closing references twice, once with
	 * `userLinkedOnly`, and marking the issues present in the second result.
	 */
	userLinked: Schema.Boolean,
}) {}

/**
 * What {@link GitHubIssue.Shape.commentOnce} found or wrote.
 *
 * @remarks
 * `wrote` is the field the caller branches on: `true` means this call created
 * the comment, `false` means the marker was already on the issue and nothing
 * was posted. Either way `comment` is the marked comment itself.
 *
 * @public
 */
export class CommentOnceResult extends Schema.Class<CommentOnceResult>("CommentOnceResult")({
	/** Did this call post the comment (`true`), or find it already there (`false`)? */
	wrote: Schema.Boolean,
	/** The marked comment — the one created, or the one that made us skip. */
	comment: CommentRecord,
}) {}

const IssueNodes = Schema.Struct({
	id: Schema.String,
	number: Schema.Int,
	title: Schema.String,
	state: Schema.String,
	url: Schema.String,
});

/** The first page of both lists, in one request. */
const LinkedIssuesPage = Schema.Struct({
	nodes: Schema.Array(Schema.NullOr(IssueNodes)),
	pageInfo: Schema.Struct({ hasNextPage: Schema.Boolean }),
});

const LinkedIssuesResponse = Schema.Struct({
	repository: Schema.Struct({
		pullRequest: Schema.Struct({ allLinked: LinkedIssuesPage, manuallyLinked: LinkedIssuesPage }),
	}),
});

const LinkedIssuesDocument = GraphQL.makeDocument({
	name: "linkedIssues",
	document: `query ($owner: String!, $repo: String!, $prNumber: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $prNumber) {
      allLinked: closingIssuesReferences(first: 100) { nodes { id number title state url } pageInfo { hasNextPage } }
      manuallyLinked: closingIssuesReferences(first: 100, userLinkedOnly: true) { nodes { id number title state url } pageInfo { hasNextPage } }
    }
  }
}`,
	variables: Schema.Struct({ owner: Schema.String, repo: Schema.String, prNumber: Schema.Number }),
	response: LinkedIssuesResponse,
});

/** One of the two lists, page by page: asked for only when it did not fit in {@link LinkedIssuesDocument}'s answer. */
const LinkedIssuesPagesDocument = GraphQL.makeDocument({
	name: "linkedIssuesPages",
	document: `query ($owner: String!, $repo: String!, $prNumber: Int!, $userLinkedOnly: Boolean!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $prNumber) {
      linked: closingIssuesReferences(first: $first, after: $after, userLinkedOnly: $userLinkedOnly) {
        nodes { id number title state url }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`,
	variables: Schema.Struct({
		owner: Schema.String,
		repo: Schema.String,
		prNumber: Schema.Number,
		userLinkedOnly: Schema.Boolean,
		first: Schema.Number,
		after: Schema.NullOr(Schema.String),
	}),
	response: Schema.Struct({
		repository: Schema.Struct({
			pullRequest: Schema.Struct({
				linked: Schema.Struct({ nodes: Schema.Array(Schema.NullOr(IssueNodes)), pageInfo: GraphQL.PageInfo }),
			}),
		}),
	}),
});

const CrossReferencedResponse = Schema.Struct({
	repository: Schema.Struct({
		nameWithOwner: Schema.optionalKey(Schema.String),
		issue: Schema.Struct({
			timelineItems: Schema.Struct({
				nodes: Schema.Array(
					Schema.NullOr(
						Schema.Struct({
							source: Schema.optionalKey(
								Schema.Struct({
									__typename: Schema.optionalKey(Schema.String),
									number: Schema.optionalKey(Schema.Int),
									repository: Schema.optionalKey(Schema.Struct({ nameWithOwner: Schema.String })),
								}),
							),
						}),
					),
				),
				pageInfo: GraphQL.PageInfo,
			}),
		}),
	}),
});

const CrossReferencedDocument = GraphQL.makeDocument({
	name: "issueCrossReferences",
	document: `query ($owner: String!, $repo: String!, $issueNumber: Int!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner
    issue(number: $issueNumber) {
      timelineItems(first: $first, after: $after, itemTypes: CROSS_REFERENCED_EVENT) {
        nodes {
          __typename
          ... on CrossReferencedEvent { source { __typename ... on PullRequest { number repository { nameWithOwner } } } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`,
	variables: Schema.Struct({
		owner: Schema.String,
		repo: Schema.String,
		issueNumber: Schema.Number,
		first: Schema.Number,
		after: Schema.NullOr(Schema.String),
	}),
	response: CrossReferencedResponse,
});

/**
 * A label a repository defines.
 *
 * @public
 */
export class Label extends Schema.Class<Label>("LabelInfo")({
	/** The name, as the repository spells it. */
	name: Schema.String,
	/** Six hexadecimal digits, without a `#`. */
	color: Schema.String,
	/** Empty when the label has no description. */
	description: Schema.String,
}) {}

/**
 * Options for {@link GitHubIssue.Shape.list}.
 *
 * @public
 */
export interface ListOptions {
	/** Only issues in this state. Unset, GitHub lists the open ones. */
	readonly state?: "open" | "closed" | "all" | undefined;
	/** Only issues that have all of these labels. */
	readonly labels?: ReadonlyArray<string> | undefined;
	/** How far to page. Unset, every page. */
	readonly page?: PageOptions | undefined;
}

/**
 * Read, list, close and comment on issues, and resolve the issues a pull
 * request closes.
 *
 * @public
 */
export interface Shape {
	/** Read one issue. Fails `notFound` when it does not exist. */
	readonly get: (number: number) => Effect.Effect<Info, GitHubError.GitHubError, Repo>;
	/**
	 * List issues, paginated. `state` is omitted from the request when unset, so GitHub's default applies.
	 *
	 * @remarks
	 * GitHub's issues endpoint also returns pull requests; this does not filter them out.
	 */
	readonly list: (options?: ListOptions) => Effect.Effect<ReadonlyArray<Info>, GitHubError.GitHubError, Repo>;
	/** Close an issue. `reason` is sent as `state_reason` when given; unset, GitHub chooses. */
	readonly close: (
		number: number,
		reason?: "completed" | "not_planned",
	) => Effect.Effect<void, GitHubError.GitHubError, Repo>;
	/**
	 * Read one label of the repository by name, or `Option.none()` when it has none of that name.
	 *
	 * @remarks
	 * Adding a label GitHub does not know to an issue or a pull request creates
	 * it, so ask first to add only labels that exist. GitHub compares names
	 * without case, and answers a repository the token cannot see as it answers
	 * a missing label, so that reads as `none` too. An empty name, `.` and `..`
	 * fail `kind: "refused"` with nothing sent.
	 */
	readonly label: (name: string) => Effect.Effect<Option.Option<Label>, GitHubError.GitHubError, Repo>;
	/** Post a comment and return its id. */
	readonly comment: (number: number, body: string) => Effect.Effect<number, GitHubError.GitHubError, Repo>;
	/**
	 * Post a marked comment once: create it, or skip if it already exists.
	 *
	 * @remarks
	 * Create-or-skip, **never edit** — the counterpart to
	 * `PullRequestComment.upsert`, which edits in place. The marker is appended
	 * to the body exactly as `upsert` formats it, so a comment either member
	 * writes stays findable by the other.
	 *
	 * The check-then-create is **not atomic** — GitHub offers no conditional
	 * create, so two callers racing the same issue can both observe no marker
	 * and both post. The guard is idempotence across *sequential* invocations
	 * (a re-run workflow, the motivating case), not mutual exclusion across
	 * concurrent ones; a caller needing the latter must serialize externally.
	 *
	 * The existence check is the comment itself: the issue's comments are
	 * paginated and the first body carrying the marker means skip. That is the
	 * guard {@link GitHubIssue.Shape.isCrossReferencedBy}'s docstring tells you
	 * to build — an issue reached via `linkedIssues` is cross-referenced from
	 * the outset, so only the marker answers "have I commented yet?".
	 */
	readonly commentOnce: (
		issueNumber: number,
		marker: CommentMarker,
		body: string,
	) => Effect.Effect<CommentOnceResult, GitHubError.GitHubError, Repo>;
	/**
	 * Every issue a pull request closes, however many, with `userLinked` telling you who linked them.
	 *
	 * @remarks
	 * An issue GitHub answers as `null` is left out.
	 */
	readonly linkedIssues: (prNumber: number) => Effect.Effect<ReadonlyArray<Linked>, GraphQL.GitHubGraphQLError, Repo>;
	/**
	 * Has this repository's pull request `prNumber` already been cross-referenced on this issue?
	 *
	 * @remarks
	 * A pull request of another repository can be cross-referenced too, and one
	 * with the same number is not a match.
	 *
	 * An idempotence guard over the issue's timeline, so that re-running a
	 * workflow does not comment twice. It reads the timeline from its start and
	 * stops at the first match, so `false` means the whole timeline was read. An
	 * entry GitHub answers as `null` is passed over, and is no match.
	 *
	 * Two hazards before building on it:
	 *
	 * - **An issue obtained from `linkedIssues(pr)` answers `true` from the
	 *   outset** — the closing link itself puts a cross-reference on the
	 *   issue's timeline. As a "have I commented yet?" guard on those issues
	 *   the answer is always yes, and the comment is never posted. Guard a
	 *   comment by looking for the comment (a marker in its body), not for a
	 *   cross-reference.
	 * - **It observes `CROSS_REFERENCED_EVENT` only, not `ConnectedEvent`** —
	 *   an issue a human attached through the sidebar's Development section is
	 *   connected, not cross-referenced, and reads `false` here even though
	 *   GitHub's UI shows the link.
	 */
	readonly isCrossReferencedBy: (
		issueNumber: number,
		prNumber: number,
	) => Effect.Effect<boolean, GraphQL.GitHubGraphQLError, Repo>;
}

/**
 * Read, list, close and comment on issues, and resolve the issues a pull
 * request closes.
 *
 * @remarks
 * Provide it with {@link GitHubIssue.layer}, which needs a `GitHubClient`; each
 * method also needs a `Repo` in `R`.
 *
 * @example
 * ```ts
 * import { GitHubIssue } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const closeWontFix = (number: number) =>
 *   Effect.gen(function* () {
 *     const issues = yield* GitHubIssue.GitHubIssue;
 *     yield* issues.comment(number, "Closing as not planned.");
 *     yield* issues.close(number, "not_planned");
 *   });
 * ```
 *
 * @public
 */
export class GitHubIssue extends Context.Service<GitHubIssue, Shape>()("@effected/github/GitHubIssue") {}

/**
 * The live service, built over a `GitHubClient`.
 *
 * @public
 */
export const layer: Layer.Layer<GitHubIssue, never, GitHubClient> = Layer.effect(
	GitHubIssue,
	Effect.map(GitHubClient, (client) => make(client)),
);

/**
 * An in-memory double; an unstubbed member dies when run, naming itself.
 *
 * @public
 */
export const makeTest = (overrides: Partial<Shape> = {}): Shape => ({
	get: overrides.get ?? (() => dies("get")),
	list: overrides.list ?? (() => dies("list")),
	close: overrides.close ?? (() => dies("close")),
	label: overrides.label ?? (() => dies("label")),
	comment: overrides.comment ?? (() => dies("comment")),
	commentOnce: overrides.commentOnce ?? (() => dies("commentOnce")),
	linkedIssues: overrides.linkedIssues ?? (() => dies("linkedIssues")),
	isCrossReferencedBy: overrides.isCrossReferencedBy ?? (() => dies("isCrossReferencedBy")),
});

/**
 * {@link GitHubIssue.makeTest} behind a `Layer`.
 *
 * @public
 */
export const layerTest = (overrides: Partial<Shape> = {}): Layer.Layer<GitHubIssue> =>
	Layer.succeed(GitHubIssue, makeTest(overrides));

const dies = unstubbed("GitHubIssue.makeTest");

const LabelResponse = Schema.Struct({
	name: Schema.String,
	color: Schema.String,
	description: Schema.optionalKey(Schema.NullOr(Schema.String)),
});

/** GitHub sends a label as either a string or an object; callers want the name. */
const labelNames = (labels: ReadonlyArray<string | { name?: string | undefined }>): ReadonlyArray<string> =>
	labels.flatMap((label) => (typeof label === "string" ? [label] : label.name !== undefined ? [label.name] : []));

interface RawIssue {
	readonly number: number;
	readonly title: string;
	readonly state: string;
	readonly labels: ReadonlyArray<string | { name?: string | undefined }>;
	readonly html_url: string;
	readonly node_id: string;
}

const project = (raw: RawIssue): Info =>
	Info.make({
		number: raw.number,
		title: raw.title,
		state: raw.state === "closed" ? "closed" : "open",
		labels: labelNames(raw.labels),
		url: raw.html_url,
		nodeId: raw.node_id,
	});

const make = (client: GitHubClient["Service"]): Shape => ({
	get: Effect.fn("effected.github.GitHubIssue.get")(function* (number: number) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.issueNumber]: number });
		const raw = yield* client.request("GET /repos/{owner}/{repo}/issues/{issue_number}", {
			owner,
			repo,
			issue_number: number,
		});
		return project(raw);
	}, SpanSeal.seal),

	list: Effect.fn("effected.github.GitHubIssue.list")(function* (options?: ListOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });
		const raw = yield* client.paginate(
			"GET /repos/{owner}/{repo}/issues",
			{
				owner,
				repo,
				...(options?.state !== undefined ? { state: options.state } : {}),
				...(options?.labels !== undefined ? { labels: options.labels.join(",") } : {}),
			},
			options?.page,
		);
		return raw.map(project);
	}, SpanSeal.seal),

	close: Effect.fn("effected.github.GitHubIssue.close")(function* (
		number: number,
		reason?: "completed" | "not_planned",
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.issueNumber]: number });
		yield* client.request("PATCH /repos/{owner}/{repo}/issues/{issue_number}", {
			owner,
			repo,
			issue_number: number,
			state: "closed",
			...(reason !== undefined ? { state_reason: reason } : {}),
		});
	}, SpanSeal.seal),

	label: Effect.fn("effected.github.GitHubIssue.label")(function* (name: string) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });
		// Each of these makes the URL of another route: a dot segment is never percent-encoded.
		if (name === "" || name === "." || name === "..") {
			return yield* GitHubError.refused("GitHubIssue.label", "a label's name is not empty, `.` or `..`");
		}
		return yield* client
			.requestDecoded("GET /repos/{owner}/{repo}/labels/{name}", { owner, repo, name }, LabelResponse)
			.pipe(
				Effect.map(({ description, ...label }) =>
					Option.some(Label.make({ ...label, description: description ?? "" })),
				),
				Effect.catchIf(GitHubError.hasKind("notFound"), () => Effect.succeed(Option.none<Label>())),
			);
	}, SpanSeal.seal),

	comment: Effect.fn("effected.github.GitHubIssue.comment")(function* (number: number, body: string) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.issueNumber]: number });
		const created = yield* client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", {
			owner,
			repo,
			issue_number: number,
			body,
		});
		return numericId(created.id);
	}, SpanSeal.seal),

	commentOnce: Effect.fn("effected.github.GitHubIssue.commentOnce")(function* (
		issueNumber: number,
		marker: CommentMarker,
		body: string,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.issueNumber]: issueNumber,
			[Attr.marker]: marker.key,
		});
		const comments = yield* client.paginate("GET /repos/{owner}/{repo}/issues/{issue_number}/comments", {
			owner,
			repo,
			issue_number: issueNumber,
		});
		const existing = comments.find((comment) => marker.matches(comment.body ?? ""));
		if (existing !== undefined) {
			return CommentOnceResult.make({
				wrote: false,
				comment: CommentRecord.make({ id: numericId(existing.id), body: existing.body ?? "", url: existing.html_url }),
			});
		}
		const created = yield* client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", {
			owner,
			repo,
			issue_number: issueNumber,
			body: `${body}\n\n${marker.html}`,
		});
		return CommentOnceResult.make({
			wrote: true,
			comment: CommentRecord.make({ id: numericId(created.id), body: created.body ?? "", url: created.html_url }),
		});
	}, SpanSeal.seal),

	linkedIssues: Effect.fn("effected.github.GitHubIssue.linkedIssues")(function* (prNumber: number) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.pullNumber]: prNumber });
		const result = yield* client.graphql(LinkedIssuesDocument, { owner, repo, prNumber });
		const { allLinked, manuallyLinked } = result.repository.pullRequest;
		const every = (page: typeof LinkedIssuesPage.Type, userLinkedOnly: boolean) =>
			page.pageInfo.hasNextPage
				? GraphQL.paginateConnection(
						client,
						LinkedIssuesPagesDocument,
						{ owner, repo, prNumber, userLinkedOnly },
						(data) => data.repository.pullRequest.linked,
					)
				: Effect.succeed(page.nodes.filter(Predicate.isNotNullish));
		const all = yield* every(allLinked, false);
		const manual = new Set((yield* every(manuallyLinked, true)).map((node) => node.number));
		return all.map((node) =>
			Linked.make({
				number: node.number,
				title: node.title,
				state: node.state,
				url: node.url,
				nodeId: node.id,
				userLinked: manual.has(node.number),
			}),
		);
	}, SpanSeal.seal),

	isCrossReferencedBy: Effect.fn("effected.github.GitHubIssue.isCrossReferencedBy")(function* (
		issueNumber: number,
		prNumber: number,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.issueNumber]: issueNumber,
			[Attr.pullNumber]: prNumber,
		});
		const found = yield* GraphQL.paginateConnectionStream(
			client,
			CrossReferencedDocument,
			{ owner, repo, issueNumber },
			({ repository }) => {
				// GitHub answers for a renamed repository under its new name, which is the one a source carries.
				const own = (repository.nameWithOwner ?? `${owner}/${repo}`).toLowerCase();
				const { nodes, pageInfo } = repository.issue.timelineItems;
				return {
					nodes: nodes.filter((node) => {
						const source = node?.source;
						return (
							source?.__typename === "PullRequest" &&
							source.number === prNumber &&
							source.repository?.nameWithOwner.toLowerCase() === own
						);
					}),
					pageInfo,
				};
			},
			// Stops asking for pages at the first match.
		).pipe(Stream.runHead);
		return Option.isSome(found);
	}, SpanSeal.seal),
});
