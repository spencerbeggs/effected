// The Rekor client: record a signed DSSE envelope in the transparency log and
// map the answer into the form a Sigstore bundle carries.
//
// The request body holds the whole signed payload, which the log itself keeps
// only a hash of, so a failure's `cause` is a sentence written in this file or
// in `send.ts`, whose header says what a failure may carry.

import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import type { HttpClient } from "effect/http";
import { HttpClientRequest } from "effect/http";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { DsseEnvelope } from "./dsse.js";
import { envelopeJson } from "./dsse.js";
import type { Service } from "./send.js";
import { Attempt, send } from "./send.js";

/** A Rekor entry's UUID is hex, and it goes into a request path. */
const UUID = /^[0-9a-f]+$/i;

/**
 * Raised when an envelope could not be recorded in Rekor.
 *
 * @internal
 */
export class RekorFailure extends Schema.TaggedError<RekorFailure>()("RekorFailure", {
	/** What went wrong, without the request. `send.ts` says when a refusal's message is dropped. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return "Failed to record the entry in Rekor";
	}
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
	Schema.fromJsonString(Schema.Struct({ kind: Schema.NonEmptyString, apiVersion: Schema.NonEmptyString })),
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

/** The answer for the entry the log already holds, at the UUID ending `location`. */
const fetchExisting = (rekor: Service, entries: string, location: string) => {
	const uuid = location.slice(location.lastIndexOf("/") + 1);
	return UUID.test(uuid)
		? send(rekor, HttpClientRequest.get(`${entries}/${uuid}`).pipe(HttpClientRequest.acceptJson))
		: Effect.fail(
				new Attempt({
					detail: "Rekor answered with status 409 and a Location that names no entry",
					transient: false,
				}),
			);
};

/**
 * The entry Rekor at `baseUrl` holds for `envelope`, signed by the certificate
 * in `certificatePem`.
 *
 * @remarks
 * An entry the log already holds (a 409 with a `Location`) is read back.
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
					proposedContent: {
						envelope: JSON.stringify(envelopeJson(envelope)),
						verifiers: [Base64.encode(certificatePem)],
					},
				},
			}),
		);

		const rekor: Service = {
			name: "Rekor",
			withheld: [Base64.encode(envelope.payload), new TextDecoder().decode(envelope.payload)],
		};
		const text = yield* send(rekor, request).pipe(
			Effect.catch((failure) =>
				failure.existing === undefined ? Effect.fail(failure) : fetchExisting(rekor, entries, failure.existing),
			),
			Effect.mapError((failure) => RekorFailure.make({ cause: new Error(failure.detail) })),
		);

		return yield* Effect.fromResult(logEntry(text)).pipe(
			Effect.mapError((detail) => RekorFailure.make({ cause: new Error(detail) })),
		);
	});
