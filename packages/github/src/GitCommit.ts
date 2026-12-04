import { Context, Effect, Layer, Schema } from "effect";
import { GitHubClient } from "./GitHubClient.js";
import { GitHubError } from "./GitHubError.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { Repo } from "./Repo.js";

/**
 * A blob's file mode, as the Git Database API spells it.
 *
 * @public
 */
export const FileMode = Schema.Literals(["100644", "100755", "120000"]);

/**
 * A file to write in a commit.
 *
 * @public
 */
export class FileContent extends Schema.TaggedClass<FileContent>()("FileContent", {
	/** Repository-relative path. */
	path: Schema.NonEmptyString,
	/** The file's new contents. */
	content: Schema.String,
	/** Defaults to a regular file. */
	mode: Schema.optionalKey(FileMode),
}) {}

/**
 * A file to remove in a commit.
 *
 * @public
 */
export class FileDeletion extends Schema.TaggedClass<FileDeletion>()("FileDeletion", {
	/** Repository-relative path. */
	path: Schema.NonEmptyString,
}) {}

/**
 * One change in a commit.
 *
 * @public
 */
export const FileChange = Schema.Union([FileContent, FileDeletion]);

/** One change in a commit. @public */
export type FileChange = FileContent | FileDeletion;

/**
 * A commit, projected to the three fields callers actually use.
 *
 * @remarks
 * `treeSha` is here because the Git Data API's `base_tree` wants a tree SHA,
 * not a commit SHA.
 *
 * @public
 */
export class CommitRef extends Schema.Class<CommitRef>("CommitRef")({
	/** The commit's own sha. */
	sha: Schema.String,
	/** The tree the commit points at — what `baseTree` wants. */
	treeSha: Schema.String,
	/** Parent commit shas, in order. */
	parents: Schema.Array(Schema.String),
}) {}

/**
 * A commit just created through the Git Database API: its sha and the URL
 * GitHub reports for viewing it.
 *
 * @remarks
 * `htmlUrl` is the `html_url` of the creation reply, so it carries the right
 * host on GitHub Enterprise Server with no host arithmetic.
 *
 * @public
 */
export class CreatedCommit extends Schema.Class<CreatedCommit>("CreatedCommit")({
	/** The new commit's sha. */
	sha: Schema.String,
	/** The commit's web URL, as GitHub reported it. */
	htmlUrl: Schema.String,
}) {}

/**
 * Commits and trees in GitHub's Git Database API.
 *
 * @public
 */
export interface GitCommitShape {
	/** Read a commit's sha, tree and parents. */
	readonly get: (sha: string) => Effect.Effect<CommitRef, GitHubError, Repo>;
	/** Build a tree, optionally on top of an existing one. */
	readonly createTree: (options: {
		readonly changes: ReadonlyArray<FileChange>;
		readonly baseTree?: string | undefined;
	}) => Effect.Effect<string, GitHubError, Repo>;
	/** Create a commit object. */
	readonly createCommit: (options: {
		readonly message: string;
		readonly tree: string;
		readonly parents: ReadonlyArray<string>;
	}) => Effect.Effect<string, GitHubError, Repo>;
	/** {@link GitCommitShape.createCommit}, also returning the commit's `html_url`. */
	readonly createCommitWithUrl: (options: {
		readonly message: string;
		readonly tree: string;
		readonly parents: ReadonlyArray<string>;
	}) => Effect.Effect<CreatedCommit, GitHubError, Repo>;
	/**
	 * Write `changes` onto `branch` as one commit, returning its sha.
	 *
	 * @remarks
	 * The four-call sequence — read the branch, build a tree on its commit's
	 * tree, create the commit, move the ref — as one operation. The ref update is
	 * **not** forced: a branch that moved underneath you is a conflict worth
	 * hearing about, not one to overwrite.
	 *
	 * **This is "commit onto a branch you own", not a rebase.** Putting a commit
	 * on top of *another* branch's head — the release-branch pattern — is a
	 * different operation, and it composes from the members above with no
	 * observable intermediate state: {@link GitCommitShape.get} the target head
	 * for its `treeSha`, {@link GitCommitShape.createTree} on it,
	 * {@link GitCommitShape.createCommit} with the target as parent, then one
	 * `GitBranch.upsert` straight to the finished commit. Do **not** spell a
	 * rebase as `upsert(branch, targetHead)` followed by `commitFiles`: between
	 * those calls the branch *is* the target head, an open pull request from it
	 * has an empty diff, and GitHub auto-closes PRs in that state.
	 */
	readonly commitFiles: (options: {
		readonly branch: string;
		readonly message: string;
		readonly changes: ReadonlyArray<FileChange>;
	}) => Effect.Effect<string, GitHubError, Repo>;
	/** {@link GitCommitShape.commitFiles}, also returning the commit's `html_url`. */
	readonly commitFilesWithUrl: (options: {
		readonly branch: string;
		readonly message: string;
		readonly changes: ReadonlyArray<FileChange>;
	}) => Effect.Effect<CreatedCommit, GitHubError, Repo>;
}

/**
 * Read commits and build trees and commits through GitHub's Git Database API,
 * including a one-call "commit these files onto a branch".
 *
 * @remarks
 * Provide it with {@link GitCommit.layer}, which needs a `GitHubClient`; each
 * method also needs a `Repo` in `R`. No local git runs: this is the REST API,
 * not `@effected/git`.
 *
 * @example
 * ```ts
 * import { FileContent, GitCommit } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const writeNotes = Effect.gen(function* () {
 *   const commits = yield* GitCommit;
 *   return yield* commits.commitFiles({
 *     branch: "docs/notes",
 *     message: "docs: add notes",
 *     changes: [FileContent.make({ path: "NOTES.md", content: "# Notes\n" })],
 *   }); // the new commit's sha
 * });
 * ```
 *
 * @public
 */
