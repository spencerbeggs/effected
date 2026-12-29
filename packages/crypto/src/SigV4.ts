/**
 * AWS Signature Version 4 request signing, for S3 and S3-compatible stores
 * such as R2, MinIO and Spaces.
 *
 * @remarks
 * Every HMAC comes from core's `Mac.Mac` service and every SHA-256 from its
 * `Digest.Digest` service, so signing is effectful and needs both in `R`:
 * provide `Mac.layerWebCrypto` (with `SecureRandom.layerWebCrypto`) and
 * `Digest.layerWebCrypto` from `effect/crypto` (Node, Workers, any runtime
 * with WebCrypto), or the platform family layers such as
 * `NodeCrypto.layerMac` and `NodeCrypto.layerDigest`. On the WebCrypto
 * layers, a runtime with no `crypto.subtle` dies rather than failing. Time
 * is never read: the request carries its signing instant.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type { CryptoError, Mac } from "effect/crypto";
import { Digest } from "effect/crypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { utf8 } from "./internal/bytes.js";
import { hmacBytes } from "./internal/hmac.js";
import { Attr } from "./internal/telemetry.js";

const ALGORITHM = "AWS4-HMAC-SHA256";

/**
 * The hex SHA-256 of an empty body: the payload hash of every GET, HEAD
 * and list request.
 *
 * @public
 */
export const EMPTY_PAYLOAD_HASH: string = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

/**
 * The payload hash that signs no body, for streamed or presigned uploads.
 *
 * @public
 */
export const UNSIGNED_PAYLOAD: string = "UNSIGNED-PAYLOAD";

/**
 * A SigV4 request path holds a segment that is exactly `.` or `..`, so it
 * cannot be sent as signed.
 *
 * @remarks
 * Every URL parser collapses such a segment, so the request would reach
 * another path than the one signed; percent-encoding cannot help, since both
 * characters are unreserved. This is caller input, not a wiring defect, which
 * is why it is its own tag rather than a reason on core's `CryptoError`
 * (`effect/crypto`): recover from it with
 * `Effect.catchTag("SigV4PathError", ...)` and let `CryptoError` die.
 * {@link canonicalize} and {@link sign} raise it before anything is hashed or
 * signed.
 *
 * @public
 */
export class SigV4PathError extends Schema.TaggedError<SigV4PathError>()("SigV4PathError", {
	/** The unencoded request path, as the caller passed it. */
	path: Schema.String,
	/** The offending segment: `.` or `..`. */
	segment: Schema.String,
}) {
	override get message(): string {
		return `the SigV4 path "${this.path}" has a "${this.segment}" segment, which a URL collapses, so it cannot be sent as signed`;
	}
}

/**
 * A SigV4 request component holds a lone UTF-16 surrogate, so it cannot be
 * percent-encoded or signed.
 *
 * @remarks
 * Such a string has no UTF-8 form: `encodeURIComponent` throws on it, and a
 * `TextEncoder` would silently substitute U+FFFD, signing bytes the caller
 * never sent. `component` names where it sits (`method`, `host`, `path`,
 * `query-key`, `query-value`, `header-name` or `header-value`) and `subject`
 * the query key or header name it belongs to, when there is one. This is caller
 * input, not a wiring defect: recover with
 * `Effect.catchTag("SigV4EncodingError", ...)`. {@link canonicalize} and
 * {@link sign} raise it before anything is hashed or signed.
 *
 * @public
 */
export class SigV4EncodingError extends Schema.TaggedError<SigV4EncodingError>()("SigV4EncodingError", {
	/** Which part of the request holds the ill-formed string. */
	component: Schema.Literals(["method", "host", "path", "query-key", "query-value", "header-name", "header-value"]),
	/** The query key or header name the value belongs to; absent for the method, host, path, a key and a header name themselves. */
	subject: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		const of = this.subject === undefined ? "" : ` of "${this.subject}"`;
		return `the SigV4 ${this.component}${of} holds a lone UTF-16 surrogate, so it cannot be encoded or signed`;
	}
}

/**
 * The access key, optional session token and scope a signature needs.
 *
 * @public
 */
export interface Credentials {
	/** The access key id, which appears in the `authorization` header. */
	readonly accessKeyId: string;
	/** The secret access key; read only to derive the signing key. */
	readonly secretAccessKey: Redacted.Redacted<string>;
	/** A temporary session token, signed and sent as `x-amz-security-token`. */
	readonly sessionToken?: Redacted.Redacted<string>;
	/** The region, `auto` for Cloudflare R2. */
	readonly region: string;
	/** The service, usually `s3`; the algorithm is not S3-specific. */
	readonly service: string;
}

