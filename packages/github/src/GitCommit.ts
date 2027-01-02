import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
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
 * One entry of a tree read by {@link GitCommit.Shape.readTree}.
 *
 * @public
 */
export class TreeEntry extends Schema.Class<TreeEntry>("TreeEntry")({
	/** The path from the root of the tree that was read. */
	path: Schema.String,
	/**
	 * Git's file mode: `"100644"` a file, `"100755"` an executable file,
	 * `"120000"` a symbolic link, `"040000"` a directory, `"160000"` a
	 * submodule. An old repository can hold others, so it is a plain string.
	 */
	mode: Schema.String,
	/** `"blob"` a file or a symbolic link, `"tree"` a directory, `"commit"` a submodule. */
	type: Schema.Literals(["blob", "tree", "commit"]),
	/** The sha of the entry's own object. */
	sha: Schema.String,
	/** A blob's size in bytes. */
	size: Schema.optionalKey(Schema.Int),
}) {}

/**
 * GitHub cut a tree off, so what it sent is not all of it.
 *
 * @remarks
 * A failure and not a flag, because a file past the cut would look absent. Read
 * the tree one directory at a time instead, with `recursive: false`.
 *
 * @public
 */
export class TreeTruncatedError extends Schema.TaggedError<TreeTruncatedError>()("TreeTruncatedError", {
	/** The sha or ref that was read. */
	tree: Schema.String,
}) {
	override get message(): string {
		return `GitHub cut off the tree of ${this.tree}: it holds more entries than one response carries`;
	}
}

/**
 * Options for {@link GitCommit.Shape.readTree}.
 *
 * @public
 */
export interface ReadTreeOptions {
	/** `false` reads only the entries directly in the tree. Unset, every level is read. */
	readonly recursive?: boolean | undefined;
}

/**
 * What {@link GitCommit.Shape.createTree} builds.
 *
 * @public
 */
export interface CreateTreeOptions {
	/** The files to write and to remove. */
	readonly changes: ReadonlyArray<FileChange>;
	/**
	 * The sha of the tree to change, such as {@link GitCommit.CommitRef.treeSha}. Unset,
	 * the new tree holds only what `changes` writes.
	 */
	readonly baseTree?: string | undefined;
}

/**
 * What {@link GitCommit.Shape.createCommit} creates.
 *
 * @public
 */
export interface CreateCommitOptions {
	/** The commit message. */
	readonly message: string;
	/** The sha of the tree the commit points at. */
	readonly tree: string;
	/** The parent commits' shas, in order; empty for a root commit. */
	readonly parents: ReadonlyArray<string>;
}

/**
 * What {@link GitCommit.Shape.commitFiles} commits, and where.
 *
 * @public
 */
export interface CommitFilesOptions {
	/** The branch to commit onto, which exists already. */
	readonly branch: string;
	/** The commit message. */
	readonly message: string;
	/** The files to write and to remove. */
	readonly changes: ReadonlyArray<FileChange>;
}

/**
 * Commits and trees in GitHub's Git Database API.
 *
 * @public
 */
