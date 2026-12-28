// The signed bundle, as a value.
//
// This module imports nothing of the signer, deliberately. A bundle is what
// crosses the seam to `@effected/github`'s attestation upload, and it is what a
// verifier reads; neither should have to load Fulcio's client to name the shape.

import * as Schema from "effect/Schema";

/**
 * The Sigstore bundle media type this package produces.
 *
 * @remarks
 * v0.3 with a single certificate, which GitHub's
 * `POST /repos/{owner}/{repo}/attestations` accepts.
 *
 * @public
 */
export const SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE = "application/vnd.dev.sigstore.bundle.v0.3+json" as const;

/**
 * The DSSE payload type for an in-toto statement, per the GitHub attestations
 * specification.
 *
 * @public
 */
export const IN_TOTO_PAYLOAD_TYPE = "application/vnd.in-toto+json" as const;

/**
 * A signed Sigstore bundle: the wire form of an attestation.
 *
 * @remarks
 * `verificationMaterial` and `dsseEnvelope` are `unknown` because their shapes
 * belong to the Sigstore protobuf specifications, and re-declaring them here
 * would be a second, drifting copy of a wire format this package does not own.
 * The bundle is opaque to everything that merely stores or forwards it.
 *
 * `mediaType` is any string and not the v0.3 literal: the version is the
 * producer's statement about the bundle, and a bundle read from elsewhere may
 * carry another one.
 *
 * An absent or empty member is left out of the JSON, as protobuf JSON leaves it
 * out. A bundle signed without a transparency log therefore has no
 * `tlogEntries` in its `verificationMaterial`, not an empty list.
 *
 * @see {@link https://github.com/sigstore/protobuf-specs/blob/main/protos/sigstore_bundle.proto | sigstore_bundle.proto}
 *
 * @public
 */
export class SigstoreBundle extends Schema.Class<SigstoreBundle>("SigstoreBundle")({
	/** The bundle's media type, usually {@link SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE}. */
	mediaType: Schema.String,
	/** The certificate and transparency-log entries a verifier checks. */
	verificationMaterial: Schema.Unknown,
	/** The signed DSSE envelope carrying the statement. */
	dsseEnvelope: Schema.Unknown,
}) {}
