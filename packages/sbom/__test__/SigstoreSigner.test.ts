// The signer end to end, over an in-memory `HttpClient` that answers as Fulcio
// and Rekor do. The keys, the signatures and the envelope are real; `node:crypto`
// is the independent oracle for them. The clients' own wire behaviour is held by
// `fulcio.test.ts` and `rekor.test.ts`.

import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { MetricSnapshot, SpanCapture } from "@effected/testing";
import { BUNDLE_V03_MEDIA_TYPE } from "@sigstore/bundle";
import { Cause, Deferred, Effect, Exit, Fiber, Layer, Redacted } from "effect";
import type { HttpClientRequest } from "effect/http";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import type { Sha256Digest, SigstoreSignerOptions } from "../src/index.js";
import {
	IN_TOTO_PAYLOAD_TYPE,
	InTotoStatement,
	SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE,
	SigningError,
	SigstoreBundle,
	SigstoreSigner,
} from "../src/index.js";
import logEntry from "./fixtures/rekor/entry.json" with { type: "json" };

const HEX = "6a13657ec19f43b1d7b95c2f0a1c1e5b8d4f7a206a13657ec19f43b1d7b95c2f";

const statement = InTotoStatement.forSubject({
	name: "pkg:npm/%40effected/sbom@0.1.0",
	digest: HEX as Sha256Digest,
	predicateType: "https://example.test/predicate/v1",
	predicate: { built: "zoë" },
});

const base64 = (text: string, from: BufferEncoding = "utf8"): string => Buffer.from(text, from).toString("base64");

const base64Url = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64url");

const SUBJECT = "repo:effected-dev/effected:ref:refs/heads/main";

const TOKEN = [base64Url({ alg: "RS256" }), base64Url({ sub: SUBJECT }), "dG9rZW4tc2lnbmF0dXJl"].join(".");

/** A stand-in certificate, in base64, that holds the key a request to Fulcio carries, as a real one does. */
const certificateDer = (fulcioBody: string): string => {
	const key = createPublicKey(JSON.parse(fulcioBody).publicKeyRequest.publicKey.content);
	const spki = key.export({ type: "spki", format: "der" });
	return Buffer.concat([Buffer.from("stand-in-certificate"), spki]).toString("base64");
};

/** Not what a PEM encoder would write, so a rebuilt text would differ. */
const certificatePem = (der: string): string => `-----BEGIN CERTIFICATE-----\n${der}\n-----END CERTIFICATE-----`;

const ENTRY = Object.values(logEntry)[0] as (typeof logEntry)[keyof typeof logEntry];

const PROOF = ENTRY.verification.inclusionProof;

interface Answer {
	readonly status: number;
	readonly body: unknown;
}

/** Fulcio's answer with the certificate `der` holds, in base64. */
const issued = (der: string): Answer => ({
	status: 200,
	body: { signedCertificateEmbeddedSct: { chain: { certificates: [certificatePem(der)] } } },
});

const recorded: Answer = { status: 201, body: logEntry };

const refused: Answer = { status: 400, body: { code: 3, message: "no" } };

type Endpoint = (request: HttpClientRequest.HttpClientRequest, body: string) => Effect.Effect<Answer>;

/** A client that records every request and answers for the two services by host. */
const sigstore = (endpoints: { readonly fulcio?: Endpoint; readonly rekor?: Endpoint } = {}) => {
	const { fulcio = (_, body) => Effect.succeed(issued(certificateDer(body))), rekor = () => Effect.succeed(recorded) } =
		endpoints;
	const sent: Array<{ readonly url: string; readonly body: string }> = [];
	const client = HttpClient.make((request, url) =>
		Effect.suspend(() => {
			const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : "";
			sent.push({ url: url.toString(), body });
			return url.host.startsWith("fulcio.") ? fulcio(request, body) : rekor(request, body);
		}).pipe(
			Effect.map(({ status, body }) =>
				HttpClientResponse.fromWeb(request, new Response(JSON.stringify(body), { status })),
			),
		),
	);
	return { sent, layer: Layer.succeed(HttpClient.HttpClient, client) };
};

const holding = (token: string) => IdentityToken.layerStatic(Redacted.make(token));

