/**
 * How far a paginated read goes, and the two usual answers.
 *
 * @packageDocumentation
 */

import * as Schema from "effect/Schema";

/**
 * How far a paginated read should go.
 *
 * It also says what a 409 on the first page means, in `firstPageConflict`.
 *
 * @remarks
 * `perPage` and `maxPages` are honored by every paginating method in this package. Unset,
 * a read requests 100-item pages and walks until GitHub stops.
 *
 * `perPage` is **validated, not clamped**: GitHub caps a page at 100 and
 * silently ignores anything larger, so a caller asking for 250 has a bug whose
 * arithmetic is already wrong. Failing at the boundary is cheaper than
 * discovering it in production.
 *
 * @public
 */
export class PageOptions extends Schema.Class<PageOptions>("PageOptions")({
	/** Items requested per page. GitHub's ceiling is 100. */
	perPage: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
	/** Stop after this many pages. Absent means "until GitHub stops". */
	maxPages: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThan(0))),
	/**
	 * What a 409 on the first page means: `"empty"`, the default, reads it as an
	 * empty list, and `"fail"` fails the read with it.
	 *
	 * @remarks
	 * A 409 is how GitHub answers a commit listing on an empty repository, so
	 * most callers want `"empty"`. The default holds on **every** route, whatever
	 * the 409 was about. Pass `"fail"` when the caller must not read "I do not
	 * know" as "there are none": a raw `client.paginate` of an attestation route
	 * answers an empty list on a 409 unless it asks for `"fail"`, which
	 * `Attestation.listForSubject` does.
	 *
	 * A 409 on any later page fails the read either way. `client.paginate` and
	 * `client.paginateStream` read this field, and so does a service's list that
	 * passes its `page` to them. A GraphQL connection walk and
	 * `GitHubCommit.changedFiles` do not: there a 409 always fails.
	 */
	firstPageConflict: Schema.optionalKey(Schema.Literals(["empty", "fail"])),
}) {}

/**
 * Reads every page, 100 at a time — GitHub's maximum page size.
 *
 * @public
 */
export const all: PageOptions = PageOptions.make({ perPage: 100 });

/**
 * Reads at most one page of `perPage` items.
 *
 * @remarks
 * The shape a "is there any?" or "give me the newest few" read wants, where
 * walking every page is waste.
 *
 * @public
 */
export const first = (perPage: number): PageOptions => PageOptions.make({ perPage, maxPages: 1 });

/**
 * The same options, asking a 409 on the first page to fail the read: `firstPageConflict` is `"fail"`.
 *
 * @remarks
 * Every other field is kept, and `options` itself is not changed. Use it when the caller must not read
 * "I do not know" as "there are none".
 *
 * @example
 * ```ts
 * import { GitHubClient, PageOptions } from "@effected/github";
 * import { Effect } from "effect";
 *
 * // An attestation hangs on no commit, so a 409 does not say that there are none.
 * const attestations = Effect.gen(function* () {
 *   const client = yield* GitHubClient.GitHubClient;
 *   return yield* client.paginate(
 *     "GET /repos/{owner}/{repo}/attestations/{subject_digest}",
 *     { owner: "octocat", repo: "hello-world", subject_digest: "sha256:abc" },
 *     PageOptions.failOnConflict(PageOptions.all),
 *   );
 * });
 * ```
 *
 * @public
 */
export const failOnConflict = (options: PageOptions): PageOptions =>
	PageOptions.make({ ...options, firstPageConflict: "fail" });
