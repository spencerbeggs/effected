// The Fulcio client: prove possession of an ephemeral key and get a short-lived
// signing certificate bound to an OIDC identity.
//
// The request body holds the identity token, so a failure's `cause` is a
// sentence written in this file or in `send.ts`, whose header says what a
// failure may carry.

import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Base64Url from "effect/encoding/Base64Url";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { EphemeralKey } from "./ecdsa.js";
import { send } from "./send.js";

/**
 * Raised when no signing certificate could be had from Fulcio.
 *
 * @internal
 */
export class FulcioFailure extends Schema.TaggedError<FulcioFailure>()("FulcioFailure", {
	/** What went wrong, without the request. `send.ts` says when a refusal's message is dropped. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "Failed to get a signing certificate from Fulcio";
	}
}

const Claims = Schema.Struct({
	email: Schema.optional(Schema.NullOr(Schema.String)),
	email_verified: Schema.optional(Schema.Unknown),
	sub: Schema.optional(Schema.String),
});

const decodeClaims = Schema.decodeUnknownResult(Schema.fromJsonString(Claims));

/**
 * The claim Fulcio expects the proof of possession to sign: `email` when the
 * token has one, else `sub`. An `email` the issuer did not verify is refused.
 *
 * @remarks
 * The token's signature is not checked: Fulcio does that. The failure says what
 * is wrong and never quotes the token.
 *
 * @internal
 */
export const tokenSubject = (token: string): Result.Result<string, string> => {
	const parts = token.split(".");
	if (parts.length !== 3) return Result.fail("The identity token is not a JWT of three segments");

	const claims = Result.flatMap(Base64Url.decodeString(parts[1] ?? ""), decodeClaims);
	// The decode errors quote what they read, so neither is carried.
	if (Result.isFailure(claims)) return Result.fail("The identity token's payload is not a JSON claim set");

	const { email, email_verified: verified, sub } = claims.success;
	if (email) {
		return verified ? Result.succeed(email) : Result.fail("The identity token's email is not verified");
	}
	return sub ? Result.succeed(sub) : Result.fail("The identity token has no subject");
};

const CertificateChain = Schema.Struct({
	chain: Schema.Struct({ certificates: Schema.Array(Schema.String) }),
});

// Fulcio fills one of the two, and the other may be absent or null.
const SigningCertificate = Schema.Struct({
	signedCertificateEmbeddedSct: Schema.optional(Schema.NullOr(CertificateChain)),
	signedCertificateDetachedSct: Schema.optional(Schema.NullOr(CertificateChain)),
});

const decodeAnswer = Schema.decodeUnknownResult(Schema.fromJsonString(SigningCertificate));

const PEM_CERTIFICATE = /^\s*-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----\s*$/;

/**
 * A signing certificate in the two forms its readers take.
 *
 * @internal
 */
export interface LeafCertificate {
	/** The PEM text exactly as Fulcio sent it. Rekor records these bytes. */
	readonly pem: string;
	/** The DER inside it. A bundle carries this. */
	readonly der: Uint8Array;
}

/** The most a certificate may hold, in bytes. One of Fulcio's is about 1 KiB. */
const CERTIFICATE_LIMIT = 16 * 1024;

const containsBytes = (bytes: Uint8Array, part: Uint8Array): boolean => {
	for (let start = 0; start + part.length <= bytes.length; start++) {
		if (part.every((byte, index) => bytes[start + index] === byte)) return true;
	}
	return false;
};

/**
 * The first certificate in Fulcio's answer, which must be for `publicKeyDer`.
 *
 * A certificate holds its subject's key as the DER the key exports as, so one without those bytes is for another key
 * and the signature made next would not verify against it. That is the whole check: the certificate is not parsed.
 * Holding the bytes is not proof the certificate is for the key, since they could sit in another field: the check
 * catches a wrong or broken answer, and a verifier remains the judge of the bundle.
 */
const leafCertificate = (text: string, publicKeyDer: Uint8Array): Result.Result<LeafCertificate, string> => {
	const answer = decodeAnswer(text);
	if (Result.isFailure(answer)) return Result.fail("Fulcio's answer is not a signing certificate");

	const { signedCertificateEmbeddedSct: embedded, signedCertificateDetachedSct: detached } = answer.success;
	const pem = (embedded ?? detached)?.chain.certificates[0];
	if (pem === undefined) return Result.fail("Fulcio's answer holds no certificate");

	const body = PEM_CERTIFICATE.exec(pem)?.[1];
	const der = body === undefined ? undefined : Result.getOrUndefined(Base64.decode(body.replace(/\s/g, "")));
	if (der === undefined || der.length === 0) return Result.fail("Fulcio's certificate is not PEM");
	if (der.length > CERTIFICATE_LIMIT) return Result.fail("Fulcio's certificate is larger than 16 KiB");
	return containsBytes(der, publicKeyDer)
		? Result.succeed({ pem, der })
		: Result.fail("Fulcio's certificate is not for the key that was sent");
};

/**
 * The leaf certificate that Fulcio at `baseUrl` issues for `key` and the
 * identity in `token`.
 *
 * @remarks
 * The token is opened here and nowhere else in the package, for three uses: the
 * claim the proof of possession signs is read from it, the request body carries
 * it, and a refusal's message is checked against it before it is kept.
 *
 * @internal
 */
export const requestCertificate = (options: {
	readonly baseUrl: string;
	readonly token: Redacted.Redacted<string>;
	readonly key: EphemeralKey;
}): Effect.Effect<LeafCertificate, FulcioFailure, HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const { baseUrl, key } = options;
		const token = Redacted.value(options.token);
		const subject = yield* Effect.fromResult(tokenSubject(token)).pipe(
			Effect.mapError((detail) => FulcioFailure.make({ cause: new Error(detail) })),
		);
		const proof = yield* key
			.sign(new TextEncoder().encode(subject))
			.pipe(Effect.mapError((cause) => FulcioFailure.make({ cause })));

		const request = HttpClientRequest.post(`${baseUrl}/api/v2/signingCert`).pipe(
			HttpClientRequest.bodyJsonUnsafe({
				credentials: { oidcIdentityToken: token },
				publicKeyRequest: {
					publicKey: { algorithm: "ECDSA", content: key.publicKeyPem },
					proofOfPossession: Base64.encode(proof),
				},
			}),
		);

		const text = yield* send({ name: "Fulcio", withheld: [token, ...token.split(".")] }, request).pipe(
			Effect.mapError((failure) => FulcioFailure.make({ cause: new Error(failure.detail) })),
		);

		return yield* Effect.fromResult(leafCertificate(text, key.publicKeyDer)).pipe(
			Effect.mapError((detail) => FulcioFailure.make({ cause: new Error(detail) })),
		);
	});
