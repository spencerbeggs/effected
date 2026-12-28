// The Rekor client: record a signed DSSE envelope in the transparency log and
// map the answer into the form a Sigstore bundle carries.
//
// The request body holds the whole signed payload, which the log itself keeps
// only a hash of. Core's `HttpClientError`, its client span and a response
// decode error can each carry that body or an echo of it, so no failure here
// keeps any of them: a failure's `cause` is a sentence written in this file, a
// status number or a reason tag.

import { ResponseBody } from "@effected/http";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import type { HttpClientResponse } from "effect/http";
import { FetchHttpClient, HttpClient, HttpClientError, HttpClientRequest } from "effect/http";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";

/** The most of an answer that is read. An entry with its proof is a few KiB. */
const ANSWER_LIMIT = "1 MiB";

/** A Rekor entry's UUID is hex, and it goes into a request path. */
const UUID = /^[0-9a-f]+$/i;

/**
 * Raised when an envelope could not be recorded in Rekor.
 *
 * @internal
 */
export class RekorFailure extends Schema.TaggedError<RekorFailure>()("RekorFailure", {
	/** What went wrong. It never holds the request, the response or the payload. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "Failed to record the entry in Rekor";
	}
}

/**
 * A DSSE envelope with its one signature.
 *
 * @internal
 */
export interface DsseEnvelope {
	readonly payload: Uint8Array;
	readonly payloadType: string;
	readonly signature: Uint8Array;
}

/**
 * A transparency-log entry in a bundle's JSON form.
 *
 * @remarks
 * A count of zero and an empty hash list are left out, as protobuf JSON leaves
 * out a default value.
 *
 * @internal
 */
export interface TransparencyLogEntry {
	readonly logIndex?: string;
	readonly logId: { readonly keyId: string };
	readonly kindVersion: { readonly kind: string; readonly version: string };
	readonly integratedTime?: string;
	readonly inclusionPromise: { readonly signedEntryTimestamp: string };
	readonly inclusionProof?: {
		readonly logIndex?: string;
		readonly rootHash: string;
		readonly treeSize?: string;
		readonly hashes?: ReadonlyArray<string>;
		readonly checkpoint: { readonly envelope: string };
	};
	readonly canonicalizedBody: string;
}

/** A failed attempt, and whether sending the request again could help. */
class Attempt extends Schema.TaggedError<Attempt>()("Attempt", {
	detail: Schema.String,
	transient: Schema.Boolean,
	/** The `Location` of the entry a 409 says the log already holds. */
	existing: Schema.optionalKey(Schema.String),
}) {}

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

const Digest = Schema.Uint8ArrayFromHex.check(Schema.isMinLength(1));

const LogEntry = Schema.Struct({
	body: Schema.Uint8ArrayFromBase64,
	integratedTime: Count,
	logID: Digest,
	logIndex: Count,
	verification: Schema.Struct({
		signedEntryTimestamp: Schema.Uint8ArrayFromBase64.check(Schema.isMinLength(1)),
		inclusionProof: Schema.optional(
			Schema.Struct({
				checkpoint: Schema.NonEmptyString,
				hashes: Schema.Array(Digest),
				logIndex: Count,
				rootHash: Digest,
				treeSize: Count,
			}),
		),
	}),
});

const decodeAnswer = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Record(Schema.String, LogEntry)));

const decodeBody = Schema.decodeUnknownResult(
	Schema.fromJsonString(Schema.Struct({ kind: Schema.String, apiVersion: Schema.String })),
);

/** The one entry of Rekor's answer, as a bundle carries it. */
const logEntry = (text: string): Result.Result<TransparencyLogEntry, string> => {
	const answer = decodeAnswer(text);
	// The decode errors quote what they read, so neither is carried.
	if (Result.isFailure(answer)) return Result.fail("Rekor's answer is not a log entry");

	const [entry, ...others] = Object.values(answer.success);
	if (entry === undefined || others.length > 0) return Result.fail("Rekor's answer does not hold exactly one entry");

	const body = decodeBody(new TextDecoder().decode(entry.body));
	if (Result.isFailure(body)) return Result.fail("The body of Rekor's entry names no kind and version");

	const { inclusionProof: proof, signedEntryTimestamp } = entry.verification;
	return Result.succeed({
		...(entry.logIndex === 0 ? {} : { logIndex: String(entry.logIndex) }),
		logId: { keyId: Base64.encode(entry.logID) },
		kindVersion: { kind: body.success.kind, version: body.success.apiVersion },
		...(entry.integratedTime === 0 ? {} : { integratedTime: String(entry.integratedTime) }),
		inclusionPromise: { signedEntryTimestamp: Base64.encode(signedEntryTimestamp) },
		...(proof === undefined
			? {}
			: {
					inclusionProof: {
						...(proof.logIndex === 0 ? {} : { logIndex: String(proof.logIndex) }),
						rootHash: Base64.encode(proof.rootHash),
						...(proof.treeSize === 0 ? {} : { treeSize: String(proof.treeSize) }),
						...(proof.hashes.length === 0 ? {} : { hashes: proof.hashes.map((hash) => Base64.encode(hash)) }),
						checkpoint: { envelope: proof.checkpoint },
					},
				}),
		canonicalizedBody: Base64.encode(entry.body),
	});
};

