/**
 * The S3 client: the service of one bucket, `make` and `layer`, and the errors
 * its operations raise.
 *
 * @packageDocumentation
 */

import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as SigV4 from "@effected/crypto/SigV4";
import * as HttpMetrics from "@effected/http/HttpMetrics";
import * as HttpTracing from "@effected/http/HttpTracing";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import type { Digest, Mac } from "effect/crypto";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import type { S3Address } from "./internal/address.js";
import {
	bucketPath,
	isHeaderValue,
	isMaxKeys,
	isToken,
	isWellFormed,
	keyProblem,
	objectPath,
	resolveAddress,
} from "./internal/address.js";
import type { ErrorDocument, Mismatch } from "./internal/documents.js";
import { readErrorDocument, readListPage } from "./internal/documents.js";
import { readHead, readPutResult } from "./internal/headers.js";
import { outbound } from "./internal/metrics.js";
import { Attr } from "./internal/telemetry.js";
import { decodeDocument } from "./internal/xml.js";
import type * as S3ListPage from "./S3ListPage.js";
import * as S3Object from "./S3Object.js";

/**
 * The operation an S3 error came from.
 *
 * @public
 */
export const Operation = Schema.Literals(["put", "get", "head", "delete", "list"]);

/**
 * The operation an S3 error came from: `put`, `get`, `head`, `delete` or `list`.
 *
 * @public
 */
export type Operation = typeof Operation.Type;

const subject = (operation: Operation, bucket: string, key: string): string =>
	operation === "list"
		? `S3 list of "${key}" in bucket "${bucket}"`
		: `S3 ${operation} of "${key}" in bucket "${bucket}"`;

/**
 * The object does not exist: a `404` to a `get` or `head`.
 *
 * @remarks
 * A `get` reads as this only when the `404` carries an `<Error>` document whose
 * `Code` is `NoSuchKey`, which S3, R2 and MinIO always send. Any other `404` to a
 * `get` (`NoSuchBucket`, an HTML page from a proxy, plain text, an empty body) is
 * {@link S3Client.S3RequestFailedError}: a missing bucket or a misrouted endpoint must not read
 * as a missing object. A `head` answer carries no body, so every `404` to a
 * `head`, including one for a missing bucket, is this error.
 *
 * @public
 */
