import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as GitHubError from "./githubError.js";

/**
 * How a file changed in a commit or a comparison.
 *
 * @public
 */
export const FileStatus = Schema.Literals([
	"added",
	"removed",
	"modified",
	"renamed",
	"copied",
	"changed",
	"unchanged",
]);

/**
 * One changed file.
 *
 * @public
 */
export class CommitFile extends Schema.Class<CommitFile>("CommitFile")({
	/** Repository-relative path, after any rename. */
	path: Schema.String,
	/** What happened to it. */
	status: FileStatus,
	/** Lines added. */
	additions: Schema.Int,
	/** Lines removed. */
	deletions: Schema.Int,
	/** The path before a rename or copy. */
	previousPath: Schema.optionalKey(Schema.String),
}) {}

/**
 * The minimum of GitHub's `diff-entry` payload the {@link CommitFile}
 * projection reads. The commit, comparison and pull request file endpoints all
 * answer with this wire shape.
 *
 * @internal
 */
export interface RawFile {
	readonly filename: string;
	readonly status: string;
	readonly additions: number;
	readonly deletions: number;
	readonly previous_filename?: string | undefined;
}

const isFileStatus = Schema.is(FileStatus);

/**
 * Project `diff-entry`s to {@link CommitFile}s, failing `decode` in
 * `operation`'s name on a status {@link FileStatus} does not list. Shared by
 * `GitHubCommit` and `PullRequest.listFiles`.
 *
 * @internal
 */
export const filesOf = (
	operation: string,
	files: ReadonlyArray<RawFile>,
): Effect.Effect<ReadonlyArray<CommitFile>, GitHubError.GitHubError> =>
	Effect.forEach(files, (raw) =>
		isFileStatus(raw.status)
			? Effect.succeed(
					CommitFile.make({
						path: raw.filename,
						status: raw.status,
						additions: raw.additions,
						deletions: raw.deletions,
						...(raw.previous_filename !== undefined ? { previousPath: raw.previous_filename } : {}),
					}),
				)
			: Effect.fail(
					GitHubError.decodeFailed(operation, `GitHub answered an unknown file status: ${JSON.stringify(raw.status)}`),
				),
	);