const signWith = (
	http: { readonly layer: Layer.Layer<HttpClient.HttpClient> },
	options: SigstoreSignerOptions = {},
	identity: Layer.Layer<IdentityToken.IdentityToken> = holding(TOKEN),
) =>
	Effect.gen(function* () {
		const signer = yield* SigstoreSigner;
		return yield* signer.sign(statement);
	}).pipe(Effect.provide(SigstoreSigner.layerWith(options).pipe(Layer.provide([identity, http.layer]))));

const CANNED_BUNDLE = SigstoreBundle.make({
	mediaType: SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE,
	verificationMaterial: {},
	dsseEnvelope: {},
});

interface Envelope {
	readonly signatures: ReadonlyArray<{ readonly sig: string }>;
}

const signatureOf = (bundle: SigstoreBundle): string => (bundle.dsseEnvelope as Envelope).signatures[0]?.sig ?? "";

/** Every string a value holds at any depth, with bytes read as text: a request body is bytes. */
const held = (value: unknown, seen: Set<unknown> = new Set()): Array<string> => {
	if (typeof value === "string") return [value];
	if (value instanceof Uint8Array) return [new TextDecoder().decode(value)];
	if (typeof value !== "object" || value === null || seen.has(value)) return [];
	seen.add(value);
	return Reflect.ownKeys(value).flatMap((key) => held(Reflect.get(value, key), seen));
};

const assertNoToken = (value: unknown): void => {
	const shown = [inspect(value, { depth: null, showHidden: true }), ...held(value)].join("\n");
	for (const secret of [TOKEN, ...TOKEN.split(".")]) assert.notInclude(shown, secret);
};

describe("the media type constant", () => {
	it("matches the one @sigstore/bundle publishes", () => {
		assert.strictEqual(SIGSTORE_BUNDLE_V0_3_MEDIA_TYPE, BUNDLE_V03_MEDIA_TYPE);
	});
});

