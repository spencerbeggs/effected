import type * as ResponseBody from "@effected/http/ResponseBody";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import type { GitHubError } from "./GitHubError.js";
import { downloadOf } from "./internal/downloads.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { Repo } from "./Repo.js";

/**
 * The artifact existed and its bytes are gone: it expired, or it was deleted (410).
 *
 * @remarks
 * Its own error, because asking again cannot help and nothing is wrong with the
 * request. An id GitHub does not know, or one the token may not see, is a
 * `GitHubError` of `kind: "notFound"`.
 *
 * @public
 */
export class ArtifactGoneError extends Schema.TaggedError<ArtifactGoneError>()("ArtifactGoneError", {
	/** The artifact that was asked for. */
	artifactId: Schema.Int,
}) {
	override get message(): string {
		return `artifact ${this.artifactId} has expired or was deleted`;
	}
}

/**
 * Options for {@link WorkflowArtifactShape.download}.
 *
 * @public
 */
export interface DownloadArtifactOptions {
	/**
	 * The most bytes the archive may hold: a count, a `bigint`, a core `ByteSize`
	 * or a string such as `"50 MiB"`. The archive is held in memory, so choose
	 * what the program can afford. It bounds the zip, not what the zip unpacks to.
	 */
	readonly maxBytes: ByteSize.Input;
}

/**
 * The artifacts workflow runs uploaded, read from outside a run.
 *
 * @public
 */
export interface WorkflowArtifactShape {
	/**
	 * Download an artifact by id, as the bytes of its zip archive.
	 *
	 * @remarks
	 * The token needs the `actions: read` permission. GitHub answers with the
	 * address of a storage host, and the bytes are read from there in a second
	 * request that carries no token. That address lets anyone who holds it
	 * download the artifact, so it is in no error, log or span: the two
	 * requests have no HTTP spans of their own, only this operation's.
	 *
	 * An archive over `maxBytes` fails with
	 * `ResponseBody.HttpBodyTooLargeError` from `@effected/http`: before the body is read when its declared length is
	 * already larger, and otherwise at the piece that passes the limit. An
	 * invalid `maxBytes` is a defect.
	 *
	 * A failure of the storage host is a `GitHubError` of `kind: "transport"`
	 * with the status in its `reason`. It is retried under the client's
	 * `RetryPolicy`, with a new address each time.
	 */
	readonly download: (
		artifactId: number,
		options: DownloadArtifactOptions,
	) => Effect.Effect<Uint8Array, GitHubError | ArtifactGoneError | ResponseBody.HttpBodyTooLargeError, Repo>;
}

/**
 * The artifacts workflow runs uploaded, read from outside a run.
 *
 * @remarks
 * For a program that holds an artifact's id and a GitHub token, such as a
 * server that reacts to a finished run. Inside the run itself, `Artifact` from
 * `@effected/github-actions` uploads, lists and downloads with the runner's own
 * token.
 *
 * The `HttpClient` under the `GitHubClient` must not follow redirects itself. A
 * fetch-backed one is told not to for this request, through
 * `FetchHttpClient.RequestInit`: options given to that service around the
 * download are kept, except that its headers do not go to the storage host, and
 * options built into the client's own layer are not applied. A client wrapped in `HttpClient.followRedirects` fails
 * `kind: "rejected"`.
 *
 * @example
 * ```ts
 * import { WorkflowArtifact } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const archive = (artifactId: number) =>
 *   Effect.gen(function* () {
 *     const artifacts = yield* WorkflowArtifact;
 *     return yield* artifacts.download(artifactId, { maxBytes: "20 MiB" });
 *   }).pipe(Effect.catchTag("ArtifactGoneError", () => Effect.succeed(undefined)));
 * ```
 *
 * @public
 */
export class WorkflowArtifact extends Context.Service<WorkflowArtifact, WorkflowArtifactShape>()(
	"@effected/github/WorkflowArtifact",
) {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<WorkflowArtifact, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<WorkflowArtifactShape> = {}): WorkflowArtifactShape => ({
		download: overrides.download ?? (() => dies("download")),
	});

	/** {@link WorkflowArtifact.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<WorkflowArtifactShape> = {}): Layer.Layer<WorkflowArtifact> =>
		Layer.succeed(WorkflowArtifact, WorkflowArtifact.makeTest(overrides));
}

const dies = unstubbed("WorkflowArtifact.makeTest");

const make = (client: GitHubClient["Service"]): WorkflowArtifactShape => ({
	download: Effect.fn("effected.github.WorkflowArtifact.download")(function* (
		artifactId: number,
		options: DownloadArtifactOptions,
	) {
		const { owner, repo } = yield* Repo;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.artifactId]: artifactId });
		const limit = yield* Effect.sync(() => ByteSize.fromInputUnsafe(options.maxBytes));
		const download = downloadOf(client);
		if (download === undefined) {
			return yield* Effect.die(
				new Error("WorkflowArtifact.download: a GitHubClient double cannot download; use WorkflowArtifact.layerTest"),
			);
		}
		const route = "GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}";
		return yield* download(route, { owner, repo, artifact_id: artifactId, archive_format: "zip" }, limit).pipe(
			Effect.catchTag("GitHubError", (error) =>
				Effect.fail(error.status === 410 ? new ArtifactGoneError({ artifactId }) : error),
			),
		);
	}, SpanSeal.seal),
});