/** The envelope as `@sigstore/bundle` writes it: an empty member is left out, and no `keyid` is set. */
const envelopeJson = ({ payload, payloadType, signature }: DsseEnvelope): string =>
	JSON.stringify({
		...(payload.length === 0 ? {} : { payload: Base64.encode(payload) }),
		...(payloadType === "" ? {} : { payloadType }),
		signatures: [{ sig: Base64.encode(signature) }],
	});

const refused = (response: HttpClientResponse.HttpClientResponse) => {
	const { status, headers } = response;
	return new Attempt({
		detail: `Rekor answered with status ${status}`,
		transient: status >= 500,
		...(status === 409 && headers.location !== undefined ? { existing: headers.location } : {}),
	});
};

/** An `HttpClientError` as a failed attempt, keeping nothing that holds the request. */
const fromClientError = (error: HttpClientError.HttpClientError): Attempt =>
	error.reason._tag === "StatusCodeError"
		? // A client with `filterStatusOk` makes a failure of the answer.
			refused(error.reason.response)
		: new Attempt({
				detail: `The request to Rekor failed (${error.reason._tag})`,
				transient: error.reason._tag === "TransportError",
			});

const readAnswer = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<string, Attempt> =>
	response.status < 200 || response.status >= 300
		? Effect.fail(refused(response))
		: ResponseBody.readLimitedText(response, { maxBytes: ANSWER_LIMIT }).pipe(
				Effect.mapError((error) =>
					HttpClientError.isHttpClientError(error)
						? fromClientError(error)
						: new Attempt({ detail: `Rekor's answer could not be read (${error._tag})`, transient: false }),
				),
			);

/** One request, within a scope that closes a connection whose answer is not read. */
const attempt = (request: HttpClientRequest.HttpClientRequest) =>
	Effect.gen(function* () {
		const client = HttpClient.withScope(yield* HttpClient.HttpClient);
		const init = Option.getOrUndefined(yield* Effect.serviceOption(FetchHttpClient.RequestInit));
		const response = yield* client.execute(request).pipe(
			Effect.mapError(fromClientError),
			// A followed 307 or 308 would send the payload on to the address it names.
			Effect.provideService(FetchHttpClient.RequestInit, { ...init, redirect: "manual" }),
		);
		return yield* readAnswer(response);
	}).pipe(Effect.scoped);

/** `attempt`, repeated twice for a lost connection or a 5xx. */
const send = (request: HttpClientRequest.HttpClientRequest) =>
	attempt(request).pipe(
		Effect.retry({
			schedule: Schedule.exponential("500 millis"),
			times: 2,
			while: (failure) => failure.transient,
		}),
	);

/** The answer for the entry the log already holds, at the UUID ending `location`. */
const fetchExisting = (entries: string, location: string, conflict: Attempt) => {
	const uuid = location.slice(location.lastIndexOf("/") + 1);
	return UUID.test(uuid)
		? send(HttpClientRequest.get(`${entries}/${uuid}`).pipe(HttpClientRequest.acceptJson))
		: Effect.fail(conflict);
};

/**
 * The entry Rekor at `baseUrl` holds for `envelope`, signed by the certificate
 * in `certificatePem`.
 *
 * @remarks
 * An entry the log already holds (a 409 with a `Location`) is read back. A lost
 * connection or a 5xx is retried twice, with a growing delay. Redirects are
 * refused. The requests are made with tracing off, since core's client span
 * would end holding the request and its body.
 *
 * @internal
 */
export const createEntry = (options: {
	readonly baseUrl: string;
	readonly envelope: DsseEnvelope;
	readonly certificatePem: string;
}): Effect.Effect<TransparencyLogEntry, RekorFailure, HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const { baseUrl, envelope, certificatePem } = options;
		const entries = `${baseUrl}/api/v1/log/entries`;
		const request = HttpClientRequest.post(entries).pipe(
			HttpClientRequest.acceptJson,
			HttpClientRequest.bodyJsonUnsafe({
				apiVersion: "0.0.1",
				kind: "dsse",
				spec: {
					proposedContent: { envelope: envelopeJson(envelope), verifiers: [Base64.encode(certificatePem)] },
				},
			}),
		);

		const text = yield* send(request).pipe(
			Effect.catch((failure) =>
				failure.existing === undefined ? Effect.fail(failure) : fetchExisting(entries, failure.existing, failure),
			),
			Effect.mapError((failure) => RekorFailure.make({ cause: new Error(failure.detail) })),
		);

		return yield* Effect.fromResult(logEntry(text)).pipe(
			Effect.mapError((detail) => RekorFailure.make({ cause: new Error(detail) })),
		);
	}).pipe(Effect.withTracerEnabled(false));