describe("SigstoreSigner.sign", () => {
	it.effect("produces a v0.3 bundle of the certificate, the log entry and the envelope", () =>
		Effect.gen(function* () {
			const http = sigstore();
			const bundle = yield* signWith(http);

			assert.instanceOf(bundle, SigstoreBundle);
			// The text, so member order and every left-out member count too.
			assert.strictEqual(
				JSON.stringify(bundle),
				JSON.stringify({
					mediaType: "application/vnd.dev.sigstore.bundle.v0.3+json",
					verificationMaterial: {
						certificate: { rawBytes: certificateDer(http.sent[0]?.body ?? "") },
						tlogEntries: [
							{
								logIndex: "700000000",
								logId: { keyId: base64(ENTRY.logID, "hex") },
								kindVersion: { kind: "dsse", version: "0.0.1" },
								integratedTime: "1763058895",
								inclusionPromise: { signedEntryTimestamp: ENTRY.verification.signedEntryTimestamp },
								inclusionProof: {
									logIndex: "578095738",
									rootHash: base64(PROOF.rootHash, "hex"),
									treeSize: "4225160524",
									hashes: PROOF.hashes.map((hash) => base64(hash, "hex")),
									checkpoint: { envelope: PROOF.checkpoint },
								},
								canonicalizedBody: ENTRY.body,
							},
						],
						timestampVerificationData: {},
					},
					dsseEnvelope: {
						payload: base64(statement.toJson()),
						payloadType: IN_TOTO_PAYLOAD_TYPE,
						signatures: [{ sig: signatureOf(bundle) }],
					},
				}),
			);
		}),
	);

	it.effect("signs the subject and the pre-authentication encoding with the certified key, a new one each time", () =>
		Effect.gen(function* () {
			const keys: Array<string> = [];
			for (let run = 0; run < 2; run++) {
				const http = sigstore();
				const bundle = yield* signWith(http);
				const { publicKey, proofOfPossession } = JSON.parse(http.sent[0]?.body ?? "").publicKeyRequest;
				assert.isTrue(
					verify("sha256", Buffer.from(SUBJECT), publicKey.content, Buffer.from(proofOfPossession, "base64")),
				);

				const payload = Buffer.from(statement.toJson());
				const signed = `DSSEv1 28 application/vnd.in-toto+json ${payload.length} ${statement.toJson()}`;
				const signature = Buffer.from(signatureOf(bundle), "base64");
				assert.isTrue(verify("sha256", Buffer.from(signed), publicKey.content, signature));
				assert.isFalse(verify("sha256", payload, publicKey.content, signature));
				keys.push(publicKey.content);
			}
			assert.notStrictEqual(keys[0], keys[1]);
		}),
	);

	it.effect("records the bundle's own envelope, with the certificate exactly as Fulcio sent it", () =>
		Effect.gen(function* () {
			const http = sigstore();
			const bundle = yield* signWith(http);
			assert.strictEqual(http.sent.length, 2);
			const { envelope, verifiers } = JSON.parse(http.sent[1]?.body ?? "").spec.proposedContent;
			assert.strictEqual(envelope, JSON.stringify(bundle.dsseEnvelope));
			assert.deepStrictEqual(verifiers, [base64(certificatePem(certificateDer(http.sent[0]?.body ?? "")))]);
		}),
	);

	it.effect("uses the public-good instances, and the endpoints it is given", () =>
		Effect.gen(function* () {
			const byDefault = sigstore();
			// Statically undefined options stand for the defaults.
			const unset: { fulcioBaseUrl: string | undefined; rekorBaseUrl: string | undefined } = {
				fulcioBaseUrl: undefined,
				rekorBaseUrl: undefined,
			};
			yield* signWith(byDefault, { ...unset, transparencyLog: undefined, timeout: undefined });
			assert.deepStrictEqual(
				byDefault.sent.map(({ url }) => url),
				["https://fulcio.sigstore.dev/api/v2/signingCert", "https://rekor.sigstore.dev/api/v1/log/entries"],
			);

			const staging = sigstore();
			yield* signWith(staging, {
				fulcioBaseUrl: "https://fulcio.sigstage.dev",
				rekorBaseUrl: "https://rekor.sigstage.dev",
			});
			assert.deepStrictEqual(
				staging.sent.map(({ url }) => url),
				["https://fulcio.sigstage.dev/api/v2/signingCert", "https://rekor.sigstage.dev/api/v1/log/entries"],
			);
		}),
	);

	it.effect("drops the slashes at the end of an endpoint, and no other", () =>
		Effect.gen(function* () {
			const http = sigstore();
			yield* signWith(http, { fulcioBaseUrl: "https://fulcio.test/a/", rekorBaseUrl: "https://rekor.test/b//" });
			assert.deepStrictEqual(
				http.sent.map(({ url }) => url),
				["https://fulcio.test/a/api/v2/signingCert", "https://rekor.test/b/api/v1/log/entries"],
			);
		}),
	);

	it.effect("SigstoreSigner.layer signs as layerWith with no options does", () =>
		Effect.gen(function* () {
			const http = sigstore();
			const signer = yield* Effect.provide(
				SigstoreSigner,
				SigstoreSigner.layer.pipe(Layer.provide([holding(TOKEN), http.layer])),
			);
			assert.instanceOf(yield* signer.sign(statement), SigstoreBundle);
			assert.strictEqual(http.sent.length, 2);
		}),
	);

	it.effect("signs without a transparency log when asked to, and sends Rekor nothing", () =>
		Effect.gen(function* () {
			const http = sigstore();
			const bundle = yield* signWith(http, { transparencyLog: false });
			assert.strictEqual(http.sent.length, 1);
			// Protobuf JSON leaves an empty list out, so there is no `tlogEntries` at all.
			assert.deepStrictEqual(bundle.verificationMaterial, {
				certificate: { rawBytes: certificateDer(http.sent[0]?.body ?? "") },
				timestampVerificationData: {},
			});
		}),
	);

	it.effect("asks the identity contract for a token with Sigstore's audience", () =>
		Effect.gen(function* () {
			const audiences: Array<string> = [];
			const recording = IdentityToken.layerTest({
				token: (audience) =>
					Effect.sync(() => {
						audiences.push(audience);
						return Redacted.make(TOKEN);
					}),
			});
			yield* signWith(sigstore(), {}, recording);
			assert.deepStrictEqual(audiences, ["sigstore"]);
		}),
	);

	it.effect("sends the token in the body of the request to Fulcio and nowhere else", () =>
		Effect.gen(function* () {
			const http = sigstore();
			const { exit, spans } = yield* SpanCapture.run(signWith(http));
			assert.isTrue(Exit.isSuccess(exit));
			assert.deepStrictEqual(
				http.sent.map(({ body }) => body.split(TOKEN).length - 1),
				[1, 0],
			);
			assert.deepStrictEqual(
				spans.map(({ name }) => name),
				["effected.sbom.SigstoreSigner.sign"],
			);
			assertNoToken([exit, spans]);
		}),
	);

	it.effect("counts each request it sends", () =>
		MetricSnapshot.isolated(
			Effect.gen(function* () {
				yield* signWith(sigstore());
				yield* Effect.flip(signWith(sigstore({ fulcio: () => Effect.succeed(refused) })));
				const requests = yield* MetricSnapshot.series("effected.sbom.http.requests");
				assert.sameDeepMembers(
					[...requests],
					[
						{
							attributes: { unit: "{request}", "http.request.method": "POST", status_class: "2xx" },
							state: { count: 2, incremental: true },
						},
						{
							attributes: { unit: "{request}", "http.request.method": "POST", status_class: "4xx" },
							state: { count: 1, incremental: true },
						},
					],
				);
				assert.strictEqual((yield* MetricSnapshot.histogram("effected.sbom.http.duration")).count, 3);
				assert.deepStrictEqual(yield* MetricSnapshot.series("effected.sbom.http.retries"), []);
			}),
		),
	);
});

