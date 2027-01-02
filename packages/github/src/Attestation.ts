import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { GitHubClient } from "./GitHubClient.js";
import * as GitHubError from "./GitHubError.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { uploadChannelOf, webBaseUrlFor } from "./internal/uploads.js";
import { PageOptions } from "./PageOptions.js";
import type { RepoRef } from "./Repo.js";
import { Repo } from "./Repo.js";

/**
 * A stored attestation.
 *
 * @public
 */
export class AttestationRecord extends Schema.Class<AttestationRecord>("AttestationRecord")({
	/** GitHub's id for it. */
	id: Schema.Int,
	/** Where a person can look at it, on the GitHub the client talks to. */
	url: Schema.String,
}) {}

/**
 * One entry from an attestation listing.
 *
 * @public
 */
export class AttestationListEntry extends Schema.Class<AttestationListEntry>("AttestationListEntry")({
	/** Where the bundle lives, or the attestation's web page when the listing named no bundle address. */
	url: Schema.String,
	/** The in-toto predicate type, when the listing reported one. */
	predicateType: Schema.optionalKey(Schema.String),
}) {}

// Both routes decode against a schema of our own: the generated route types
// describe GitHub's oldest api-version, not the one the client sends.
const UploadResponse = Schema.Struct({ id: Schema.Int });

const ListedAttestations = Schema.Array(
	Schema.Struct({
		id: Schema.optionalKey(Schema.Int),
		bundle_url: Schema.optionalKey(Schema.String),
		predicate_type: Schema.optionalKey(Schema.String),
	}),
);

const LIST = "GET /repos/{owner}/{repo}/attestations/{subject_digest}";

// Attestations hang on no commit, so no 409 about them says that there are none. Read as none, it would tell a verifier
// something GitHub did not say.
const EVERY_PAGE = PageOptions.make({ perPage: 100, firstPageConflict: "fail" });

/**
 * Options for {@link AttestationShape.listForSubject}.
 *
 * @public
 */
export interface ListAttestationsForSubjectOptions {
	/** Only attestations whose statement has this predicate type. Unset, every type. */
	readonly predicateType?: string | undefined;
}

/**
 * The attestation REST surface.
 *
 * @remarks
 * Upload and listing only. Building a statement, signing it and producing the
 * bundle belong to `@effected/sbom`; assembling those into a pipeline belongs to
 * the consumer. Both calls go out under the client's `apiVersion`.
 *
 * @public
 */
export interface AttestationShape {
	/** Store a signed bundle against the repository. Fails `decode` when GitHub's answer names no id. */
	readonly upload: (bundle: unknown) => Effect.Effect<AttestationRecord, GitHubError.GitHubError, Repo>;
	/**
	 * Everything attested about a subject digest.
	 *
	 * @remarks
	 * Every page is read, and a page that cannot be read fails the whole call, so
	 * the answer is never part of the list.
	 *
	 * **404 and 422 both mean "none"**, not "broken" — GitHub answers a digest it
	 * has never seen either way depending on the path, and a caller asking "is
	 * this attested?" wants an empty list for both. A 409 is a failure: it does
	 * not say that nothing is attested.
	 *
	 * An entry GitHub lists with neither a bundle address nor an id fails the
	 * whole call `kind: "decode"`, because leaving it out would say that fewer
	 * attestations exist than GitHub listed.
	 */
	readonly listForSubject: (
		sha256: string,
		options?: ListAttestationsForSubjectOptions,
	) => Effect.Effect<ReadonlyArray<AttestationListEntry>, GitHubError.GitHubError, Repo>;
}

/**
 * Uploads signed attestation bundles to a repository and lists what is attested
 * about a subject digest.
 *
 * @remarks
 * Provide it with {@link Attestation.layer}, which needs a `GitHubClient`; each
 * method also needs a `Repo` in `R`.
 *
 * @public
 */
export class Attestation extends Context.Service<Attestation, AttestationShape>()("@effected/github/Attestation") {
	/** The live service, built over a `GitHubClient`. */
	static readonly layer: Layer.Layer<Attestation, never, GitHubClient> = Layer.effect(
		this,
		Effect.map(GitHubClient, (client) => make(client)),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<AttestationShape> = {}): AttestationShape => ({
		upload: overrides.upload ?? (() => dies("upload")),
		listForSubject: overrides.listForSubject ?? (() => dies("listForSubject")),
	});

	/** {@link Attestation.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<AttestationShape> = {}): Layer.Layer<Attestation> =>
		Layer.succeed(Attestation, Attestation.makeTest(overrides));
}

const dies = unstubbed("Attestation.makeTest");

/** An attestation's web page, on the GitHub the client was configured for. */
const pageOf = (client: GitHubClient["Service"], { slug }: RepoRef, id: number): string =>
	`${webBaseUrlFor(uploadChannelOf(client)?.baseUrl)}/${slug}/attestations/${id}`;

const make = (client: GitHubClient["Service"]): AttestationShape => ({
	upload: Effect.fn("effected.github.Attestation.upload")(function* (bundle: unknown) {
		const target = yield* Repo;
		const { owner, repo } = target;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo });
		const stored = yield* client.requestDecoded(
			"POST /repos/{owner}/{repo}/attestations",
			{ owner, repo, bundle },
			UploadResponse,
		);
		return AttestationRecord.make({ id: stored.id, url: pageOf(client, target, stored.id) });
	}, SpanSeal.seal),

	listForSubject: Effect.fn("effected.github.Attestation.listForSubject")(function* (
		sha256: string,
		options?: ListAttestationsForSubjectOptions,
	) {
		const target = yield* Repo;
		const { owner, repo } = target;
		const digest = sha256.startsWith("sha256:") ? sha256 : `sha256:${sha256}`;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.digest]: digest });
		const raw: Array<unknown> = [];
		yield* client
			.paginateStream(
				LIST,
				{
					owner,
					repo,
					subject_digest: digest,
					...(options?.predicateType !== undefined ? { predicate_type: options.predicateType } : {}),
				},
				EVERY_PAGE,
			)
			.pipe(
				Stream.runForEach((item) => Effect.sync(() => raw.push(item))),
				// Only an answer about the subject itself says "none": once an entry has been read, the same status means that
				// the rest could not be.
				Effect.catchIf(
					(error) =>
						raw.length === 0 && (error.kind === "notFound" || (error.status === 422 && error.kind === "rejected")),
					() => Effect.void,
				),
			);
		const found = yield* Schema.decodeUnknownEffect(ListedAttestations)(raw).pipe(
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(GitHubError.decodeFailed(LIST, "response did not match its schema", error)),
			),
		);
		const entries: Array<AttestationListEntry> = [];
		for (const [index, entry] of found.entries()) {
			const url = entry.bundle_url ?? (entry.id !== undefined ? pageOf(client, target, entry.id) : undefined);
			// Left out, it would tell a verifier that fewer attestations exist than GitHub listed.
			if (url === undefined) {
				return yield* GitHubError.decodeFailed(
					"Attestation.listForSubject",
					`listed attestation ${index + 1} of ${found.length} has no bundle_url and no id`,
				);
			}
			entries.push(
				AttestationListEntry.make({
					url,
					...(entry.predicate_type !== undefined ? { predicateType: entry.predicate_type } : {}),
				}),
			);
		}
		return entries;
	}, SpanSeal.seal),
});
