// @module-tag parity
// The proof that replacing `@sigstore/sign` kept its request bodies and its
// bundle: the library and `SigstoreSigner` sign the same statement
// against the same local Fulcio and Rekor, and what each sent and built is
// compared as text, so member order and every left-out member count too. Then
// `@sigstore/verify`, which shares no code with the signer, judges the bundles.
//
// What differs between two signings is masked, and only when it is exactly what
// this signing's own exchange with the services says it should be. A wrong value,
// or the right one in the wrong place, stays visible and fails the comparison.
//
//   Fulcio request    publicKey.content          its base64 text; the PEM armour and line lengths stay
//                     proofOfPossession          the harness refuses one that does not verify
//   Rekor request     envelope signature         the bundle's own
//                     verifiers[0]               the PEM text Fulcio answered with
//   bundle            certificate.rawBytes       the DER in that PEM
//                     signatures[0].sig          the one sent to Rekor
//                     tlogEntries[0] logIndex, integratedTime, signedEntryTimestamp, rootHash,
//                       checkpoint.envelope, canonicalizedBody       this entry's, from Rekor's answer
//
// Without a log there is no second request, so there the signature is masked with
// nothing in the exchanges to hold it to: `node:crypto` verifies it instead.
//
// The second parity test gives both signers one recorded answer of the public
// log, so there nothing under `tlogEntries` is masked.