export class S3NotFoundError extends Schema.TaggedError<S3NotFoundError>()("S3NotFoundError", {
	/** The operation that was answered `404`. */
	operation: Operation,
	/** The bucket the client is bound to. */
	bucket: Schema.String,
	/** The object key. */
	key: Schema.String,
}) {
	/** A sentence naming the operation, bucket and key. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)}: no such object`;
	}
}

/**
 * The object still matches the `ifNoneMatch` ETag a `get` sent: a `304`.
 *
 * @public
 */
export class S3NotModifiedError extends Schema.TaggedError<S3NotModifiedError>()("S3NotModifiedError", {
	/** Always `get`: the only operation that sends `If-None-Match` and reads a body. */
	operation: Operation,
	/** The bucket the client is bound to. */
	bucket: Schema.String,
	/** The object key. */
	key: Schema.String,
	/** The ETag the store answered with, quotes included, when it sent one. */
	etag: Schema.optionalKey(Schema.String),
}) {
	/** A sentence naming the key and, when known, the unchanged ETag. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)}: not modified${this.etag === undefined ? "" : ` (ETag ${this.etag})`}`;
	}
}

/**
 * A conditional `put` lost: a `412`.
 *
 * @remarks
 * `ifNoneMatch: "*"` loses when an object already holds the key, which is exactly
 * the first-write-wins case; `ifMatch` loses when the object changed.
 *
 * A conditional write that races another write to the same key can also lose as
 * {@link S3Client.S3ConditionalConflictError} (a `409`) instead: the condition was never
 * evaluated, so the write may still win. A first-write-wins caller handles both:
 * retry on `S3ConditionalConflictError`, and treat `S3PreconditionFailedError` as "another
 * writer already holds the key". Catching this error alone reads a lost race as an
 * infrastructure failure.
 *
 * @public
 */
export class S3PreconditionFailedError extends Schema.TaggedError<S3PreconditionFailedError>()(
	"S3PreconditionFailedError",
	{
		/** Always `put`: the only operation that sends a write condition. */
		operation: Schema.Literal("put"),
		/** The bucket the client is bound to. */
		bucket: Schema.String,
		/** The object key. */
		key: Schema.String,
	},
) {
	/** A sentence naming the key. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)}: precondition failed`;
	}
}

/**
 * A conditional `put` raced another write to the same key: a `409` whose `<Error>`
 * document's `Code` is `ConditionalRequestConflict`. Retry the write.
 *
 * @remarks
 * AWS documents this answer for a conditional write (`ifNoneMatch` or `ifMatch`)
 * that overlaps a concurrent write, or a delete, of the same key, and says to retry
 * the upload: unlike {@link S3Client.S3PreconditionFailedError}, the condition did not lose, it
 * was not decided. The client does not retry on its own (no method does); compose
 * `Effect.retry` at the call site with a schedule that backs off, so the write still
 * in flight can land before the next attempt, for example
 * `Effect.retry({ while: (error) => error._tag === "S3ConditionalConflictError", schedule: Schedule.exponential("100 millis"), times: 3 })`.
 * An immediate retry is likely to meet the same conflict.
 * A retried `ifNoneMatch: "*"` write that then finds the key taken fails as
 * `S3PreconditionFailedError`, which is the first-write-wins answer. A `409` with any
 * other `Code`, or with no error document, stays {@link S3Client.S3RequestFailedError}.
 *
 * @public
 */
export class S3ConditionalConflictError extends Schema.TaggedError<S3ConditionalConflictError>()(
	"S3ConditionalConflictError",
	{
		/** Always `put`: the only operation that sends a write condition. */
		operation: Schema.Literal("put"),
		/** The bucket the client is bound to. */
		bucket: Schema.String,
		/** The object key. */
		key: Schema.String,
	},
) {
	/** A sentence naming the key and saying to retry. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)}: conflicted with a concurrent write; retry the write`;
	}
}

/**
 * The store answered with a status the operation does not accept.
 *
 * @remarks
 * `code`, `s3Message` and `requestId` come from the `<Error>` document when the body
 * was one, and are absent otherwise (a `HEAD` carries no body; a proxy answers with
 * HTML). `s3Message` is the store's own text, passed through `HttpRedaction.text`.
 * A `200` whose body is an `<Error>` document is this error with `status` `200`.
 *
 * @public
 */
export class S3RequestFailedError extends Schema.TaggedError<S3RequestFailedError>()("S3RequestFailedError", {
	/** The operation that failed. */
	operation: Operation,
	/** The bucket the client is bound to. */
	bucket: Schema.String,
	/** The object key, or the prefix for a listing. */
	key: Schema.String,
	/** The HTTP status. */
	status: Schema.Number,
	/** The `<Error>` document's `Code`, such as `AccessDenied` or `NoSuchBucket`. */
	code: Schema.optionalKey(Schema.String),
	/** The `<Error>` document's `Message`. */
	s3Message: Schema.optionalKey(Schema.String),
	/** The `<Error>` document's `RequestId`, for the store's support. */
	requestId: Schema.optionalKey(Schema.String),
}) {
	/** A sentence naming the status and, when known, the store's code, message and request id. */
	override get message(): string {
		const code = this.code === undefined ? "" : ` (${this.code})`;
		const text = this.s3Message === undefined ? "" : `: ${this.s3Message}`;
		const request = this.requestId === undefined ? "" : ` [request ${this.requestId}]`;
		return `${subject(this.operation, this.bucket, this.key)} failed with status ${this.status}${code}${text}${request}`;
	}
}

/**
 * The store answered, but not with what the operation reads.
 *
 * @remarks
 * A listing whose root is not `ListBucketResult` (an HTML page, an empty body, text
 * that is not XML), a page missing an element its meaning depends on, or a
 * successful `put`, `get` or `head` without the ETag the result carries. Never an
 * empty listing: an answer the client cannot read is a failure. `cause` is the XML
 * decoder's error when there was one.
 *
 * @public
 */
export class S3MalformedResponseError extends Schema.TaggedError<S3MalformedResponseError>()(
	"S3MalformedResponseError",
	{
		/** The operation whose answer could not be read. */
		operation: Operation,
		/** The bucket the client is bound to. */
		bucket: Schema.String,
		/** The object key, or the prefix for a listing. */
		key: Schema.String,
		/** The HTTP status of the answer. */
		status: Schema.Number,
		/** What the client expected, such as `a ListBucketResult document`. */
		expected: Schema.String,
		/** What it found instead, such as `a root element <html>`. */
		received: Schema.String,
		/** The XML decoder's error, when the body did not decode. */
		cause: Schema.optionalKey(Schema.Defect()),
	},
) {
	/** A sentence naming what was expected and what was received. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)}: expected ${this.expected}, received ${this.received} (status ${this.status})`;
	}
}

/**
 * The request did not complete: the connection failed, or the body could not be read.
 *
 * @remarks
 * `cause` is the `HttpClientError` through `HttpRedaction.cause`: core's error keeps
 * the live request, the SigV4 `authorization` and session token included, as
 * readable fields, and the redacted copy keeps neither.
 *
 * @public
 */
export class S3TransportError extends Schema.TaggedError<S3TransportError>()("S3TransportError", {
	/** The operation that did not complete. */
	operation: Operation,
	/** The bucket the client is bound to. */
	bucket: Schema.String,
	/** The object key, or the prefix for a listing. */
	key: Schema.String,
	/** The redacted client error. */
	cause: Schema.Defect(),
}) {
	/** A sentence naming the operation. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)} did not complete`;
	}
}

/**
 * Why a request was refused before it was signed.
 *
 * @public
 */
export const InvalidRequestReason = Schema.Literals([
	"empty-key",
	"key-too-long",
	"dot-segment",
	"malformed-unicode",
	"metadata-name",
	"metadata-duplicate",
	"header-value",
	"max-keys",
]);

/**
 * Why a request was refused before it was signed: `empty-key`, `key-too-long`
 * (over 1024 UTF-8 bytes), `dot-segment` (a `.` or `..` path segment, which a URL
 * collapses), `malformed-unicode` (a key, listing option or string body holding a
 * lone UTF-16 surrogate, which has no UTF-8 encoding: a key or option cannot be
 * percent-encoded or signed, and a body would be stored with U+FFFD in its place), `metadata-name` (not an HTTP token), `metadata-duplicate` (two
 * names that differ only in case, which would be one header), `header-value` (a character
 * outside printable US-ASCII) or `max-keys` (not an integer from 1 to 1000).
 *
 * @public
 */
export type InvalidRequestReason = typeof InvalidRequestReason.Type;

/** One rule per reason; a `Record` so a reason added without a rule fails to compile. */
const INVALID_REQUEST_RULES: Readonly<Record<InvalidRequestReason, string>> = {
	"empty-key": "the key is empty",
	"key-too-long": "the key is longer than 1024 UTF-8 bytes",
	"dot-segment": 'the key has a "." or ".." segment, which a URL collapses',
	"malformed-unicode": "the value holds a lone UTF-16 surrogate, which cannot be encoded or signed",
	"metadata-name": "the metadata name is not an HTTP token",
	"metadata-duplicate": "two metadata names differ only in case and would be one header",
	"header-value": "the value holds a character outside printable US-ASCII",
	"max-keys": "maxKeys must be an integer from 1 to 1000",
};

/**
 * The caller's input cannot be sent: nothing was signed or sent.
 *
 * @public
 */
export class S3InvalidRequestError extends Schema.TaggedError<S3InvalidRequestError>()("S3InvalidRequestError", {
	/** The operation that was refused. */
	operation: Operation,
	/** The bucket the client is bound to. */
	bucket: Schema.String,
	/** The object key, or the prefix for a listing. */
	key: Schema.String,
	/** Which rule the input broke. */
	reason: InvalidRequestReason,
	/** The option or header that broke it: `key`, `body`, `maxKeys`, `range`, `metadata.<name>` and so on. */
	field: Schema.String,
}) {
	/** A sentence naming the field and the rule. */
	override get message(): string {
		return `${subject(this.operation, this.bucket, this.key)} refused: ${this.field}: ${INVALID_REQUEST_RULES[this.reason]}`;
	}
}

/**
 * Every error an {@link S3Client.S3Client} operation can raise.
 *
 * @public
 */
export type S3Error =
	| S3NotFoundError
	| S3NotModifiedError
	| S3PreconditionFailedError
	| S3ConditionalConflictError
	| S3RequestFailedError
	| S3MalformedResponseError
	| S3TransportError
	| S3InvalidRequestError;

/**
 * What `put` can raise. No `S3NotFoundError`: a put creates the object.
 *
 * @public
 */
export type PutError =
	| S3PreconditionFailedError
	| S3ConditionalConflictError
	| S3RequestFailedError
	| S3MalformedResponseError
	| S3TransportError
	| S3InvalidRequestError;

/**
 * What `get` can raise. No `S3PreconditionFailedError`: a get sends no `If-Match`, and
 * `If-None-Match` answers `304`.
 *
 * @public
 */
export type GetError =
	| S3NotFoundError
	| S3NotModifiedError
	| S3RequestFailedError
	| S3MalformedResponseError
	| S3TransportError
	| S3InvalidRequestError;

/**
 * What `head` can raise. No `S3NotModifiedError`: a head sends no conditional header.
 *
 * @public
 */
export type HeadError =
	S3NotFoundError | S3RequestFailedError | S3MalformedResponseError | S3TransportError | S3InvalidRequestError;

/**
 * What `delete` can raise. No `S3NotFoundError`: deleting a missing object succeeds, as
 * it does on S3. No `S3MalformedResponseError`: a delete reads nothing from a success.
 *
 * @public
 */
export type DeleteError = S3RequestFailedError | S3TransportError | S3InvalidRequestError;

/**
 * What `list` and `listAll` can raise.
 *
 * @public
 */
export type ListError = S3RequestFailedError | S3MalformedResponseError | S3TransportError | S3InvalidRequestError;

/**
 * The key pair, and optional session token, the client signs with.
 *
 * @remarks
 * All three are `Redacted` and read only where a request is signed. The access
 * key id is not a secret in the cryptographic sense (it appears in every
 * `authorization` header), but it names an account, so it is kept out of logs too.
 *
 * @public
 */
export interface Credentials {
	/** The access key id. */
	readonly accessKeyId: Redacted.Redacted<string>;
	/** The secret access key. */
	readonly secretAccessKey: Redacted.Redacted<string>;
	/** A temporary session token, sent as `x-amz-security-token`. */
	readonly sessionToken?: Redacted.Redacted<string>;
}

/**
 * How to reach one bucket.
 *
 * @public
 */
export interface Options {
	/** The bucket every operation addresses. */
	readonly bucket: string;
	/** The signing region: the bucket's region on AWS, `auto` for Cloudflare R2, `us-east-1` for most MinIO setups. */
	readonly region: string;
	/**
	 * A custom endpoint, such as `https://<account>.r2.cloudflarestorage.com` or
	 * `http://localhost:9000`. Omitted, the client targets AWS at
	 * `https://s3.<region>.amazonaws.com`. An endpoint path, if any, is kept in
	 * front of the bucket.
	 */
	readonly endpoint?: string;
	/** The credentials to sign with. */
	readonly credentials: Credentials;
	/**
	 * Address the bucket as the first path segment (`<endpoint>/<bucket>/<key>`)
	 * rather than as a host label (`<bucket>.<host>/<key>`).
	 *
	 * @defaultValue `true` when `endpoint` is set (R2, MinIO and Spaces all accept
	 * path style), `false` for AWS itself, except for a bucket name holding a dot
	 * over `https`: as a host label it would not match the store's wildcard
	 * certificate, so it is addressed path style. Set `false` explicitly to address
	 * a dotted bucket as a host label anyway.
	 */
	readonly forcePathStyle?: boolean;
}

/**
 * Options for {@link S3Client.Shape.put}.
 *
 * @public
 */
export interface PutOptions {
	/**
	 * `"*"` writes only when no object holds the key, so the first write wins;
	 * an ETag writes only when the object's ETag differs. A lost condition is
	 * `S3PreconditionFailedError`; a write that raced another one to the key is
	 * `S3ConditionalConflictError`, to retry.
	 */
	readonly ifNoneMatch?: string;
	/**
	 * Write only when the object's ETag is this one; a lost condition is
	 * `S3PreconditionFailedError`, a race with another write `S3ConditionalConflictError`.
	 */
	readonly ifMatch?: string;
	/**
	 * The `Content-Type` to store.
	 *
	 * @defaultValue `text/plain; charset=utf-8` for a string body, `application/octet-stream` for bytes.
	 */
	readonly contentType?: string;
	/** User metadata, sent as `x-amz-meta-<name>`; names are HTTP tokens and values printable US-ASCII. */
	readonly metadata?: Readonly<Record<string, string>>;
}

/**
 * Options for {@link S3Client.Shape.get}.
 *
 * @public
 */
export interface GetOptions {
	/** Answer `S3NotModifiedError` instead of the body when the object's ETag is still this one. */
	readonly ifNoneMatch?: string;
	/** A `Range` header value, such as `bytes=0-9` or `bytes=-100`. */
	readonly range?: string;
}

/**
 * Options for {@link S3Client.Shape.list}: the ListObjectsV2 query.
 *
 * @public
 */
export interface ListOptions {
	/** Only keys that begin with this prefix. */
	readonly prefix?: string;
	/** Roll keys up to the first occurrence of this delimiter after the prefix, into `commonPrefixes`. */
	readonly delimiter?: string;
	/** Only keys after this one, in the store's order. */
	readonly startAfter?: string;
	/** The `nextContinuationToken` of the previous page. */
	readonly continuationToken?: string;
	/**
	 * The page size, an integer from 1 to 1000.
	 *
	 * @defaultValue the store's own, 1000 on S3 and R2
	 */
	readonly maxKeys?: number;
}

/**
 * Options for {@link S3Client.Shape.listAll}.
 *
 * @remarks
 * No `delimiter`: the stream carries object summaries only, so the common prefixes
 * a delimiter produces would be dropped without a word; page through `list` to
 * read them. No `continuationToken`: the stream follows them itself.
 *
 * @public
 */
export interface ListAllOptions {
	/** Only keys that begin with this prefix. */
	readonly prefix?: string;
	/** Only keys after this one; sent on the first page only. */
	readonly startAfter?: string;
	/** The page size, an integer from 1 to 1000. */
	readonly maxKeys?: number;
}

/**
 * The operations of one bucket.
 *
 * @remarks
 * Every method's `R` is `never`: the client resolves `HttpClient`, `Digest` and
 * `Mac` once, when it is made. No method times out or retries on its own; compose
 * `Effect.timeout` and `Effect.retry` at the call site. A timed-out request is
 * interrupted and its connection released.
 *
 * @public
 */
export interface Shape {
	/**
	 * Write an object; a lost `ifNoneMatch` or `ifMatch` is `S3PreconditionFailedError`,
	 * and a conditional write that raced another write to the key (a `409`
	 * `ConditionalRequestConflict`) is `S3ConditionalConflictError`: retry the write, as
	 * AWS documents. A first-write-wins caller handles both; the client retries
	 * neither. A string body is sent as UTF-8; one holding a lone UTF-16 surrogate
	 * has no UTF-8 encoding and is refused as `S3InvalidRequestError`
	 * (`malformed-unicode`, field `body`). A `Uint8Array` body is sent as given.
	 */
	readonly put: (
		key: string,
		body: Uint8Array | string,
		options?: PutOptions,
	) => Effect.Effect<S3Object.S3PutResult, PutError>;
	/** Read an object; a `404` `NoSuchKey` is `S3NotFoundError`, any other `404` `S3RequestFailedError`, and `304` is `S3NotModifiedError`. */
	readonly get: (key: string, options?: GetOptions) => Effect.Effect<S3Object.S3Object, GetError>;
	/** Read an object's metadata; `404` is `S3NotFoundError`. */
	readonly head: (key: string) => Effect.Effect<S3Object.S3ObjectHead, HeadError>;
	/** Delete an object; deleting a missing object succeeds, as on S3. */
	readonly delete: (key: string) => Effect.Effect<void, DeleteError>;
	/** Read one ListObjectsV2 page, strictly. */
	readonly list: (options?: ListOptions) => Effect.Effect<S3ListPage.S3ListPage, ListError>;
	/** Every object under a prefix, following continuation tokens page by page. */
	readonly listAll: (options?: ListAllOptions) => Stream.Stream<S3ListPage.S3ObjectSummary, ListError>;
}

/**
 * A minimal client for one bucket of an S3-compatible store: AWS S3, Cloudflare
 * R2, MinIO, Spaces.
 *
 * @remarks
 * Conditional `put`, `get`, `head`, `delete` and a strict ListObjectsV2 (`list`,
 * and `listAll` as a `Stream`), signed with `@effected/crypto`'s `SigV4`. Needs
 * core `HttpClient.HttpClient`, `Digest.Digest` and `Mac.Mac` when it is made:
 * provide `FetchHttpClient.layer` (`effect/http`), and `Digest.layerWebCrypto`
 * with `Mac.layerWebCrypto` and `SecureRandom.layerWebCrypto` (`effect/crypto`) on
 * any WebCrypto runtime, Workers included, or `NodeCrypto.layerDigest` and
 * `NodeCrypto.layerMac` on Node.
 *
 * Every response body is drained; every kept cause goes through
 * `HttpRedaction.cause`; no trace context is sent to the store. A listing whose
 * body is not a `ListBucketResult` fails as `S3MalformedResponseError` (or as
 * `S3RequestFailedError` for an `<Error>` document) and never reads as an empty page.
 *
 * @example
 * ```ts
 * import * as S3Client from "@effected/s3/S3Client";
 * import { Effect, Layer, Redacted } from "effect";
 * import { Digest, Mac, SecureRandom } from "effect/crypto";
 * import { FetchHttpClient } from "effect/http";
 *
 * const Archive = S3Client.layer({
 *   bucket: "build-webhooks",
 *   region: "auto",
 *   endpoint: "https://<account>.r2.cloudflarestorage.com",
 *   credentials: {
 *     accessKeyId: Redacted.make("<access key id>"),
 *     secretAccessKey: Redacted.make("<secret access key>"),
 *   },
 * });
 *
 * const AppLayer = Archive.pipe(
 *   Layer.provide(FetchHttpClient.layer),
 *   Layer.provide(Digest.layerWebCrypto),
 *   Layer.provide(Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
 * );
 *
 * const program = Effect.gen(function* () {
 *   const s3 = yield* S3Client.S3Client;
 *   yield* s3.put("raw/1.json", "{}", { ifNoneMatch: "*", contentType: "application/json" });
 *   return (yield* s3.get("raw/1.json")).text;
 * });
 *
 * Effect.runPromise(program.pipe(Effect.provide(AppLayer)));
 * ```
 *
 * @public
 */
export class S3Client extends Context.Service<S3Client, Shape>()("@effected/s3/S3Client") {}

/** One answer, its body drained whatever the status. */
interface Answer {
	readonly status: number;
	readonly headers: Readonly<Record<string, string>>;
	readonly body: Uint8Array;
}

interface Exchange {
	readonly method: "GET" | "PUT" | "HEAD" | "DELETE";
	readonly path: string;
	readonly query?: ReadonlyArray<readonly [string, string]>;
	readonly headers?: Readonly<Record<string, string>>;
	readonly body?: Uint8Array;
	readonly contentType?: string;
}

const encoder = new TextEncoder();

/**
 * Make a client for one bucket, without a service tag.
 *
 * @remarks
 * For a program that talks to two buckets: make two clients and keep them as
 * values, or give each its own service. Bad options (an empty bucket or
 * region, a bucket with `/`, an endpoint that is not an `http:` or `https:` URL
 * or carries a query, fragment or credentials, a bucket a host label cannot
 * carry without `forcePathStyle`) are a wiring mistake and die here.
 *
 * @public
 */
export const make = (options: Options): Effect.Effect<Shape, never, HttpClient.HttpClient | Digest.Digest | Mac.Mac> =>
	Effect.gen(function* () {
		// A wiring mistake (an empty bucket, an endpoint that is not a URL) throws
		// here and dies at construction: it is not a runtime condition to branch on.
		const address: S3Address = yield* Effect.sync(() => resolveAddress(options));
		// The store is a third party: `b3` and `traceparent` would hand it this
		// process's trace and span ids on every request. They are unsigned, so the
		// signature does not change; the client span is still recorded locally.
		// Every request leaves through here, so the HTTP instruments count each attempt once.
		const http = HttpMetrics.instrument(HttpTracing.withoutPropagation(yield* HttpClient.HttpClient), outbound);
		const crypto = yield* Effect.context<Digest.Digest | Mac.Mac>();
		const { bucket } = address;

		const invalid = (operation: Operation, key: string, reason: InvalidRequestReason, field: string) =>
			new S3InvalidRequestError({ operation, bucket, key, reason, field });

		/** Refuse input that cannot be sent, before anything is signed. */
		const checkHeaders = (
			operation: Operation,
			key: string,
			headers: Readonly<Record<string, string | undefined>>,
		): Effect.Effect<Record<string, string>, S3InvalidRequestError> => {
			const out: Record<string, string> = {};
			for (const [field, value] of Object.entries(headers)) {
				if (value === undefined) continue;
				if (!isHeaderValue(value)) return Effect.fail(invalid(operation, key, "header-value", field));
				out[field] = value;
			}
			return Effect.succeed(out);
		};

		const checkKey = (operation: Operation, key: string): Effect.Effect<void, S3InvalidRequestError> => {
			const problem = keyProblem(key);
			return problem === undefined ? Effect.void : Effect.fail(invalid(operation, key, problem, "key"));
		};

		const transport = (operation: Operation, key: string) => (cause: unknown) =>
			new S3TransportError({ operation, bucket, key, cause: HttpRedaction.cause(cause) });

		/**
		 * Sign, send and drain one exchange. The body is read on every status, so
		 * the connection goes back to the pool and an error document can be read.
		 */
		const exchange = (operation: Operation, key: string, spec: Exchange): Effect.Effect<Answer, S3TransportError> =>
			Effect.gen(function* () {
				const credentials: SigV4.Credentials = {
					accessKeyId: Redacted.value(options.credentials.accessKeyId),
					secretAccessKey: options.credentials.secretAccessKey,
					...(options.credentials.sessionToken === undefined ? {} : { sessionToken: options.credentials.sessionToken }),
					region: options.region,
					service: "s3",
				};
				const signed = yield* SigV4.sign(
					{
						method: spec.method,
						host: address.host,
						path: spec.path,
						...(spec.query === undefined ? {} : { query: spec.query }),
						headers: spec.headers ?? {},
						...(spec.body === undefined ? {} : { body: spec.body }),
						// From `Clock`, so `TestClock` drives the signing instant.
						now: yield* DateTime.now,
					},
					credentials,
				).pipe(
					Effect.provideContext(crypto),
					// Keys and the bucket are validated before signing, so a refused path
					// is a broken invariant, and a CryptoError a broken `Mac` layer.
					Effect.catchTags({
						SigV4PathError: (error) => Effect.die(error),
						CryptoError: (error) => Effect.die(error),
					}),
				);
				// The target exactly as signed, never re-encoded.
				const url = `${address.origin}${signed.path}${signed.query === "" ? "" : `?${signed.query}`}`;
				const base = HttpClientRequest.make(spec.method)(url, { headers: signed.headers });
				const request =
					spec.body === undefined ? base : HttpClientRequest.bodyUint8Array(base, spec.body, spec.contentType);
				const response = yield* http.execute(request);
				const body = new Uint8Array(yield* response.arrayBuffer);
				return { status: response.status, headers: response.headers, body };
			}).pipe(Effect.mapError(transport(operation, key)));

		/** The `<Error>` document an answer carries, if its body is one. */
		const errorDocument = (answer: Answer): Effect.Effect<Option.Option<ErrorDocument>> =>
			answer.body.byteLength === 0
				? Effect.succeedNone
				: decodeDocument(answer.body).pipe(
						Effect.map(readErrorDocument),
						Effect.orElseSucceed(() => Option.none<ErrorDocument>()),
					);

		const failed = (operation: Operation, key: string, status: number, document: Option.Option<ErrorDocument>) =>
			new S3RequestFailedError({
				operation,
				bucket,
				key,
				status,
				...Option.match(document, {
					onNone: () => ({}),
					onSome: (doc) => ({
						...(doc.code === undefined ? {} : { code: doc.code }),
						...(doc.message === undefined ? {} : { s3Message: HttpRedaction.text(doc.message) }),
						...(doc.requestId === undefined ? {} : { requestId: doc.requestId }),
					}),
				}),
			});

		const requestFailed = (
			operation: Operation,
			key: string,
			answer: Answer,
		): Effect.Effect<never, S3RequestFailedError> =>
			Effect.flatMap(errorDocument(answer), (document) => Effect.fail(failed(operation, key, answer.status, document)));

		const malformed = (operation: Operation, key: string, status: number, mismatch: Mismatch, cause?: unknown) =>
			new S3MalformedResponseError({
				operation,
				bucket,
				key,
				status,
				expected: mismatch.expected,
				received: mismatch.received,
				...(cause === undefined ? {} : { cause }),
			});

		const fromResult = <A>(
			operation: Operation,
			key: string,
			status: number,
			result: Result.Result<A, Mismatch>,
		): Effect.Effect<A, S3MalformedResponseError> =>
			Result.isSuccess(result)
				? Effect.succeed(result.success)
				: Effect.fail(malformed(operation, key, status, result.failure));

		const isSuccess = (status: number): boolean => status >= 200 && status < 300;

		const put = Effect.fn("effected.s3.S3Client.put")(function* (
			key: string,
			body: Uint8Array | string,
			putOptions?: PutOptions,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.bucket]: bucket, [Attr.keyLength]: key.length });
			yield* checkKey("put", key);
			// `TextEncoder` writes U+FFFD for a lone surrogate, so the store would hold
			// bytes the caller never wrote, under a payload hash that agrees with them.
			if (typeof body === "string" && !isWellFormed(body)) {
				return yield* invalid("put", key, "malformed-unicode", "body");
			}
			const bytes = typeof body === "string" ? encoder.encode(body) : body;
			const contentType =
				putOptions?.contentType ??
				(typeof body === "string" ? "text/plain; charset=utf-8" : "application/octet-stream");
			const metadata: Record<string, string | undefined> = {};
			for (const [name, value] of Object.entries(putOptions?.metadata ?? {})) {
				if (!isToken(name)) return yield* invalid("put", key, "metadata-name", `metadata.${name}`);
				const field = `x-amz-meta-${name.toLowerCase()}`;
				// Header names are case-insensitive: `A` and `a` would be one header,
				// and one of the two values would be dropped without a word.
				if (Object.hasOwn(metadata, field)) {
					return yield* invalid("put", key, "metadata-duplicate", `metadata.${name}`);
				}
				metadata[field] = value;
			}
			const headers = yield* checkHeaders("put", key, {
				"content-type": contentType,
				"if-none-match": putOptions?.ifNoneMatch,
				"if-match": putOptions?.ifMatch,
				...metadata,
			});
			const answer = yield* exchange("put", key, {
				method: "PUT",
				path: objectPath(address, key),
				headers,
				body: bytes,
				contentType,
			});
			if (answer.status === 412) return yield* new S3PreconditionFailedError({ operation: "put", bucket, key });
			if (answer.status === 409) {
				const document = yield* errorDocument(answer);
				// AWS answers a conditional write that races another write with
				// `409 ConditionalRequestConflict` and says to retry; any other 409
				// (`OperationAborted`, a proxy's page) stays a plain refusal.
				const code = Option.flatMap(document, (doc) => Option.fromUndefinedOr(doc.code));
				if (Option.isSome(code) && code.value === "ConditionalRequestConflict") {
					return yield* new S3ConditionalConflictError({ operation: "put", bucket, key });
				}
				return yield* failed("put", key, answer.status, document);
			}
			if (!isSuccess(answer.status)) return yield* requestFailed("put", key, answer);
			return yield* fromResult("put", key, answer.status, readPutResult(answer.headers));
		}, SpanSeal.seal);

		const get = Effect.fn("effected.s3.S3Client.get")(function* (key: string, getOptions?: GetOptions) {
			yield* Effect.annotateCurrentSpan({ [Attr.bucket]: bucket, [Attr.keyLength]: key.length });
			yield* checkKey("get", key);
			const headers = yield* checkHeaders("get", key, {
				"if-none-match": getOptions?.ifNoneMatch,
				range: getOptions?.range,
			});
			const answer = yield* exchange("get", key, { method: "GET", path: objectPath(address, key), headers });
			if (answer.status === 304) {
				const etag = answer.headers.etag;
				return yield* new S3NotModifiedError({
					operation: "get",
					bucket,
					key,
					...(etag === undefined ? {} : { etag }),
				});
			}
			if (answer.status === 404) {
				const document = yield* errorDocument(answer);
				// Only a `NoSuchKey` document is a missing object. S3, R2 and MinIO all
				// send one on a GET 404; anything else (`NoSuchBucket`, an HTML proxy
				// page, plain text, an empty body) is a misrouted or misconfigured
				// request, and reading it as "no such object" would hide that.
				const code = Option.flatMap(document, (doc) => Option.fromUndefinedOr(doc.code));
				if (Option.isSome(code) && code.value === "NoSuchKey") {
					return yield* new S3NotFoundError({ operation: "get", bucket, key });
				}
				return yield* failed("get", key, answer.status, document);
			}
			if (answer.status !== 200 && answer.status !== 206) return yield* requestFailed("get", key, answer);
			const head = yield* fromResult("get", key, answer.status, readHead(key, answer.headers, answer.body.byteLength));
			const contentRange = answer.headers["content-range"];
			return S3Object.S3Object.make({
				...head,
				body: answer.body,
				...(contentRange === undefined ? {} : { contentRange }),
			});
		}, SpanSeal.seal);

		const head = Effect.fn("effected.s3.S3Client.head")(function* (key: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.bucket]: bucket, [Attr.keyLength]: key.length });
			yield* checkKey("head", key);
			const answer = yield* exchange("head", key, { method: "HEAD", path: objectPath(address, key) });
			// A HEAD answer has no body, so a missing bucket cannot be told apart here.
			if (answer.status === 404) return yield* new S3NotFoundError({ operation: "head", bucket, key });
			if (answer.status !== 200) return yield* requestFailed("head", key, answer);
			return yield* fromResult("head", key, answer.status, readHead(key, answer.headers));
		}, SpanSeal.seal);

		const remove = Effect.fn("effected.s3.S3Client.delete")(function* (key: string) {
			yield* Effect.annotateCurrentSpan({ [Attr.bucket]: bucket, [Attr.keyLength]: key.length });
			yield* checkKey("delete", key);
			const answer = yield* exchange("delete", key, { method: "DELETE", path: objectPath(address, key) });
			if (isSuccess(answer.status)) return;
			const document = yield* errorDocument(answer);
			// S3 answers a missing key with 204; a store that answers 404 NoSuchKey
			// means the same thing. A 404 NoSuchBucket stays a failure.
			const code = Option.flatMap(document, (doc) => Option.fromUndefinedOr(doc.code));
			if (answer.status === 404 && Option.isSome(code) && code.value === "NoSuchKey") return;
			return yield* failed("delete", key, answer.status, document);
		}, SpanSeal.seal);

		const list = Effect.fn("effected.s3.S3Client.list")(function* (listOptions?: ListOptions) {
			const prefix = listOptions?.prefix ?? "";
			yield* Effect.annotateCurrentSpan({ [Attr.bucket]: bucket, [Attr.prefixLength]: prefix.length });
			// Each string option rides in the signed query: a lone surrogate would make
			// `encodeURIComponent` throw inside signing, a defect, not a refusal.
			for (const field of ["prefix", "delimiter", "startAfter", "continuationToken"] as const) {
				const value = listOptions?.[field];
				if (value !== undefined && !isWellFormed(value)) {
					return yield* invalid("list", prefix, "malformed-unicode", field);
				}
			}
			if (listOptions?.maxKeys !== undefined && !isMaxKeys(listOptions.maxKeys)) {
				return yield* invalid("list", prefix, "max-keys", "maxKeys");
			}
			const query: Array<readonly [string, string]> = [["list-type", "2"]];
			if (listOptions?.prefix !== undefined) query.push(["prefix", listOptions.prefix]);
			if (listOptions?.delimiter !== undefined) query.push(["delimiter", listOptions.delimiter]);
			if (listOptions?.startAfter !== undefined) query.push(["start-after", listOptions.startAfter]);
			if (listOptions?.continuationToken !== undefined) {
				query.push(["continuation-token", listOptions.continuationToken]);
			}
			if (listOptions?.maxKeys !== undefined) query.push(["max-keys", String(listOptions.maxKeys)]);
			const answer = yield* exchange("list", prefix, { method: "GET", path: bucketPath(address), query });
			if (answer.status !== 200) return yield* requestFailed("list", prefix, answer);
			const root = yield* decodeDocument(answer.body).pipe(
				Effect.mapError((cause) =>
					malformed(
						"list",
						prefix,
						answer.status,
						{
							expected: "a ListBucketResult document",
							received: answer.body.byteLength === 0 ? "an empty body" : `a body that is not XML: ${cause.message}`,
						},
						cause,
					),
				),
			);
			// A 200 carrying an error document is the store failing, never an empty page.
			const document = readErrorDocument(root);
			if (Option.isSome(document)) return yield* failed("list", prefix, answer.status, document);
			return yield* fromResult("list", prefix, answer.status, readListPage(root));
		}, SpanSeal.seal);

		interface Cursor {
			readonly token: Option.Option<string>;
			readonly first: boolean;
		}

		const listAll = (listAllOptions?: ListAllOptions): Stream.Stream<S3ListPage.S3ObjectSummary, ListError> =>
			// One set of seen tokens per run of the stream, mutated in place: copying
			// it into each cursor would cost O(pages²) on a long listing.
			Stream.suspend(() => {
				const seen = new Set<string>();
				return Stream.paginate<Cursor, S3ListPage.S3ObjectSummary, ListError>(
					{ token: Option.none(), first: true },
					(cursor) =>
						Effect.gen(function* () {
							const page = yield* list({
								...(listAllOptions?.prefix === undefined ? {} : { prefix: listAllOptions.prefix }),
								...(listAllOptions?.maxKeys === undefined ? {} : { maxKeys: listAllOptions.maxKeys }),
								...(cursor.first && listAllOptions?.startAfter !== undefined
									? { startAfter: listAllOptions.startAfter }
									: {}),
								...(Option.isSome(cursor.token) ? { continuationToken: cursor.token.value } : {}),
							});
							if (Option.isNone(page.nextContinuationToken)) return [page.keys, Option.none<Cursor>()] as const;
							const next = page.nextContinuationToken.value;
							if (seen.has(next)) {
								// A store handing back a token it already gave would loop forever.
								return yield* malformed("list", listAllOptions?.prefix ?? "", 200, {
									expected: "a new <NextContinuationToken>",
									received: "a token an earlier page returned",
								});
							}
							seen.add(next);
							return [page.keys, Option.some<Cursor>({ token: Option.some(next), first: false })] as const;
						}),
				);
			});

		return { put, get, head, delete: remove, list, listAll } satisfies Shape;
	});

/**
 * The {@link S3Client.S3Client} service for one bucket.
 *
 * @remarks
 * A parameterized layer factory mints a fresh layer per call and layers memoize
 * by reference — bind the result to a `const` rather than calling it at each
 * composition site, or the client is built twice. Bad options die when the layer
 * is built, as for {@link S3Client.make}.
 *
 * @public
 */
export const layer = (
	options: Options,
): Layer.Layer<S3Client, never, HttpClient.HttpClient | Digest.Digest | Mac.Mac> =>
	Layer.effect(S3Client, make(options));