export class GitCommit extends Context.Service<GitCommit, GitCommitShape>()("@effected/github/GitCommit") {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<GitCommit, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<GitCommitShape> = {}): GitCommitShape => ({
		get: overrides.get ?? (() => dies("get")),
		createTree: overrides.createTree ?? (() => dies("createTree")),
		createCommit: overrides.createCommit ?? (() => dies("createCommit")),
		createCommitWithUrl: overrides.createCommitWithUrl ?? (() => dies("createCommitWithUrl")),
		commitFiles: overrides.commitFiles ?? (() => dies("commitFiles")),
		commitFilesWithUrl: overrides.commitFilesWithUrl ?? (() => dies("commitFilesWithUrl")),
	});

	/** {@link GitCommit.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<GitCommitShape> = {}): Layer.Layer<GitCommit> =>
		Layer.succeed(GitCommit, GitCommit.makeTest(overrides));
}

const dies = unstubbed("GitCommit.makeTest");

/** The Git Database tree entry for one change. */
const treeEntry = (change: FileChange) =>
	change._tag === "FileContent"
		? { path: change.path, mode: change.mode ?? ("100644" as const), type: "blob" as const, content: change.content }
		: // A null sha is how the Git Database API spells "remove this path".
			{ path: change.path, mode: "100644" as const, type: "blob" as const, sha: null };

const make = (client: GitHubClient["Service"]): GitCommitShape => {
	const get = Effect.fn("effected.github.GitCommit.get")(function* (sha: string) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.sha]: sha });
		const commit = yield* client.request("GET /repos/{owner}/{repo}/git/commits/{commit_sha}", {
			owner,
			repo,
			commit_sha: sha,
		});
		return CommitRef.make({
			sha: commit.sha,
			treeSha: commit.tree.sha,
			parents: commit.parents.map((parent) => parent.sha),
		});
	});

	const createTree = Effect.fn("effected.github.GitCommit.createTree")(function* (options: {
		readonly changes: ReadonlyArray<FileChange>;
		readonly baseTree?: string | undefined;
	}) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.changeCount]: options.changes.length,
		});
		const tree = yield* client.request("POST /repos/{owner}/{repo}/git/trees", {
			owner,
			repo,
			tree: options.changes.map(treeEntry),
			...(options.baseTree !== undefined ? { base_tree: options.baseTree } : {}),
		});
		return tree.sha;
	});

	const createRaw = Effect.fn("effected.github.GitCommit.createCommit")(function* (options: {
		readonly message: string;
		readonly tree: string;
		readonly parents: ReadonlyArray<string>;
	}) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.treeSha]: options.tree });
		const commit = yield* client.request("POST /repos/{owner}/{repo}/git/commits", {
			owner,
			repo,
			message: options.message,
			tree: options.tree,
			parents: [...options.parents],
		});
		// Unvalidated: the sha-only members must not start failing on a reply
		// that carries a sha and no URL. Only the `WithUrl` members check it.
		return { sha: commit.sha, htmlUrl: commit.html_url as string | undefined };
	});

	const commitFilesRaw = Effect.fn("effected.github.GitCommit.commitFiles")(function* (options: {
		readonly branch: string;
		readonly message: string;
		readonly changes: ReadonlyArray<FileChange>;
	}) {
		const { owner, repo } = yield* Repo;
		const short = options.branch.replace(/^refs\/heads\//, "").replace(/^heads\//, "");
		yield* Effect.annotateCurrentSpan({
			[Attr.owner]: owner,
			[Attr.repo]: repo,
			[Attr.branch]: short,
			[Attr.changeCount]: options.changes.length,
		});
		const ref = yield* client.request("GET /repos/{owner}/{repo}/git/ref/{ref}", {
			owner,
			repo,
			ref: `heads/${short}`,
		});
		const head = yield* get(ref.object.sha);
		const tree = yield* createTree({ changes: options.changes, baseTree: head.treeSha });
		const commit = yield* createRaw({ message: options.message, tree, parents: [head.sha] });
		yield* client.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", {
			owner,
			repo,
			ref: `heads/${short}`,
			sha: commit.sha,
			force: false,
		});
		return commit;
	});

	/**
	 * The URL check, run after the work (and for `commitFiles`, the ref move) is
	 * done: a reply without `html_url` leaves a real commit, so the failure names it.
	 */
	const withUrl = (
		operation: string,
		created: { readonly sha: string; readonly htmlUrl: string | undefined },
	): Effect.Effect<CreatedCommit, GitHubError> =>
		typeof created.htmlUrl === "string"
			? Effect.succeed(CreatedCommit.make({ sha: created.sha, htmlUrl: created.htmlUrl }))
			: Effect.fail(
					GitHubError.decode(
						operation,
						`the commit ${created.sha} was created, but GitHub's reply carried no html_url`,
					),
				);

	return {
		get,
		createTree,
		createCommit: (options) => Effect.map(createRaw(options), (commit) => commit.sha),
		createCommitWithUrl: (options) =>
			Effect.flatMap(createRaw(options), (commit) => withUrl("GitCommit.createCommitWithUrl", commit)),
		commitFiles: (options) => Effect.map(commitFilesRaw(options), (commit) => commit.sha),
		commitFilesWithUrl: (options) =>
			Effect.flatMap(commitFilesRaw(options), (commit) => withUrl("GitCommit.commitFilesWithUrl", commit)),
	};
};
