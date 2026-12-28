// @module-tag e2e
/**
 * Signs one statement against Sigstore's staging instance, which the local double in `support/` cannot stand in for: a
 * real Fulcio issues the certificate, and a real Rekor accepts the entry and proves its inclusion.
 *
 * It is skipped unless `SIGSTORE_STAGING_OIDC_TOKEN` holds an OIDC token with the audience `sigstore` from an issuer
 * staging trusts, so no default run reaches the network. From the repository root:
 *
 * `SIGSTORE_STAGING_OIDC_TOKEN=... pnpm exec vitest run packages/sbom/__test__/SigstoreSigner.staging.e2e.test.ts`
 *
 * The token lives for minutes, so take it just before the run. Each run adds one public entry to the staging log, under
 * the token's identity. No assertion here is handed the token: a failed one would print it.
 */
import { assert, describe, it } from "@effect/vitest";
import { IdentityToken } from "@effected/oidc";
import { bundleFromJSON } from "@sigstore/bundle";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import type { Sha256Digest } from "../src/index.js";
import { InTotoStatement, SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE, SigstoreSigner } from "../src/index.js";

const TOKEN = process.env.SIGSTORE_STAGING_OIDC_TOKEN ?? "";

const staging = SigstoreSigner.layerWith({
	fulcioBaseUrl: "https://fulcio.sigstage.dev",
	rekorBaseUrl: "https://rekor.sigstage.dev",
}).pipe(Layer.provide(IdentityToken.layerStatic(TOKEN)), Layer.provide(FetchHttpClient.layer));

const Material = Schema.Struct({
	certificate: Schema.Struct({ rawBytes: Schema.NonEmptyString }),
	tlogEntries: Schema.Array(Schema.Struct({ inclusionProof: Schema.Struct({ rootHash: Schema.NonEmptyString }) })),
});

describe.skipIf(TOKEN === "")("signing against Sigstore staging", () => {
	// The real clock: the signer's time limit and retry delays are real ones here.
	it.live("makes a bundle with one log entry and its inclusion proof", () =>
		Effect.gen(function* () {
			const signer = yield* SigstoreSigner;
			const bundle = yield* signer.sign(
				InTotoStatement.forSubject({
					name: "pkg:npm/%40effected/sbom@0.0.0",
					digest: "6a13657ec19f43b1d7b95c2f0a1c1e5b8d4f7a206a13657ec19f43b1d7b95c2f" as Sha256Digest,
					predicateType: "https://example.test/staging/v1",
					predicate: {},
				}),
			);

			assert.strictEqual(bundle.mediaType, SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE);
			const material = yield* Schema.decodeUnknownEffect(Material)(bundle.verificationMaterial);
			assert.strictEqual(material.tlogEntries.length, 1);
			// The library refuses a bundle whose shape it would not verify.
			bundleFromJSON(JSON.parse(JSON.stringify(bundle)));
		}).pipe(Effect.provide(staging)),
	);
});