import { X509Certificate, verify } from "node:crypto";
import { assert, describe, it } from "@effect/vitest";
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { Depth } from "@effected/testing";
import { bundleFromJSON, bundleToJSON } from "@sigstore/bundle";
import type { Witness } from "@sigstore/sign";
import { DSSEBundleBuilder, FulcioSigner, RekorWitness } from "@sigstore/sign";
import type { VerificationPolicy } from "@sigstore/verify";
import { PolicyError, VerificationError, Verifier, toSignedEntity } from "@sigstore/verify";
import { Effect, Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import type { Sha256Digest } from "../src/index.js";
import { IN_TOTO_PAYLOAD_TYPE, InTotoStatement, SigstoreSigner } from "../src/index.js";
import { createEntry } from "../src/internal/rekor.js";
import recorded from "./fixtures/rekor/entry.json" with { type: "json" };
import type { Exchange, Harness } from "./support/sigstore-harness.js";
import { startHarness } from "./support/sigstore-harness.js";

const ISSUER = "https://token.actions.githubusercontent.com";

const SUBJECT = "https://github.com/effected-dev/effected/.github/workflows/release.yml@refs/heads/main";

const jwt = (claims: object): string =>
	[{ alg: "RS256", typ: "JWT" }, { iss: ISSUER, aud: "sigstore", ...claims }, "signature"]
		.map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
		.join(".");

const TOKEN = jwt({ sub: SUBJECT });

const statementOf = (predicate: Record<string, unknown>): InTotoStatement =>
	InTotoStatement.forSubject({
		name: "pkg:npm/%40effected/sbom@0.1.0",
		digest: "6a13657ec19f43b1d7b95c2f0a1c1e5b8d4f7a206a13657ec19f43b1d7b95c2f" as Sha256Digest,
		predicateType: "https://example.test/predicate/v1",
		predicate,
	});

const STATEMENT = statementOf({ builder: "zoë 署名 🔏", nested: { list: [1, null, "\u0000\n"] } });

interface Case {
	readonly name: string;
	readonly statement: InTotoStatement;
	readonly token: string;
}

const email = jwt({ sub: "1234", email: "dev@example.test", email_verified: true });

const CASES = Depth.pick<ReadonlyArray<Case>>({
	sample: [
		{ name: "a statement that is not ASCII", statement: STATEMENT, token: TOKEN },
		{ name: "a token with an email", statement: STATEMENT, token: email },
	],
	full: [
		{ name: "a statement that is not ASCII", statement: STATEMENT, token: TOKEN },
		{ name: "a token with an email", statement: STATEMENT, token: email },
		{ name: "an empty predicate", statement: statementOf({}), token: TOKEN },
		{ name: "a subject that is not ASCII", statement: STATEMENT, token: jwt({ sub: "https://example.test/zoë" }) },
		// The payload lengths of a base64 group: none, one and two bytes over.
		...["a", "ab", "abc"].map((pad) => ({
			name: `a predicate padded with ${pad}`,
			statement: statementOf({ pad }),
			token: TOKEN,
		})),
		{ name: "a payload of 1 MiB", statement: statementOf({ pad: "é".repeat(2 ** 19) }), token: TOKEN },
	],
});

const harness = (options?: Parameters<typeof startHarness>[0]) =>
	Effect.acquireRelease(
		Effect.promise(() => startHarness(options)),
		({ close }) => Effect.promise(close),
	);

/** A bundle's JSON text, with the exchanges that made it. */
interface Signed {
	readonly bundle: string;
	readonly exchanges: ReadonlyArray<Exchange>;
}

/** Signs as `run` does and takes the exchanges it made off the harness's list. */
const recording = <A, E, R>(services: Harness, run: Effect.Effect<A, E, R>) =>
	run.pipe(
		Effect.map((bundle): Signed => ({ bundle: JSON.stringify(bundle), exchanges: services.requests.splice(0) })),
	);

const signWithLibrary = (
	services: Harness,
	{ statement, token }: Omit<Case, "name">,
	witnesses: Array<Witness> = [new RekorWitness({ rekorBaseURL: services.rekorUrl, entryType: "dsse" })],
) =>
	recording(
		services,
		Effect.promise(async () => {
			const signer = new FulcioSigner({
				fulcioBaseURL: services.fulcioUrl,
				identityProvider: { getToken: async () => token },
			});
			const artifact = { data: Buffer.from(statement.toJson()), type: IN_TOTO_PAYLOAD_TYPE };
			return bundleToJSON(await new DSSEBundleBuilder({ signer, witnesses }).create(artifact));
		}),
	);

const signWithKit = (services: Harness, { statement, token }: Omit<Case, "name">, transparencyLog = true) =>
	recording(
		services,
		Effect.gen(function* () {
			const signer = yield* SigstoreSigner;
			return yield* signer.sign(statement);
		}).pipe(
			Effect.provide(
				SigstoreSigner.layerWith({
					fulcioBaseUrl: services.fulcioUrl,
					rekorBaseUrl: services.rekorUrl,
					transparencyLog,
				}).pipe(Layer.provide([IdentityToken.layerStatic(Redacted.make(token)), FetchHttpClient.layer])),
			),
		),
	);

const base64 = (text: string, from: BufferEncoding = "utf8"): string => Buffer.from(text, from).toString("base64");

/** Replaces each string of `json` that is one of `values`' values with that value's name, keys left alone. */
const masked = (json: string, values: Readonly<Record<string, string>>): string => {
	const names = new Map(Object.entries(values).map(([name, value]) => [value, `<${name}>`]));
	return JSON.stringify(
		JSON.parse(json),
		(_key, value) => (typeof value === "string" ? (names.get(value) ?? value) : value),
		2,
	);
};

/** The certificate Fulcio answered with, as PEM text. */
const issuedPem = ([fulcio]: ReadonlyArray<Exchange>): string =>
	JSON.parse(fulcio?.answer ?? "").signedCertificateEmbeddedSct.chain.certificates[0];

/** Whether the bundle's signature is one over the pre-authentication encoding, by the key of the issued certificate. */
const signatureVerifies = ({ bundle, exchanges }: Signed): boolean => {
	const { payload, payloadType, signatures } = JSON.parse(bundle).dsseEnvelope;
	const bytes = Buffer.from(payload, "base64");
	const encoding = Buffer.concat([
		Buffer.from(`DSSEv1 ${Buffer.byteLength(payloadType)} ${payloadType} ${bytes.length} `),
		bytes,
	]);
	const { publicKey } = new X509Certificate(issuedPem(exchanges));
	return verify("sha256", encoding, publicKey, Buffer.from(signatures[0].sig, "base64"));
};

const pemBody = (pem: string): string => pem.replace(/-----.*-----|\s/g, "");

/** What was sent to Fulcio, with the key and its proof masked. */
const fulcioRequest = ({ exchanges }: Signed) => {
	const { answer: _, body, ...rest } = exchanges[0] as Exchange;
	const { publicKey, proofOfPossession } = JSON.parse(body).publicKeyRequest;
	const values = { "public key": publicKey.content, proof: proofOfPossession };
	const layout = publicKey.content.replace(/^(?!-----).+$/gm, (line: string) => "x".repeat(line.length));
	return { ...rest, layout, body: masked(body, values) };
};

/** What was sent to Rekor, with the signature and the certificate masked. */
const rekorRequest = ({ bundle, exchanges }: Signed) => {
	const { answer: _, body, ...rest } = exchanges[1] as Exchange;
	const request = JSON.parse(body);
	const content = request.spec.proposedContent;
	// The envelope is JSON text inside the JSON, and its own text is compared.
	content.envelope = content.envelope.replace(JSON.parse(bundle).dsseEnvelope.signatures[0].sig, "<signature>");
	return { ...rest, body: masked(JSON.stringify(request), { certificate: base64(issuedPem(exchanges)) }) };
};

/** The bundle, with what this signing drew at random and what Rekor made of it masked. */
const maskedBundle = ({ bundle, exchanges }: Signed, log: "own entry" | "recorded entry" | "no entry"): string => {
	const values: Record<string, string> = { certificate: pemBody(issuedPem(exchanges)) };
	if (log === "no entry") {
		values.signature = JSON.parse(bundle).dsseEnvelope.signatures[0].sig;
		return masked(bundle, values);
	}
	const { body, answer } = exchanges[1] as Exchange;
	values.signature = JSON.parse(JSON.parse(body).spec.proposedContent.envelope).signatures[0].sig;
	if (log === "own entry") {
		const [entry] = Object.values<typeof RECORDED>(JSON.parse(answer));
		assert.isDefined(entry);
		if (entry === undefined) return "";
		values.logIndex = String(entry.logIndex);
		values.integratedTime = String(entry.integratedTime);
		values.signedEntryTimestamp = entry.verification.signedEntryTimestamp;
		values.rootHash = base64(entry.verification.inclusionProof.rootHash, "hex");
		values.checkpoint = entry.verification.inclusionProof.checkpoint;
		values.canonicalizedBody = entry.body;
	}
	return masked(bundle, values);
};

const RECORDED = Object.values(recorded)[0] as (typeof recorded)[keyof typeof recorded];

const POLICY: VerificationPolicy = { extensions: { issuer: ISSUER } };

/** `@sigstore/verify`'s answer: `accepted`, or the code it refuses `bundle` with. */
const verdict = (services: Harness, bundle: string, policy: VerificationPolicy = POLICY): string => {
	// Stated, though they are the defaults: one certificate log, one signature log and one timestamp.
	const thresholds = { ctlogThreshold: 1, tlogThreshold: 1, timestampThreshold: 1 };
	try {
		new Verifier(services.trustMaterial, thresholds).verify(toSignedEntity(bundleFromJSON(JSON.parse(bundle))), policy);
		return "accepted";
	} catch (error) {
		if (error instanceof VerificationError || error instanceof PolicyError) return error.code;
		throw error;
	}
};

describe("beside @sigstore/sign", () => {
	for (const { name, ...signing } of CASES) {
		it.live(`sends the same requests and builds the same bundle: ${name}`, () =>
			Effect.gen(function* () {
				const services = yield* harness();
				const library = yield* signWithLibrary(services, signing);
				const kit = yield* signWithKit(services, signing);

				assert.strictEqual(library.exchanges.length, 2);
				assert.strictEqual(kit.exchanges.length, 2);
				assert.deepStrictEqual(fulcioRequest(kit), fulcioRequest(library));
				assert.deepStrictEqual(rekorRequest(kit), rekorRequest(library));
				assert.strictEqual(maskedBundle(kit, "own entry"), maskedBundle(library, "own entry"));

				assert.strictEqual(verdict(services, library.bundle), "accepted");
				assert.strictEqual(verdict(services, kit.bundle), "accepted");
			}),
		);
	}

	it.live("carries an entry of the public log, with its 32-hash proof, as the library does", () =>
		Effect.gen(function* () {
			const services = yield* harness({ rekorAnswer: JSON.stringify(recorded) });
			const signing = { statement: STATEMENT, token: TOKEN };
			const library = yield* signWithLibrary(services, signing);
			const kit = yield* signWithKit(services, signing);
			assert.strictEqual(maskedBundle(kit, "recorded entry"), maskedBundle(library, "recorded entry"));
			assert.strictEqual(
				JSON.parse(kit.bundle).verificationMaterial.tlogEntries[0].inclusionProof.hashes.length,
				RECORDED.verification.inclusionProof.hashes.length,
			);
		}),
	);

	it.live("builds the same bundle without a transparency log, and asks Rekor nothing", () =>
		Effect.gen(function* () {
			const services = yield* harness();
			const signing = { statement: STATEMENT, token: TOKEN };
			const library = yield* signWithLibrary(services, signing, []);
			const kit = yield* signWithKit(services, signing, false);
			assert.strictEqual(library.exchanges.length, 1);
			assert.strictEqual(kit.exchanges.length, 1);
			assert.deepStrictEqual(fulcioRequest(kit), fulcioRequest(library));
			assert.strictEqual(maskedBundle(kit, "no entry"), maskedBundle(library, "no entry"));

			for (const signed of [library, kit]) {
				assert.isTrue(signatureVerifies(signed));
				// The log entry would have been the bundle's only trusted time, which is what the verifier misses first.
				assert.strictEqual(verdict(services, signed.bundle), "TIMESTAMP_ERROR");
			}
			// The control: the other signing's certificate is for another key.
			assert.isFalse(signatureVerifies({ bundle: kit.bundle, exchanges: library.exchanges }));
		}),
	);
});

interface BundleJson {
	readonly verificationMaterial: { tlogEntries: Array<unknown> };
	readonly dsseEnvelope: { payload: string; readonly signatures: Array<{ sig: string }> };
}

/** `bundle` with `change` made to it. */
const altered = (bundle: string, change: (json: BundleJson) => void): string => {
	const json: BundleJson = JSON.parse(bundle);
	change(json);
	return JSON.stringify(json);
};

/** The base64 of the same bytes with one bit of the byte at `index` flipped. */
const flipped = (encoded: string, index: number): string => {
	const bytes = Buffer.from(encoded, "base64");
	bytes.writeUInt8(bytes.readUInt8(index) ^ 1, index);
	return bytes.toString("base64");
};

const alterPayload = (json: BundleJson): void => {
	json.dsseEnvelope.payload = flipped(json.dsseEnvelope.payload, 40);
};

/** In the last byte, so the signature still parses as one. */
const alterSignature = ({ dsseEnvelope }: BundleJson): void => {
	const [signature] = dsseEnvelope.signatures;
	assert.isDefined(signature);
	if (signature !== undefined) {
		signature.sig = flipped(signature.sig, Buffer.from(signature.sig, "base64").length - 1);
	}
};

describe("before @sigstore/verify", () => {
	const signed = Effect.gen(function* () {
		const services = yield* harness();
		const { bundle, exchanges } = yield* signWithKit(services, { statement: STATEMENT, token: TOKEN });
		return { services, bundle, pem: issuedPem(exchanges) };
	});

	it.live("is accepted for the identity in the token, and for no other", () =>
		Effect.gen(function* () {
			const { services, bundle } = yield* signed;
			const identity = { subjectAlternativeName: `^${RegExp.escape(SUBJECT)}$`, extensions: { issuer: ISSUER } };
			assert.strictEqual(verdict(services, bundle, identity), "accepted");
			assert.strictEqual(
				verdict(services, bundle, { ...identity, subjectAlternativeName: "^https://github.com/someone/else$" }),
				"UNTRUSTED_SIGNER_ERROR",
			);
			assert.strictEqual(
				verdict(services, bundle, { ...identity, extensions: { issuer: "https://issuer.test" } }),
				"UNTRUSTED_SIGNER_ERROR",
			);
		}),
	);

	it.live("is refused by who trusts another authority", () =>
		Effect.gen(function* () {
			const { services, bundle } = yield* signed;
			const others = yield* harness();
			const { certificateAuthorities } = others.trustMaterial;
			const trustMaterial = { ...services.trustMaterial, certificateAuthorities };
			assert.strictEqual(verdict({ ...services, trustMaterial }, bundle), "CERTIFICATE_ERROR");
		}),
	);

	it.live("is refused by who trusts another signature log, or another certificate log", () =>
		Effect.gen(function* () {
			const { services, bundle } = yield* signed;
			const { tlogs, ctlogs } = (yield* harness()).trustMaterial;
			const trusting = (other: Partial<Harness["trustMaterial"]>): Harness => ({
				...services,
				trustMaterial: { ...services.trustMaterial, ...other },
			});
			assert.strictEqual(verdict(trusting({ tlogs }), bundle), "TLOG_INCLUSION_PROMISE_ERROR");
			assert.strictEqual(verdict(trusting({ ctlogs }), bundle), "CERTIFICATE_ERROR");
		}),
	);

	it.live("is refused once a byte of the payload or of the signature is changed", () =>
		Effect.gen(function* () {
			const { services, bundle } = yield* signed;
			assert.strictEqual(verdict(services, altered(bundle, alterPayload)), "TLOG_BODY_ERROR");
			assert.strictEqual(verdict(services, altered(bundle, alterSignature)), "TLOG_BODY_ERROR");
		}),
	);

	// The log entry gives both changes above away before the signature is looked at. Here the log vouches for the
	// changed envelope, so the signature over the pre-authentication encoding is all that is left to refuse it.
	it.live("is refused by its signature alone when the log holds the changed envelope", () =>
		Effect.gen(function* () {
			const { services, bundle, pem } = yield* signed;
			const relogged = (change: (json: BundleJson) => void) =>
				Effect.gen(function* () {
					const json: BundleJson = JSON.parse(altered(bundle, change));
					const envelope = {
						payload: Buffer.from(json.dsseEnvelope.payload, "base64"),
						payloadType: IN_TOTO_PAYLOAD_TYPE,
						signature: Buffer.from(json.dsseEnvelope.signatures[0]?.sig ?? "", "base64"),
					};
					const entry = yield* createEntry({ baseUrl: services.rekorUrl, envelope, certificatePem: pem });
					json.verificationMaterial.tlogEntries = [entry];
					return verdict(services, JSON.stringify(json));
				}).pipe(Effect.provide(FetchHttpClient.layer));

			// The control: logging the envelope again, unchanged, still verifies.
			assert.strictEqual(yield* relogged(() => {}), "accepted");
			assert.strictEqual(yield* relogged(alterPayload), "SIGNATURE_ERROR");
			assert.strictEqual(yield* relogged(alterSignature), "SIGNATURE_ERROR");
		}),
	);
});
