// Fulcio and Rekor on 127.0.0.1, with a certificate authority, a certificate
// transparency log and a signature log of their own, so a bundle signed against
// them verifies against `trustMaterial` and nothing else does.
//
// The authority and the logs are `@sigstore/mock`'s, the Sigstore project's own
// test double: the certificates, the timestamp embedded in each, the signed entry
// timestamps, and the one-leaf inclusion proofs with their signed checkpoints are
// real. Three things it leaves out are done here, because the services do them:
// Fulcio's check of the proof of possession, the refusal of a signature that is
// not standard base64, and the record Rekor makes of a proposed `dsse` entry
// (hashes in place of the envelope).

import { createHash, generateKeyPairSync, verify } from "node:crypto";
import type { Server } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { text } from "node:stream/consumers";
import { fulcioHandler, initializeCA, initializeCTLog, initializeTLog } from "@sigstore/mock";
import type { TrustMaterial } from "@sigstore/verify";
import { toTrustMaterial } from "@sigstore/verify";

/** One request the harness got, and what it answered. */
export interface Exchange {
	readonly method: string;
	readonly path: string;
	readonly contentType: string | undefined;
	readonly body: string;
	readonly answer: string;
}

export interface Harness {
	readonly fulcioUrl: string;
	readonly rekorUrl: string;
	/** Every exchange so far, in order. */
	readonly requests: Array<Exchange>;
	/** What `@sigstore/verify` must trust to accept what was signed here. */
	readonly trustMaterial: TrustMaterial;
	readonly close: () => Promise<void>;
}

interface Answer {
	readonly status: number;
	readonly body: string;
}

const newKeyPair = () => generateKeyPairSync("ec", { namedCurve: "P-256" });

const sha256 = (data: string | Uint8Array): Buffer => createHash("sha256").update(data).digest();

/** Whether `text` is standard base64 with its padding: `Buffer` also reads base64url, and skips what is neither. */
const isStandardBase64 = (text: string): boolean => /^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0;

/** The claims of the token in a certificate request, and which of them the proof of possession signs. */
const identityIn = (body: string) => {
	const token: string = JSON.parse(body).credentials.oidcIdentityToken;
	const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString());
	return { claims, subjectClaim: claims.email === undefined ? "sub" : "email" };
};

/** Whether the request proves it holds the private half of the key it wants certified. */
const provesPossession = (body: string): boolean => {
	const { claims, subjectClaim } = identityIn(body);
	const { publicKey, proofOfPossession } = JSON.parse(body).publicKeyRequest;
	return (
		isStandardBase64(proofOfPossession) &&
		verify("sha256", Buffer.from(claims[subjectClaim]), publicKey.content, Buffer.from(proofOfPossession, "base64"))
	);
};

/** The signature in the envelope of a proposed `dsse` entry. */
const envelopeSignature = (body: string): string =>
	JSON.parse(JSON.parse(body).spec.proposedContent.envelope).signatures[0].sig;

/** What Rekor records for a proposed `dsse` entry. */
const recordOf = (body: string): object => {
	const { envelope, verifiers } = JSON.parse(body).spec.proposedContent;
	const { payload, signatures } = JSON.parse(envelope);
	const digest = (data: string | Uint8Array) => ({ algorithm: "sha256", value: sha256(data).toString("hex") });
	return {
		apiVersion: "0.0.1",
		kind: "dsse",
		spec: {
			envelopeHash: digest(envelope),
			payloadHash: digest(Buffer.from(payload, "base64")),
			signatures: [{ signature: signatures[0].sig, verifier: verifiers[0] }],
		},
	};
};

const listen = (server: Server): Promise<string> =>
	new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${(server.address() as AddressInfo).port}`));
	});

/**
 * Starts the two services. With `rekorAnswer`, Rekor answers every entry with
 * that text in place of recording it, and what is signed does not verify.
 */
export const startHarness = async (options: { readonly rekorAnswer?: string } = {}): Promise<Harness> => {
	const requests: Array<Exchange> = [];
	let respond: (path: string, body: string) => Promise<Answer>;

	const server = createServer(async (request, response) => {
		const { method = "", url: path = "", headers } = request;
		const body = await text(request);
		const answer = await respond(path, body).catch((error) => ({ status: 400, body: String(error) }));
		requests.push({ method, path, contentType: headers["content-type"], body, answer: answer.body });
		response.writeHead(answer.status, { "content-type": "application/json" }).end(answer.body);
	});
	const close = (): Promise<void> =>
		new Promise((resolve, reject) => {
			server.close((error) => (error ? reject(error) : resolve()));
			// The library's agent keeps its connections open.
			server.closeAllConnections();
		});
	const origin = await listen(server);
	const fulcioUrl = `${origin}/fulcio`;
	const rekorUrl = `${origin}/rekor`;

	// The server listens before the rest is set up, and a caller whose start failed has nothing to close it with.
	try {
		const ctlog = await initializeCTLog(newKeyPair());
		const ca = await initializeCA(newKeyPair(), ctlog);
		const tlog = await initializeTLog(rekorUrl, newKeyPair());

		respond = async (path, body) => {
			if (path === "/fulcio/api/v2/signingCert") {
				if (!provesPossession(body)) return { status: 400, body: "the proof of possession does not verify" };
				const { subjectClaim } = identityIn(body);
				const issued = await fulcioHandler(ca, { subjectClaim }).fn(body);
				return { status: issued.statusCode, body: String(issued.response) };
			}
			if (path === "/rekor/api/v1/log/entries") {
				if (!isStandardBase64(envelopeSignature(body))) return { status: 400, body: "the signature is not base64" };
				return { status: 201, body: options.rekorAnswer ?? JSON.stringify(await tlog.log(recordOf(body))) };
			}
			return { status: 404, body: "" };
		};

		const logInstance = (baseUrl: string, publicKey: Buffer) => ({
			baseUrl,
			hashAlgorithm: 1, // SHA2_256
			publicKey: { rawBytes: publicKey, keyDetails: 5 /* PKIX_ECDSA_P256_SHA_256 */ },
			logId: { keyId: sha256(publicKey) },
			checkpointKeyId: undefined,
			operator: "",
		});
		const root = ca.rootCertificate;

		return {
			fulcioUrl,
			rekorUrl,
			requests,
			trustMaterial: toTrustMaterial({
				mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1",
				certificateAuthorities: [
					{
						subject: { organization: "sigstore.mock", commonName: "sigstore" },
						uri: fulcioUrl,
						certChain: { certificates: [{ rawBytes: Buffer.from(root.buffer, root.byteOffset, root.byteLength) }] },
						validFor: undefined,
						operator: "",
					},
				],
				timestampAuthorities: [],
				tlogs: [logInstance(rekorUrl, tlog.publicKey)],
				ctlogs: [logInstance(`${origin}/ctlog`, ctlog.publicKey)],
			}),
			close,
		};
	} catch (error) {
		await close();
		throw error;
	}
};