/**
 * One request to sign.
 *
 * @public
 */
export interface Request {
	/** The HTTP method, upper case. */
	readonly method: string;
	/** The `host` header value, including any non-default port. */
	readonly host: string;
	/**
	 * The unencoded path, `/`-separated. Each segment is encoded here with
	 * {@link encodePath}; send the request to the same encoded path.
	 * One leading `/` is optional; empty segments are kept, as S3 does. A
	 * segment that is exactly `.` or `..` is refused with
	 * {@link SigV4PathError}: every URL parser collapses it, so the
	 * request would reach another path than the one signed.
	 */
	readonly path: string;
	/** The unencoded query parameters; repeated names as pairs. */
	readonly query?: Readonly<Record<string, string>> | ReadonlyArray<readonly [string, string]>;
	/** Headers to sign, in any case and any order. */
	readonly headers?: Readonly<Record<string, string>>;
	/** The body, hashed when `payloadHash` is absent; empty when omitted. */
	readonly body?: Uint8Array | string;
	/**
	 * The payload hash to sign, overriding the body's: a precomputed hex
	 * SHA-256, {@link EMPTY_PAYLOAD_HASH} or {@link UNSIGNED_PAYLOAD}.
	 */
	readonly payloadHash?: string;
	/** The signing instant. Explicit so a signature is reproducible. */
	readonly now: Date | DateTime.DateTime;
}

/**
 * The canonical form of a request, as {@link canonicalize} returns it.
 *
 * @public
 */
export interface Canonical {
	/** Every header to send, names lower-cased, including those signing adds besides `authorization`. */
	readonly headers: Readonly<Record<string, string>>;
	/** The canonical request string the signature covers. */
	readonly canonicalRequest: string;
	/** The encoded canonical path, with its leading `/`: the path to send. */
	readonly path: string;
	/** The canonical query string, without a leading `?`; empty when there is none. */
	readonly query: string;
	/** The `;`-joined, sorted names of the signed headers. */
	readonly signedHeaders: string;
	/** The payload hash signed and sent as `x-amz-content-sha256`. */
	readonly payloadHash: string;
	/** The signing instant as `20130524T000000Z`. */
	readonly amzDate: string;
	/** The signing day as `20130524`. */
	readonly dateStamp: string;
}

/**
 * What {@link sign} returns: the headers to send and the request target
 * they were signed for.
 *
 * @remarks
 * Send the request to `${endpoint}${path}`, followed by `?${query}` when
 * `query` is not empty, and re-encode neither: both are exactly the strings
 * the signature covers.
 *
 * @public
 */
export interface Signed {
	/** Every header to send, names lower-cased, `authorization` included. */
	readonly headers: Record<string, string>;
	/** The encoded canonical path, with its leading `/`, exactly as signed. */
	readonly path: string;
	/** The canonical query string, without a leading `?`; empty when there is none. */
	readonly query: string;
}

/** RFC 3986 percent-encoding: everything but `A-Z a-z 0-9 - _ . ~`. */
const encodeComponent = (value: string): string =>
	encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Percent-encode a path one segment at a time, keeping the slashes.
 *
 * @remarks
 * RFC 3986: everything but `A-Z a-z 0-9 - _ . ~` is escaped, including
 * `!'()*`, which `encodeURIComponent` leaves alone and AWS does not. A key
 * holding one of them otherwise signs one path and requests another, and
 * fails as an opaque `SignatureDoesNotMatch`. {@link sign} already
 * returns the encoded path it signed; send that rather than re-encoding.
 *
 * Pure, and it does not normalise: `.` and `..` segments are unreserved,
 * so they pass through unchanged, and a URL parser then collapses them.
 * {@link canonicalize} and {@link sign} refuse such a path
 * with {@link SigV4PathError}.
 *
 * @public
 */
export const encodePath = (path: string): string => path.split("/").map(encodeComponent).join("/");

/**
 * The unencoded path's segments, refusing a `.` or `..` one. Only the exact
 * segments: a literal `%2e` is encoded to `%252e`, which no URL collapses.
 */
const checkSegments = (path: string): Effect.Effect<void, SigV4PathError> => {
	const segment = path.split("/").find((part) => part === "." || part === "..");
	return segment === undefined ? Effect.void : Effect.fail(new SigV4PathError({ path, segment }));
};

type Component = ConstructorParameters<typeof SigV4EncodingError>[0]["component"];

