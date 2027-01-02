/**
 * How a pull request is merged, in the kit's spelling and read from GitHub's.
 *
 * @packageDocumentation
 */

import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

/**
 * How a pull request is merged, in the kit's lowercase spelling.
 *
 * @remarks
 * The value `PullRequest.setAutoMerge` and `PullRequest.merge` take.
 *
 * @public
 */
export const MergeMethod = Schema.Literals(["merge", "squash", "rebase"]);

/** How a pull request is merged, in the kit's lowercase spelling. @public */
export type MergeMethod = (typeof MergeMethod.literals)[number];

/**
 * GitHub's capitalized merge method (`MERGE`, `SQUASH`, `REBASE`) decoded into
 * {@link MergeMethod.(MergeMethod:variable)}.
 *
 * @remarks
 * GitHub spells the method in capitals in GraphQL's `PullRequestMergeMethod`
 * and in a merge-queue rule's `merge_method`. Decoding through this lets a
 * value read from either go straight into `PullRequest.setAutoMerge`; encoding
 * turns it back into GitHub's capitals.
 *
 * @public
 */
export const FromGitHub = Schema.Literals(["MERGE", "SQUASH", "REBASE"]).pipe(
	Schema.decodeTo(
		MergeMethod,
		SchemaTransformation.transform({
			decode: (method) => (method === "MERGE" ? "merge" : method === "SQUASH" ? "squash" : "rebase"),
			encode: (method) => (method === "merge" ? "MERGE" : method === "squash" ? "SQUASH" : "REBASE"),
		}),
	),
);