describe("SigstoreSigner.sign failures", () => {
	it.effect("a refused identity token is kind `identity`, and nothing is sent", () =>
		Effect.gen(function* () {
			const failing = IdentityToken.layerTest({
				token: (audience) =>
					Effect.fail(new IdentityToken.IdentityTokenError({ audience, cause: new Error("no token service") })),
			});
			const http = sigstore();
			const error = yield* Effect.flip(signWith(http, {}, failing));
			assert.instanceOf(error, SigningError);
			assert.strictEqual(error.kind, "identity");
			assert.instanceOf(error.cause, IdentityToken.IdentityTokenError);
			assert.strictEqual(http.sent.length, 0);
		}),
	);

	it.effect("a token with no subject and a refusal of Fulcio's are kind `certificate`", () =>
		Effect.gen(function* () {
			const unreadable = sigstore();
			const noSubject = yield* Effect.flip(signWith(unreadable, {}, holding("not-a-jwt")));
			assert.strictEqual(noSubject.kind, "certificate");
			assert.strictEqual(unreadable.sent.length, 0);

			const http = sigstore({ fulcio: () => Effect.succeed(refused) });
			const error = yield* Effect.flip(signWith(http));
			assert.strictEqual(error.kind, "certificate");
			assert.include(Cause.pretty(Cause.fail(error)), "Fulcio answered with status 400 (code 3: no)");
			assert.strictEqual(http.sent.length, 1);
		}),
	);

	it.effect("a certificate for another key is kind `certificate`, and nothing is logged", () =>
		Effect.gen(function* () {
			const { publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
			const other = publicKey.export({ type: "spki", format: "der" }).toString("base64");
			const http = sigstore({ fulcio: () => Effect.succeed(issued(other)) });
			const error = yield* Effect.flip(signWith(http));
			assert.strictEqual(error.kind, "certificate");
			assert.include(Cause.pretty(Cause.fail(error)), "Fulcio's certificate is not for the key that was sent");
			assert.strictEqual(http.sent.length, 1);
		}),
	);

	it.effect("a refusal of Rekor's and an entry with no inclusion proof are kind `transparencyLog`", () =>
		Effect.gen(function* () {
			const refusal = yield* Effect.flip(signWith(sigstore({ rekor: () => Effect.succeed(refused) })));
			assert.strictEqual(refusal.kind, "transparencyLog");

			const { inclusionProof: _, ...verification } = ENTRY.verification;
			const unproven: Answer = { status: 201, body: { abc: { ...ENTRY, verification } } };
			const error = yield* Effect.flip(signWith(sigstore({ rekor: () => Effect.succeed(unproven) })));
			assert.strictEqual(error.kind, "transparencyLog");
			assert.include(Cause.pretty(Cause.fail(error)), "Rekor's entry has no inclusion proof");
		}),
	);

	it.effect("a statement that is not JSON is kind `bundle`, and costs no token", () =>
		Effect.gen(function* () {
			const signer = yield* SigstoreSigner;
			const circular: Record<string, unknown> = {};
			circular.self = circular;
			const unwritable = InTotoStatement.forSubject({
				name: "widget",
				digest: HEX as Sha256Digest,
				predicateType: "https://example.test/predicate/v1",
				predicate: circular,
			});
			const error = yield* Effect.flip(signer.sign(unwritable));
			assert.strictEqual(error.kind, "bundle");
			assert.instanceOf(error.cause, TypeError);
		}).pipe(
			Effect.provide(
				SigstoreSigner.layer.pipe(
					Layer.provide([IdentityToken.layerTest({ token: () => Effect.die("asked for a token") }), sigstore().layer]),
				),
			),
		),
	);

	it.effect("keeps the token out of every failure and of the span that ends with it", () =>
		Effect.gen(function* () {
			const echo: Answer = { status: 403, body: { code: 7, message: `rejected ${TOKEN}` } };
			const failing = [
				sigstore({ fulcio: () => Effect.succeed(echo) }),
				sigstore({ rekor: () => Effect.succeed(refused) }),
				sigstore({ fulcio: (request) => Effect.die(request) }),
			];
			for (const [index, http] of failing.entries()) {
				const { exit, spans } = yield* SpanCapture.run(signWith(http));
				assert.isTrue(Exit.isFailure(exit), `${index}`);
				if (!Exit.isFailure(exit)) return;
				assert.notInclude(Cause.pretty(exit.cause), TOKEN, `${index}`);
				assertNoToken([exit, spans]);
			}
		}),
	);
});

describe("SigstoreSigner.sign time limit", () => {
	/** An effect that never ends, and tells `reached` that it began. */
	const stalled = (reached: Deferred.Deferred<void>) =>
		Effect.andThen(Deferred.succeed(reached, undefined), Effect.never);

	it.effect("fails with the kind of the step that was running when 60 seconds have passed", () =>
		Effect.gen(function* () {
			for (const kind of ["identity", "certificate", "transparencyLog"] as const) {
				const reached = yield* Deferred.make<void>();
				const stall = () => stalled(reached);
				const http = sigstore({
					...(kind === "certificate" ? { fulcio: stall } : {}),
					...(kind === "transparencyLog" ? { rekor: stall } : {}),
				});
				const identity = kind === "identity" ? IdentityToken.layerTest({ token: stall }) : holding(TOKEN);
				const fiber = yield* Effect.forkChild(Effect.flip(signWith(http, {}, identity)));
				yield* Deferred.await(reached);

				yield* TestClock.adjust("59999 millis");
				assert.isUndefined(fiber.pollUnsafe(), kind);
				yield* TestClock.adjust("1 millis");

				const error = yield* Fiber.join(fiber);
				assert.strictEqual(error.kind, kind);
				assert.isTrue(Cause.isTimeoutError(error.cause));
			}
		}),
	);

	it.effect("takes another limit, which bounds the retries too", () =>
		Effect.gen(function* () {
			const reached = yield* Deferred.make<void>();
			const unavailable: Answer = { status: 503, body: {} };
			const http = sigstore({ fulcio: () => Effect.as(Deferred.succeed(reached, undefined), unavailable) });
			const fiber = yield* Effect.forkChild(Effect.flip(signWith(http, { timeout: "1 second" })));
			yield* Deferred.await(reached);
			yield* TestClock.adjust("1 second");

			const error = yield* Fiber.join(fiber);
			assert.strictEqual(error.kind, "certificate");
			assert.isTrue(Cause.isTimeoutError(error.cause));
			assert.strictEqual(http.sent.length, 2);
		}),
	);
});

describe("SigstoreSigner doubles", () => {
	it.effect("makeTest dies when run rather than fabricating a bundle", () =>
		Effect.gen(function* () {
			// A bundle that looks signed and is not is exactly the failure an
			// attestation exists to prevent, so no honest default answer exists.
			// Calling `sign` only builds the effect; the death is in its Exit.
			const exit = yield* Effect.exit(SigstoreSigner.makeTest().sign(statement));
			assert.strictEqual(exit._tag, "Failure");
			const die = exit._tag === "Failure" ? exit.cause.reasons.find(Cause.isDieReason) : undefined;
			assert.match(
				String((die?.defect as Error | undefined)?.message),
				/SigstoreSigner\.makeTest: sign\(\) was called but not stubbed — a fabricated bundle/,
			);
		}),
	);

	it.effect("layerTest answers with whatever a test stubs", () =>
		Effect.gen(function* () {
			const signer = yield* SigstoreSigner;
			assert.strictEqual(yield* signer.sign(statement), CANNED_BUNDLE);
		}).pipe(Effect.provide(SigstoreSigner.layerTest({ sign: () => Effect.succeed(CANNED_BUNDLE) }))),
	);
});