/**
 * Every string that enters the canonical request as text (method, host, path,
 * query, header names and values), refusing a lone surrogate: it has no
 * UTF-8 form, so `encodeURIComponent` would throw and a `TextEncoder` would
 * sign U+FFFD instead of what the caller sent.
 */
const checkWellFormed = (request: Request): Effect.Effect<void, SigV4EncodingError> => {
	const refuse = (component: Component, value: string, subject?: string) =>
		value.isWellFormed()
			? undefined
			: new SigV4EncodingError({ component, ...(subject === undefined ? {} : { subject }) });
	const query = request.query;
	const pairs: ReadonlyArray<readonly [string, string]> =
		query === undefined
			? []
			: Array.isArray(query)
				? (query as ReadonlyArray<readonly [string, string]>)
				: Object.entries(query);
	const headers = Object.entries(request.headers ?? {});
	const failure =
		refuse("method", request.method) ??
		refuse("host", request.host) ??
		refuse("path", request.path) ??
		pairs
			.map(([key, value]) => refuse("query-key", key) ?? refuse("query-value", value, key))
			.find((e) => e !== undefined) ??
		headers
			.map(([name, value]) => refuse("header-name", name) ?? refuse("header-value", value, name))
			.find((e) => e !== undefined);
	return failure === undefined ? Effect.void : Effect.fail(failure);
};

const timestamps = (now: Date | DateTime.DateTime): { readonly amzDate: string; readonly dateStamp: string } => {
	const millis = now instanceof Date ? now.getTime() : DateTime.toEpochMillis(now);
	const amzDate = `${new Date(millis)
		.toISOString()
		.replace(/[:-]|\.\d{3}/g, "")
		.slice(0, 15)}Z`;
	return { amzDate, dateStamp: amzDate.slice(0, 8) };
};

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const canonicalQuery = (query: Request["query"]): string => {
	if (query === undefined) return "";
	const pairs: ReadonlyArray<readonly [string, string]> = Array.isArray(query)
		? (query as ReadonlyArray<readonly [string, string]>)
		: Object.entries(query);
	return pairs
		.map(([key, value]) => [encodeComponent(key), encodeComponent(value)] as const)
		.sort(([ak, av], [bk, bv]) => compare(ak, bk) || compare(av, bv))
		.map(([key, value]) => `${key}=${value}`)
		.join("&");
};

const sha256Hex = (data: Uint8Array): Effect.Effect<string, never, Digest.Digest> =>
	Digest.Digest.use((digest) => digest.digestHex(Digest.sha256, data));

/**
 * The canonical request and the headers it covers.
 *
 * @remarks
 * Exported so a test can pin it against AWS's own documented canonical
 * requests. The path is encoded per segment, the query encoded and sorted
 * by name then value, and the payload hash is `payloadHash` when given or
 * the SHA-256 of the body otherwise. A path with a `.` or `..` segment
 * fails with {@link SigV4PathError}, and a method, host, path, query key
 * or value, or header name or value holding a lone UTF-16 surrogate with
 * {@link SigV4EncodingError}, both before anything is hashed. No HMAC is
 * taken here, so it needs only `Digest.Digest` and never fails with
 * `CryptoError`.
 *
 * @public
 */
export const canonicalize = (
	request: Request,
	credentials: Credentials,
): Effect.Effect<Canonical, SigV4PathError | SigV4EncodingError, Digest.Digest> =>
	Effect.gen(function* () {
		// Before anything is hashed: a path no URL can carry is never signed.
		yield* checkSegments(request.path);
		yield* checkWellFormed(request);
		const { amzDate, dateStamp } = timestamps(request.now);
		const body = utf8(request.body ?? new Uint8Array(0));
		// An empty body's hash is a constant: no digest call for every GET and HEAD.
		const payloadHash = request.payloadHash ?? (body.byteLength === 0 ? EMPTY_PAYLOAD_HASH : yield* sha256Hex(body));

		const headers: Record<string, string> = {};
		for (const [name, value] of Object.entries(request.headers ?? {})) headers[name.toLowerCase()] = value;
		headers.host = request.host;
		headers["x-amz-date"] = amzDate;
		headers["x-amz-content-sha256"] = payloadHash;
		if (credentials.sessionToken !== undefined) {
			headers["x-amz-security-token"] = Redacted.value(credentials.sessionToken);
		}

		// Sorted, lower-cased and whitespace-collapsed. The order is not
		// cosmetic: the signature covers this exact string, and any other order
		// is rejected with nothing more informative than SignatureDoesNotMatch.
		const names = Object.keys(headers).sort();
		const canonicalHeaders = names
			.map((name) => `${name}:${(headers[name] ?? "").trim().replace(/\s+/g, " ")}\n`)
			.join("");
		const signedHeaders = names.join(";");
		const path = `/${encodePath(request.path.startsWith("/") ? request.path.slice(1) : request.path)}`;
		const query = canonicalQuery(request.query);

		return {
			headers,
			path,
			query,
			signedHeaders,
			payloadHash,
			amzDate,
			dateStamp,
			canonicalRequest: [request.method.toUpperCase(), path, query, canonicalHeaders, signedHeaders, payloadHash].join(
				"\n",
			),
		};
	});

