// Keyless Sigstore signing: an ephemeral key, a certificate from Fulcio, a DSSE
// envelope and an entry in Rekor, put together as a v0.3 bundle.
//
// Everything else in this package is pure computation, and a consumer that only
// emits an SBOM must not pull the signing clients into its bundle, so no other
// module imports this one.

import * as IdentityToken from "@effected/jwt/IdentityToken";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { InTotoStatement } from "./InTotoStatement.js";
import type { DsseEnvelope } from "./internal/dsse.js";
import { envelopeJson, preAuthEncoding } from "./internal/dsse.js";
import { generateEphemeralKey } from "./internal/ecdsa.js";
import { requestCertificate } from "./internal/fulcio.js";
import { RekorFailure, createEntry } from "./internal/rekor.js";
import { unstubbed } from "./internal/unstubbed.js";
import { IN_TOTO_PAYLOAD_TYPE, SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE, SigstoreBundle } from "./SigstoreBundle.js";

/**
 * The OIDC audience Sigstore's certificate authority requires.
 *
 * @remarks
 * It lives here, not at the call site, because it is the **signing protocol's**
 * requirement rather than the caller's knowledge — which is why
 * {@link SigstoreSignerShape.sign} takes only a statement and asks the identity
 * contract for a token.
 *
 * @public
 */
export const SIGSTORE_OIDC_AUDIENCE = "sigstore" as const;

/**
 * Which step of signing failed.
 *
 * @public
 */
export const SigningErrorKind = Schema.Literals(["identity", "certificate", "transparencyLog", "bundle"]);

/**
 * The decoded type of {@link (SigningErrorKind:variable)}.
 *
 * @public
 */
export type SigningErrorKind = typeof SigningErrorKind.Type;

/**
 * Raised when a statement cannot be signed.
 *
 * @remarks
 * Sized to what a caller can act on: an `identity` failure is a workflow
 * permissions problem, `certificate` is Fulcio, `transparencyLog` is Rekor, and
 * `bundle` is everything else about assembling the result. The original failure
 * is preserved structurally on `cause` rather than flattened into a message.
 *
 * When signing takes longer than its time limit, `kind` is the step that was
 * running and `cause` is core's `TimeoutError`.
 *
 * A failed request to Fulcio or Rekor leaves the request itself out of `cause`.
 * What the service said when it refused is kept, cut short, unless it repeats
 * what was sent: Fulcio's message is dropped when it holds the identity token
 * or a whole segment of it, and Rekor's when it holds the signed payload, as
 * text, base64, base64url or hex. A part of a segment, or another encoding, is
 * not recognized.
 *
 * Match on `kind`. The tags of the errors under `cause` are for reading, not
 * for matching: they are not part of this package's API.
 *
 * @public
 */
