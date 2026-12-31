// @module-tag e2e
/**
 * Signs one statement against Sigstore's staging instance, which the local double in `support/` cannot stand in for: a
 * real Fulcio issues the certificate, and a real Rekor accepts the entry and answers with an inclusion proof.
 *
 * It proves that Fulcio and Rekor accept what the signer sends. It does not verify the bundle: no signature, certificate
 * chain or proof is checked here.
 *
 * It is skipped unless both variables are set: `SIGSTORE_STAGING_E2E=1`, and `SIGSTORE_STAGING_OIDC_TOKEN` with an OIDC
 * token of audience `sigstore` from an issuer staging trusts. Each run adds one public entry to the staging log, under
 * the token's identity, so a token that happens to be exported is not enough. From the repository root:
 *
 * `SIGSTORE_STAGING_E2E=1 SIGSTORE_STAGING_OIDC_TOKEN=... \
 *   pnpm exec vitest run packages/sbom/__test__/SigstoreSigner.staging.e2e.test.ts`
 *
 * Two ways to get a token, neither tried yet:
 *
 * - a GitHub Actions job with `id-token: write`, which asks the runner's token endpoint for the audience `sigstore`
 * - `sigstore --staging get-identity-token`, from sigstore-python
 *
 * The token lives for minutes, so take it just before the run. No assertion here is handed it: a failed one would print
 * it.
 */
import { assert, describe, it } from "@effect/vitest";
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { bundleFromJSON } from "@sigstore/bundle";
import { Effect, Layer, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { InTotoStatement, SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE, Sha256Digest, SigstoreSigner } from "../src/index.js";

const TOKEN = process.env.SIGSTORE_STAGING_OIDC_TOKEN ?? "";

const ENABLED = process.env.SIGSTORE_STAGING_E2E === "1" && TOKEN !== "";

const staging = SigstoreSigner.layerWith({
	fulcioBaseUrl: "https://fulcio.sigstage.dev",
	rekorBaseUrl: "https://rekor.sigstage.dev",
}).pipe(Layer.provide(IdentityToken.layerStatic(TOKEN)), Layer.provide(FetchHttpClient.layer));

const Material = Schema.Struct({
	certificate: Schema.Struct({ rawBytes: Schema.NonEmptyString }),
	tlogEntries: Schema.Array(Schema.Struct({ inclusionProof: Schema.Struct({ rootHash: Schema.NonEmptyString }) })),
});

describe.skipIf(!ENABLED)("signing against Sigstore staging", () => {
	// The real clock: the signer's time limit and retry delays are real ones here.
	it.live("makes a bundle with one log entry and its inclusion proof", () =>
		Effect.gen(function* () {
			const signer = yield* SigstoreSigner;
			const digest = yield* Schema.decodeEffect(Sha256Digest)(
				"6a13657ec19f43b1d7b95c2f0a1c1e5b8d4f7a206a13657ec19f43b1d7b95c2f",
			);
			const bundle = yield* signer.sign(
				InTotoStatement.forSubject({
					name: "pkg:npm/%40effected/sbom@0.0.0",
					digest,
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