/**
 * Derive the signing key: four nested HMAC-SHA256s over the date, region,
 * service and the literal `aws4_request`.
 *
 * @remarks
 * Exported so a test can reproduce AWS's documented derivation. The
 * result is key material; treat it as secret. Each HMAC runs on core's
 * `Mac.Mac`, required in `R`. The `CryptoError` channel is core's; the
 * first key is `AWS4` plus the secret, never empty, so a well-behaved
 * `Mac` layer does not reach it.
 *
 * On `Mac.layerWebCrypto` this is truly asynchronous: a test that forks it
 * and then adjusts `TestClock` can race or hang; await it or use a latch.
 *
 * @public
 */
export const signingKey = (
	secretAccessKey: Redacted.Redacted<string>,
	dateStamp: string,
	region: string,
	service: string,
): Effect.Effect<Uint8Array, CryptoError.CryptoError, Mac.Mac> =>
	Effect.gen(function* () {
		const dated = yield* hmacBytes("SHA-256", utf8(`AWS4${Redacted.value(secretAccessKey)}`), utf8(dateStamp));
		const regional = yield* hmacBytes("SHA-256", dated, utf8(region));
		const serviced = yield* hmacBytes("SHA-256", regional, utf8(service));
		return yield* hmacBytes("SHA-256", serviced, utf8("aws4_request"));
	});

/**
 * Sign a request, returning the headers to send and the target they cover.
 *
 * @remarks
 * `headers` is the caller's headers, names lower-cased, **plus**
 * everything signing added — `host`, `x-amz-date`,
 * `x-amz-content-sha256`, the optional `x-amz-security-token` and
 * `authorization`. `path` is the encoded canonical path and `query` the
 * canonical query string (no leading `?`, empty when there is none), so
 * the caller sends `${endpoint}${path}`, plus `?${query}` when non-empty,
 * and exactly what was signed reaches the wire. A path with a segment
 * that is exactly `.` or `..` fails with {@link SigV4PathError} before
 * signing: every URL parser collapses it, so the request would reach
 * another path than the one signed, and a method, host, path, query key
 * or value, or header name or value holding a lone UTF-16 surrogate fails
 * with {@link SigV4EncodingError}, naming the component. A string `body` is
 * not checked: it is hashed as the same UTF-8 bytes `fetch` sends. Both are
 * caller input; core's
 * `CryptoError` is a wiring defect (a `Mac` layer refusing a key). Needs
 * `Mac.Mac` and `Digest.Digest` in `R`. The span carries the region and
 * service, never a key or the signature.
 *
 * On `Mac.layerWebCrypto` the HMAC is truly asynchronous: a test that
 * forks a signature and then adjusts `TestClock` can race or hang; await
 * it or use a latch.
 *
 * @public
 */
export const sign: (
	request: Request,
	credentials: Credentials,
) => Effect.Effect<Signed, SigV4PathError | SigV4EncodingError | CryptoError.CryptoError, Digest.Digest | Mac.Mac> =
	Effect.fn("effected.crypto.SigV4.sign")(function* (request: Request, credentials: Credentials) {
		yield* Effect.annotateCurrentSpan({ [Attr.region]: credentials.region, [Attr.service]: credentials.service });
		const { headers, path, query, canonicalRequest, signedHeaders, amzDate, dateStamp } = yield* canonicalize(
			request,
			credentials,
		);
		const scope = `${dateStamp}/${credentials.region}/${credentials.service}/aws4_request`;
		const stringToSign = [ALGORITHM, amzDate, scope, yield* sha256Hex(utf8(canonicalRequest))].join("\n");
		const key = yield* signingKey(credentials.secretAccessKey, dateStamp, credentials.region, credentials.service);
		const signature = Hex.encode(yield* hmacBytes("SHA-256", key, utf8(stringToSign)));
		const signed: Signed = {
			headers: {
				...headers,
				authorization: `${ALGORITHM} Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
			},
			path,
			query,
		};
		return signed;
	}, SpanSeal.seal);