export class SigningError extends Schema.TaggedError<SigningError>()("SigningError", {
	/** Which step failed. */
	kind: SigningErrorKind,
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to sign the statement (${this.kind})`;
	}
}

/** Fulcio's public-good instance. */
const FULCIO_URL = "https://fulcio.sigstore.dev";

/** Rekor's public-good instance. */
const REKOR_URL = "https://rekor.sigstore.dev";

/** How long one `sign` may take, unless the caller says otherwise. */
const TIMEOUT = Duration.seconds(60);

/**
 * Where signing happens, and within what limits.
 *
 * @remarks
 * To sign against Sigstore's staging instance, set `fulcioBaseUrl` to
 * `https://fulcio.sigstage.dev` and `rekorBaseUrl` to
 * `https://rekor.sigstage.dev`.
 *
 * @public
 */
export interface SigstoreSignerOptions {
	/** Fulcio's base URL. Defaults to the public-good instance. Slashes at the end are dropped. */
	readonly fulcioBaseUrl?: string | undefined;
	/** Rekor's base URL. Defaults to the public-good instance. Slashes at the end are dropped. */
	readonly rekorBaseUrl?: string | undefined;
	/**
	 * Whether the signature is recorded in Rekor: `true` by default. With `false`
	 * no request goes to Rekor and the bundle has no transparency-log entry, which
	 * a verifier that asks for one refuses.
	 */
	readonly transparencyLog?: boolean | undefined;
	/**
	 * How long one `sign` may take, its requests and their retries included: 60
	 * seconds by default.
	 */
	readonly timeout?: Duration.Input | undefined;
}

/**
 * The signing surface.
 *
 * @public
 */
export interface SigstoreSignerShape {
	/**
	 * Sign a statement into a DSSE bundle.
	 *
	 * @remarks
	 * The identity token is fetched, used and discarded inside this call. It stays
	 * `Redacted` until the request to Fulcio is made, which needs its text for the
	 * subject the proof of possession signs and for the request body.
	 */
	readonly sign: (statement: InTotoStatement) => Effect.Effect<SigstoreBundle, SigningError>;
}

/** `url` without the slashes at its end. A loop, since `/\/+$/` backtracks over a run of them. */
const withoutTrailingSlashes = (url: string): string => {
	let end = url.length;
	while (url[end - 1] === "/") end--;
	return url.slice(0, end);
};

/** Rekor's entry for the envelope. One without an inclusion proof fails: a v0.3 bundle that holds it does not verify. */
const provenEntry = (options: Parameters<typeof createEntry>[0]) =>
	createEntry(options).pipe(
		Effect.filterOrFail(
			(entry) => entry.inclusionProof !== undefined,
			() => RekorFailure.make({ cause: new Error("Rekor's entry has no inclusion proof") }),
		),
	);

const make = (
	options: SigstoreSignerOptions,
): Effect.Effect<SigstoreSignerShape, never, IdentityToken.IdentityToken | HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const identity = yield* IdentityToken.IdentityToken;
		const client = yield* HttpClient.HttpClient;
		const { transparencyLog = true } = options;
		const fulcioBaseUrl = withoutTrailingSlashes(options.fulcioBaseUrl ?? FULCIO_URL);
		const rekorBaseUrl = withoutTrailingSlashes(options.rekorBaseUrl ?? REKOR_URL);
		const timeout = Duration.fromInputUnsafe(options.timeout ?? TIMEOUT);

		const sign = Effect.fn("effected.sbom.SigstoreSigner.sign")(function* (statement: InTotoStatement) {
			// The step that is running: the kind of whatever fails, the time limit included.
			let step: SigningErrorKind = "bundle";
			const failed = (cause: unknown) => new SigningError({ kind: step, cause });

			// First, so a predicate that is not JSON costs neither a token nor a certificate.
			const payload = yield* Effect.try({ try: () => new TextEncoder().encode(statement.toJson()), catch: failed });

			return yield* Effect.gen(function* () {
				step = "identity";
				const token = yield* identity.token(SIGSTORE_OIDC_AUDIENCE);

				step = "certificate";
				const key = yield* generateEphemeralKey;
				const certificate = yield* requestCertificate({ baseUrl: fulcioBaseUrl, token, key });

				step = "bundle";
				const payloadType = IN_TOTO_PAYLOAD_TYPE;
				const signature = yield* key.sign(preAuthEncoding(payloadType, payload));
				const envelope: DsseEnvelope = { payload, payloadType, signature };

				step = "transparencyLog";
				const tlogEntries = transparencyLog
					? [yield* provenEntry({ baseUrl: rekorBaseUrl, envelope, certificatePem: certificate.pem })]
					: [];

				step = "bundle";
				return SigstoreBundle.make({
					mediaType: SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE,
					// An empty list is left out, as protobuf JSON leaves it out: of log entries here, and of the timestamps
					// that `timestampVerificationData` would hold.
					verificationMaterial: {
						certificate: { rawBytes: Base64.encode(certificate.der) },
						...(tlogEntries.length === 0 ? {} : { tlogEntries }),
						timestampVerificationData: {},
					},
					dsseEnvelope: envelopeJson(envelope),
				});
			}).pipe(
				Effect.provideService(HttpClient.HttpClient, client),
				Effect.mapError(failed),
				Effect.timeoutOrElse({
					duration: timeout,
					orElse: () =>
						Effect.fail(failed(new Cause.TimeoutError(`Signing took longer than ${Duration.format(timeout)}`))),
				}),
			);
		}, SpanSeal.seal);

		return { sign };
	});

