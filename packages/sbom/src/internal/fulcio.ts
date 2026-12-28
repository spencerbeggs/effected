// The Fulcio client: prove possession of an ephemeral key and get a short-lived
// signing certificate bound to an OIDC identity.
//
// The request body holds the identity token, and core's `HttpClientError`,
// its client span and a response decode error can all carry that body or an
// echo of it. So no failure here keeps any of them: a failure's `cause` is a
// sentence written in this file, a status number or a reason tag.

import { ResponseBody } from "@effected/http";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Base64Url from "effect/encoding/Base64Url";
import type { HttpClientResponse } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import type { EphemeralKey } from "./ecdsa.js";

/** The most of an answer that is read. A certificate chain is a few KiB. */
const ANSWER_LIMIT = "1 MiB";

/**
 * Raised when no signing certificate could be had from Fulcio.
 *
 * @internal
 */
export class FulcioFailure extends Schema.TaggedError<FulcioFailure>()("FulcioFailure", {
	/** What went wrong. It never holds the request, the response or the identity token. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "Failed to get a signing certificate from Fulcio";
	}
}

/** A failed attempt, and whether sending the request again could help. */
class Attempt extends Schema.TaggedError<Attempt>()("Attempt", {
	detail: Schema.String,
	transient: Schema.Boolean,
}) {}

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

const SigningCertificate = Schema.Struct({
	signedCertificateEmbeddedSct: Schema.optional(CertificateChain),
	signedCertificateDetachedSct: Schema.optional(CertificateChain),
});

const decodeAnswer = Schema.decodeUnknownResult(Schema.fromJsonString(SigningCertificate));

const PEM_CERTIFICATE = /^\s*-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----\s*$/;

/** The DER of the first certificate in Fulcio's answer. */
const leafCertificate = (text: string): Result.Result<Uint8Array, string> => {
	const answer = decodeAnswer(text);
	if (Result.isFailure(answer)) return Result.fail("Fulcio's answer is not a signing certificate");

	const { signedCertificateEmbeddedSct: embedded, signedCertificateDetachedSct: detached } = answer.success;
	const leaf = (embedded ?? detached)?.chain.certificates[0];
	if (leaf === undefined) return Result.fail("Fulcio's answer holds no certificate");

	const body = PEM_CERTIFICATE.exec(leaf)?.[1];
	const der = body === undefined ? undefined : Result.getOrUndefined(Base64.decode(body.replace(/\s/g, "")));
	return der === undefined || der.length === 0 ? Result.fail("Fulcio's certificate is not PEM") : Result.succeed(der);
};

const refused = (status: number) =>
	new Attempt({ detail: `Fulcio answered with status ${status}`, transient: status >= 500 });

/** An `HttpClientError` as a failed attempt, keeping its tag and status and nothing that holds the request. */
const fromClientError = (error: HttpClientError.HttpClientError): Attempt =>
	error.reason._tag === "StatusCodeError"
		? // A client with `filterStatusOk` makes a failure of the answer.
			refused(error.reason.response.status)
		: new Attempt({
				detail: `The request to Fulcio failed (${error.reason._tag})`,
				transient: error.reason._tag === "TransportError",
			});

const readAnswer = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<string, Attempt> =>
	response.status < 200 || response.status >= 300
		? Effect.fail(refused(response.status))
		: ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
				Effect.mapError((error) =>
					HttpClientError.isHttpClientError(error)
						? fromClientError(error)
						: new Attempt({ detail: `Fulcio's answer could not be read (${error._tag})`, transient: false }),
				),
			);

/** One request, within a scope that closes a connection whose answer is not read. */
const send = (request: HttpClientRequest.HttpClientRequest) =>
	Effect.gen(function* () {
		const client = HttpClient.withScope(yield* HttpClient.HttpClient);
		const init = Option.getOrUndefined(yield* Effect.serviceOption(FetchHttpClient.RequestInit));
		const response = yield* client.execute(request).pipe(
			Effect.mapError(fromClientError),
			// A followed 307 or 308 would send the token on to the address it names.
			Effect.provideService(FetchHttpClient.RequestInit, { ...init, redirect: "manual" }),
		);
		return yield* readAnswer(response);
	}).pipe(Effect.scoped);

/**
 * The leaf certificate, in DER, that Fulcio at `baseUrl` issues for `key` and
 * the identity in `token`.
 *
 * @remarks
 * A lost connection or a 5xx is retried twice, with a growing delay. Redirects
 * are refused. The requests are made with tracing off, since core's client
 * span would end holding the request and its body.
 *
 * @internal
 */
export const requestCertificate = (options: {
	readonly baseUrl: string;
	readonly token: Redacted.Redacted<string>;
	readonly key: EphemeralKey;
}): Effect.Effect<Uint8Array, FulcioFailure, HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const { baseUrl, token, key } = options;
		const subject = yield* Effect.fromResult(tokenSubject(Redacted.value(token))).pipe(
			Effect.mapError((detail) => FulcioFailure.make({ cause: new Error(detail) })),
		);
		const proof = yield* key
			.sign(new TextEncoder().encode(subject))
			.pipe(Effect.mapError((cause) => FulcioFailure.make({ cause })));

		const request = HttpClientRequest.post(`${baseUrl}/api/v2/signingCert`).pipe(
			HttpClientRequest.bodyJsonUnsafe({
				credentials: { oidcIdentityToken: Redacted.value(token) },
				publicKeyRequest: {
					publicKey: { algorithm: "ECDSA", content: key.publicKeyPem },
					proofOfPossession: Base64.encode(proof),
				},
			}),
		);

		const text = yield* send(request).pipe(
			Effect.retry({
				schedule: Schedule.exponential("500 millis"),
				times: 2,
				while: (failure) => failure.transient,
			}),
			Effect.mapError((failure) => FulcioFailure.make({ cause: new Error(failure.detail) })),
		);

		return yield* Effect.fromResult(leafCertificate(text)).pipe(
			Effect.mapError((detail) => FulcioFailure.make({ cause: new Error(detail) })),
		);
	}).pipe(Effect.withTracerEnabled(false));
