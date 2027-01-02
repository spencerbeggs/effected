import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import type { GitHubError } from "./GitHubError.js";
import { numericId } from "./internal/ids.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import type { PageOptions } from "./PageOptions.js";
import { Repo } from "./Repo.js";

/**
 * The hidden marker that makes a comment findable again.
 *
 * @remarks
 * The marker is `<!-- namespace:key -->`, an HTML comment appended to the body.
 * The namespace is the caller's, so the library has no opinion about whose
 * comments these are, and a marker is testable without a client.
 *
 * @public
 */
export class CommentMarker extends Schema.Class<CommentMarker>("CommentMarker")({
	/** Whose comments these are, e.g. your action's name. */
	namespace: Schema.NonEmptyString,
	/** Which comment, within that namespace. */
	key: Schema.NonEmptyString,
}) {
	/** The HTML comment appended to a body so the comment can be found again. */
	get html(): string {
		return `<!-- ${this.namespace}:${this.key} -->`;
	}

	/** Does this body carry the marker? */
	matches(body: string): boolean {
		return body.includes(this.html);
	}
}

/**
 * A comment this package wrote or found: its id, body and web URL.
 *
 * @public
 */
export class CommentRecord extends Schema.Class<CommentRecord>("CommentRecord")({
	id: Schema.Int,
	body: Schema.String,
	url: Schema.String,
}) {}

/**
 * Post, update, find and delete comments on a pull request or issue, including
 * a "sticky" comment kept current through a marker.
 *
 * @public
 */
export interface PullRequestCommentShape {
	/** Post a new comment. */
	readonly create: (issueNumber: number, body: string) => Effect.Effect<CommentRecord, GitHubError, Repo>;
	/**
	 * Update the marked comment if there is one, or post it.
	 *
	 * @remarks
	 * The marker is appended to the body, so a comment written by `upsert` is
	 * always findable by the same marker afterwards.
	 */
	readonly upsert: (
		issueNumber: number,
		marker: CommentMarker,
		body: string,
	) => Effect.Effect<CommentRecord, GitHubError, Repo>;
	/**
	 * Find the marked comment.
	 *
	 * @remarks
	 * **Paginates**, so the marker is found on a busy pull request too; pass
	 * `page` to bound the walk.
	 */
	readonly find: (
		issueNumber: number,
		marker: CommentMarker,
		options?: { readonly page?: PageOptions | undefined },
	) => Effect.Effect<Option.Option<CommentRecord>, GitHubError, Repo>;
	/** Delete a comment by id. */
	readonly delete: (commentId: number) => Effect.Effect<void, GitHubError, Repo>;
}

/**
 * Post, update, find and delete comments on a pull request or issue, including
 * a "sticky" comment kept current through a `CommentMarker`.
 *
 * @remarks
 * Provide it with {@link PullRequestComment.layer}, which needs a `GitHubClient`;
 * each method also needs a `Repo` in `R`.
 *
 * @example
 * ```ts
 * import { CommentMarker, PullRequestComment } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const marker = CommentMarker.make({ namespace: "my-action", key: "report" });
 *
 * const report = (pullNumber: number, body: string) =>
 *   Effect.gen(function* () {
 *     const comments = yield* PullRequestComment;
 *     return yield* comments.upsert(pullNumber, marker, body); // edits the marked comment in place
 *   });
 * ```
 *
 * @public
 */
export class PullRequestComment extends Context.Service<PullRequestComment, PullRequestCommentShape>()(
	"@effected/github/PullRequestComment",
) {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<PullRequestComment, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<PullRequestCommentShape> = {}): PullRequestCommentShape => ({
		create: overrides.create ?? (() => dies("create")),
		upsert: overrides.upsert ?? (() => dies("upsert")),
		find: overrides.find ?? (() => dies("find")),
		delete: overrides.delete ?? (() => dies("delete")),
	});

	/** {@link PullRequestComment.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<PullRequestCommentShape> = {}): Layer.Layer<PullRequestComment> =>
		Layer.succeed(PullRequestComment, PullRequestComment.makeTest(overrides));
}

const dies = unstubbed("PullRequestComment.makeTest");

const recordOf = (raw: { id: number | bigint; body?: string | null; html_url: string }): CommentRecord =>
	CommentRecord.make({ id: numericId(raw.id), body: raw.body ?? "", url: raw.html_url });

const make = (client: GitHubClient["Service"]): PullRequestCommentShape => {
	const create = Effect.fn("effected.github.PullRequestComment.create")(function* (issueNumber: number, body: string) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.issueNumber]: issueNumber });
		const created = yield* client.request("POST /repos/{owner}/{repo}/issues/{issue_number}/comments", {
			owner,
			repo,
			issue_number: issueNumber,
			body,
		});
		return recordOf(created);
	}, SpanSeal.seal);

	const find = Effect.fn("effected.github.PullRequestComment.find")(function* (
		issueNumber: number,
		marker: CommentMarker,
		options?: { readonly page?: PageOptions | undefined },
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.issueNumber]: issueNumber,
			[Attr.marker]: marker.key,
		});
		const comments = yield* client.paginate(
			"GET /repos/{owner}/{repo}/issues/{issue_number}/comments",
			{ owner, repo, issue_number: issueNumber },
			options?.page,
		);
		const found = comments.find((comment) => marker.matches(comment.body ?? ""));
		return found === undefined ? Option.none() : Option.some(recordOf(found));
	}, SpanSeal.seal);

	return {
		create,
		find,

		upsert: Effect.fn("effected.github.PullRequestComment.upsert")(function* (
			issueNumber: number,
			marker: CommentMarker,
			body: string,
		) {
			const { owner, repo } = yield* Repo;
			const marked = `${body}\n\n${marker.html}`;
			const existing = yield* find(issueNumber, marker);
			if (Option.isNone(existing)) {
				return yield* create(issueNumber, marked);
			}
			const updated = yield* client.request("PATCH /repos/{owner}/{repo}/issues/comments/{comment_id}", {
				owner,
				repo,
				comment_id: existing.value.id,
				body: marked,
			});
			return recordOf(updated);
		}, SpanSeal.seal),

		delete: Effect.fn("effected.github.PullRequestComment.delete")(function* (commentId: number) {
			const { owner, repo } = yield* Repo;
			yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.commentId]: commentId });
			yield* client.request("DELETE /repos/{owner}/{repo}/issues/comments/{comment_id}", {
				owner,
				repo,
				comment_id: commentId,
			});
		}, SpanSeal.seal),
	};
};