export interface Shape {
	/** Read a commit's sha, tree and parents. */
	readonly get: (sha: string) => Effect.Effect<CommitRef, GitHubError.GitHubError, Repo>;
	/**
	 * Read every entry of a tree, with its mode.
	 *
	 * @remarks
	 * `tree` is a tree's sha, or a commit's sha, branch or tag, which names its
	 * root tree. Every level is read in one request, unless `recursive` is
	 * `false`, which reads the entries directly in the tree. A tree GitHub cuts
	 * off fails with {@link GitCommit.TreeTruncatedError}, so an entry that is missing from
	 * the answer is not in the tree.
	 */
	readonly readTree: (
		tree: string,
		options?: ReadTreeOptions,
	) => Effect.Effect<ReadonlyArray<TreeEntry>, GitHubError.GitHubError | TreeTruncatedError, Repo>;
	/** Build a tree, optionally on top of an existing one. */
	readonly createTree: (options: CreateTreeOptions) => Effect.Effect<string, GitHubError.GitHubError, Repo>;
	/**
	 * Create a commit object, returning its sha and its web URL.
	 *
	 * @remarks
	 * A reply with no `html_url` fails `kind: "decode"` **after the commit was
	 * created**; the `reason` names its sha. Do not create it again because of
	 * that failure.
	 */
	readonly createCommit: (options: CreateCommitOptions) => Effect.Effect<CreatedCommit, GitHubError.GitHubError, Repo>;
	/**
	 * Write `changes` onto `branch` as one commit, returning its sha and
	 * its web URL.
	 *
	 * @remarks
	 * The four-call sequence — read the branch, build a tree on its commit's
	 * tree, create the commit, move the ref — as one operation. The ref update is
	 * **not** forced: a branch that moved underneath you is a conflict worth
	 * hearing about, not one to overwrite.
	 *
	 * A reply with no `html_url` fails `kind: "decode"` **after the branch has
	 * moved onto the new commit**; the `reason` names its sha. Do not commit
	 * again because of that failure.
	 *
	 * **This is "commit onto a branch you own", not a rebase.** Putting a commit
	 * on top of *another* branch's head — the release-branch pattern — is a
	 * different operation, and it composes from the members above with no
	 * observable intermediate state: {@link GitCommit.Shape.get} the target head
	 * for its `treeSha`, {@link GitCommit.Shape.createTree} on it,
	 * {@link GitCommit.Shape.createCommit} with the target as parent, then one
	 * `GitBranch.upsert` straight to the finished commit. Do **not** spell a
	 * rebase as `upsert(branch, targetHead)` followed by `commitFiles`: between
	 * those calls the branch *is* the target head, an open pull request from it
	 * has an empty diff, and GitHub auto-closes PRs in that state.
	 */
	readonly commitFiles: (options: CommitFilesOptions) => Effect.Effect<CreatedCommit, GitHubError.GitHubError, Repo>;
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
 * import { GitCommit } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const writeNotes = Effect.gen(function* () {
 *   const commits = yield* GitCommit.GitCommit;
 *   return yield* commits.commitFiles({
 *     branch: "docs/notes",
 *     message: "docs: add notes",
 *     changes: [GitCommit.FileContent.make({ path: "NOTES.md", content: "# Notes\n" })],
 *   }); // the new commit's sha and htmlUrl
 * });
 * ```
 *
 * @public
 */
export class GitCommit extends Context.Service<GitCommit, Shape>()("@effected/github/GitCommit") {}

/**
 * The live service, built over a `GitHubClient`.
 *
 * @public
 */
export const layer: Layer.Layer<GitCommit, never, GitHubClient> = Layer.effect(
	GitCommit,
	Effect.map(GitHubClient, (client) => make(client)),
);

/**
 * An in-memory double; an unstubbed member dies when run, naming itself.
 *
 * @public
 */
export const makeTest = (overrides: Partial<Shape> = {}): Shape => ({
	get: overrides.get ?? (() => dies("get")),
	readTree: overrides.readTree ?? (() => dies("readTree")),
	createTree: overrides.createTree ?? (() => dies("createTree")),
	createCommit: overrides.createCommit ?? (() => dies("createCommit")),
	commitFiles: overrides.commitFiles ?? (() => dies("commitFiles")),
});

/**
 * {@link GitCommit.makeTest} behind a `Layer`.
 *
 * @public
 */
export const layerTest = (overrides: Partial<Shape> = {}): Layer.Layer<GitCommit> =>
	Layer.succeed(GitCommit, makeTest(overrides));

const dies = unstubbed("GitCommit.makeTest");

const TreeResponse = Schema.Struct({ tree: Schema.Array(TreeEntry), truncated: Schema.Boolean });

/** The Git Database tree entry for one change. */
const treeEntry = (change: FileChange) =>
	change._tag === "FileContent"
		? { path: change.path, mode: change.mode ?? ("100644" as const), type: "blob" as const, content: change.content }
		: // A null sha is how the Git Database API spells "remove this path".
			{ path: change.path, mode: "100644" as const, type: "blob" as const, sha: null };

const make = (client: GitHubClient["Service"]): Shape => {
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
	}, SpanSeal.seal);

	const readTree = Effect.fn("effected.github.GitCommit.readTree")(function* (tree: string, options?: ReadTreeOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.treeSha]: tree });
		// Decoded, because GitHub's types make `truncated` easy to miss. GitHub reads
		// ANY `recursive` value as true, so `false` leaves the parameter out.
		const read = yield* client.requestDecoded(
			"GET /repos/{owner}/{repo}/git/trees/{tree_sha}",
			{ owner, repo, tree_sha: tree, ...(options?.recursive === false ? {} : { recursive: "1" }) },
			TreeResponse,
		);
		return read.truncated ? yield* new TreeTruncatedError({ tree }) : read.tree;
	}, SpanSeal.seal);

	const createTree = Effect.fn("effected.github.GitCommit.createTree")(function* (options: CreateTreeOptions) {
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
	}, SpanSeal.seal);

	const createRaw = Effect.fn("effected.github.GitCommit.createCommit")(function* (options: CreateCommitOptions) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.treeSha]: options.tree });
		const commit = yield* client.request("POST /repos/{owner}/{repo}/git/commits", {
			owner,
			repo,
			message: options.message,
			tree: options.tree,
			parents: [...options.parents],
		});
		// Unvalidated: `commitFiles` must move the branch onto the commit before a
		// missing URL fails the call.
		return { sha: commit.sha, htmlUrl: commit.html_url as string | undefined };
	}, SpanSeal.seal);

	const commitFilesRaw = Effect.fn("effected.github.GitCommit.commitFiles")(function* (options: CommitFilesOptions) {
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
	}, SpanSeal.seal);

	/**
	 * The URL check, run after the work (and for `commitFiles`, the ref move) is
	 * done: a reply without `html_url` leaves a real commit, so the failure names it.
	 */
	const withUrl = (
		operation: string,
		created: { readonly sha: string; readonly htmlUrl: string | undefined },
	): Effect.Effect<CreatedCommit, GitHubError.GitHubError> =>
		typeof created.htmlUrl === "string"
			? Effect.succeed(CreatedCommit.make({ sha: created.sha, htmlUrl: created.htmlUrl }))
			: Effect.fail(
					GitHubError.decodeFailed(
						operation,
						`the commit ${created.sha} was created, but GitHub's reply carried no html_url`,
					),
				);

	return {
		get,
		readTree,
		createTree,
		createCommit: (options) =>
			Effect.flatMap(createRaw(options), (commit) => withUrl("GitCommit.createCommit", commit)),
		commitFiles: (options) =>
			Effect.flatMap(commitFilesRaw(options), (commit) => withUrl("GitCommit.commitFiles", commit)),
	};
};
