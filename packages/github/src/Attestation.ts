import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { GitHubClient } from "./GitHubClient.js";
import type { GitHubError } from "./GitHubError.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { uploadChannelOf, webBaseUrlFor } from "./internal/uploads.js";
import type { RepoRef } from "./Repo.js";
import { Repo } from "./Repo.js";

/**
 * The api-version this surface pins.
 *
 * @remarks
 * The legacy shape, which inlines the whole bundle in the listing, is deprecated
 * with a stated sunset. Pinning the version means the response is on a contract
 * the generated types do not describe — which is why this module is the one that
 * uses `requestDecoded` with owned schemas rather than the route table.
 *
 * Sent as a per-call header, which wins over the client's own
 * `apiVersion`, so these reads stay on this contract even when a consumer
 * pins the client to another version.
 */
const API_VERSION = "2026-03-10";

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

const UploadResponse = Schema.Struct({ id: Schema.Int });

const ListResponse = Schema.Struct({
	attestations: Schema.optionalKey(
		Schema.Array(
			Schema.Struct({
				id: Schema.optionalKey(Schema.Int),
				bundle_url: Schema.optionalKey(Schema.String),
				predicate_type: Schema.optionalKey(Schema.String),
			}),
		),
	),
});

/**
 * The attestation REST surface.
 *
 * @remarks
 * Upload and listing only. Building a statement, signing it and producing the
 * bundle belong to `@effected/sbom`; assembling those into a pipeline belongs to
 * the consumer.
 *
 * @public
 */
export interface AttestationShape {
	/** Store a signed bundle against the repository. Fails `decode` when GitHub's answer names no id. */
	readonly upload: (bundle: unknown) => Effect.Effect<AttestationRecord, GitHubError, Repo>;
	/**
	 * Everything attested about a subject digest.
	 *
	 * @remarks
	 * **404 and 422 both mean "none"**, not "broken" — GitHub answers a digest it
	 * has never seen either way depending on the path, and a caller asking "is
	 * this attested?" wants an empty list for both.
	 */
	readonly listForSubject: (
		sha256: string,
		options?: { readonly predicateType?: string | undefined },
	) => Effect.Effect<ReadonlyArray<AttestationListEntry>, GitHubError, Repo>;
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
			{ owner, repo, bundle, headers: { "x-github-api-version": API_VERSION } },
			UploadResponse,
		);
		return AttestationRecord.make({ id: stored.id, url: pageOf(client, target, stored.id) });
	}, SpanSeal.seal),

	listForSubject: Effect.fn("effected.github.Attestation.listForSubject")(function* (
		sha256: string,
		options?: { readonly predicateType?: string | undefined },
	) {
		const target = yield* Repo;
		const { owner, repo } = target;
		const digest = sha256.startsWith("sha256:") ? sha256 : `sha256:${sha256}`;
		yield* Effect.annotateCurrentSpan({ [Attr.owner]: owner, [Attr.repo]: repo, [Attr.digest]: digest });
		const listed = yield* client
			.requestDecoded(
				"GET /repos/{owner}/{repo}/attestations/{subject_digest}",
				{
					owner,
					repo,
					subject_digest: digest,
					...(options?.predicateType !== undefined ? { predicate_type: options.predicateType } : {}),
					headers: { "x-github-api-version": API_VERSION },
				},
				ListResponse,
			)
			.pipe(
				Effect.catchIf(
					(error) => error.kind === "notFound" || (error.status === 422 && error.kind === "rejected"),
					() => Effect.succeed({ attestations: [] as ReadonlyArray<never> }),
				),
			);
		return (listed.attestations ?? []).flatMap((entry) => {
			const url = entry.bundle_url ?? (entry.id !== undefined ? pageOf(client, target, entry.id) : undefined);
			if (url === undefined) return [];
			return [
				AttestationListEntry.make({
					url,
					...(entry.predicate_type !== undefined ? { predicateType: entry.predicate_type } : {}),
				}),
			];
		});
	}, SpanSeal.seal),
});