const dies = unstubbed(
	"SigstoreSigner.makeTest",
	"a fabricated bundle would be a signature-shaped lie. Pass a `sign` override, or run the real signer through SigstoreSigner.layerWith over an `HttpClient` that answers as Fulcio and Rekor do.",
);

/**
 * Signs an in-toto statement into a Sigstore DSSE bundle, using a Fulcio
 * certificate and a Rekor transparency-log entry.
 *
 * @remarks
 * Fails with {@link SigningError}. The live {@link (SigstoreSigner:class).layer}
 * requires `@effected/jwt`'s `IdentityToken` and core's `HttpClient` in `R`,
 * and signs with WebCrypto, so it runs wherever those three are.
 *
 * Each `sign` makes a key of its own and sends the identity token to Fulcio in
 * one request body. A lost connection and a 5xx, 408 or 429 answer are retried
 * twice. A request that hangs is not: the time limit ends it. Neither request
 * opens an HTTP client span or sends a trace header, and no redirect is
 * followed: one fails the step it happened in.
 *
 * The redirect rule has two limits:
 *
 * - Do not provide a client wrapped in core's `HttpClient.followRedirects`. It
 *   sends the request body, the identity token included, wherever an answer
 *   names.
 * - Over `fetch`, options such as a proxy's dispatcher belong in the
 *   `FetchHttpClient.RequestInit` where `sign` runs. Options provided to the
 *   client's own layer alone are replaced by the ones that stop redirects.
 *
 * @example
 * ```ts
 * import * as IdentityToken from "@effected/jwt/IdentityToken";
 * import type { InTotoStatement } from "@effected/sbom";
 * import { SigstoreSigner } from "@effected/sbom";
 * import { Effect, Layer, Redacted } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const sign = (statement: InTotoStatement) =>
 *   Effect.gen(function* () {
 *     const signer = yield* SigstoreSigner;
 *     return yield* signer.sign(statement);
 *   });
 *
 * const live = SigstoreSigner.layer.pipe(
 *   Layer.provide(IdentityToken.layerStatic(Redacted.make(process.env.OIDC_TOKEN ?? ""))),
 *   Layer.provide(FetchHttpClient.layer),
 * );
 * ```
 *
 * @public
 */
export class SigstoreSigner extends Context.Service<SigstoreSigner, SigstoreSignerShape>()(
	"@effected/sbom/SigstoreSigner",
) {
	/** Signing against the public-good Fulcio and Rekor instances, within 60 seconds. */
	static readonly layer: Layer.Layer<SigstoreSigner, never, IdentityToken.IdentityToken | HttpClient.HttpClient> =
		Layer.effect(this, make({}));

	/** {@link (SigstoreSigner:class).layer} with other endpoints, another time limit, or no transparency log. */
	static readonly layerWith = (
		options: SigstoreSignerOptions,
	): Layer.Layer<SigstoreSigner, never, IdentityToken.IdentityToken | HttpClient.HttpClient> =>
		Layer.effect(SigstoreSigner, make(options));

	/**
	 * An in-memory double whose `sign` **dies when run** unless stubbed: calling
	 * it only builds the effect, and the defect sits in that effect's `Exit`.
	 *
	 * @remarks
	 * The strongest case in the kit for the die-loudly default: no honest
	 * fabricated answer exists, because a bundle that looks signed and is not is
	 * exactly the failure an attestation exists to prevent. A test that wants a
	 * real bundle without a network runs the real signer, through
	 * {@link (SigstoreSigner:class).layerWith}, over an `HttpClient` that answers
	 * as Fulcio and Rekor do.
	 */
	static readonly makeTest = (overrides: Partial<SigstoreSignerShape> = {}): SigstoreSignerShape => ({
		sign: overrides.sign ?? (() => dies("sign")),
	});

	/** {@link (SigstoreSigner:class).makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<SigstoreSignerShape> = {}): Layer.Layer<SigstoreSigner> =>
		Layer.succeed(SigstoreSigner, SigstoreSigner.makeTest(overrides));
}
