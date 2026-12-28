// The Azure Blob REST transport the Actions cache and artifact backends hand a
// signed (SAS) url for.
//
// The results backend answers a Twirp RPC with a pre-signed blob url and the
// kit moves bytes against it with four operations: put a buffer, put a file,
// get into a buffer, get into a file. That is a handful of plain HTTP calls, so
// the transport is built on Effect's `HttpClient` and `FileSystem` instead of a
// vendor SDK whose install closure was about twenty packages.
//
//   - A payload up to the single-shot threshold is one `PUT` with
//     `x-ms-blob-type: BlockBlob`.
//   - A larger one is `PUT ?comp=block&blockid=<id>` per block, at bounded
//     concurrency, then one `PUT ?comp=blocklist` naming the ids in order.
//   - A download is a `GET`, streamed into a file or collected into bytes.
//
// No request is bounded by total duration, because a multi-gigabyte download
// is one streamed `GET` and a slow, progressing transfer must not be killed.
// Each request is bounded by STALL instead: a `GET` must answer within the
// stall timeout and then deliver a chunk at least that often, and a `PUT`,
// whose progress the HTTP client cannot report, must answer within the stall
// timeout plus its own body size at a floor rate. A block is at most 64 MiB
// and a single shot 128 MiB (256 MiB for buffers), so the floor bounds one
// request, never a whole upload. A stalled request is a transport fault and
// retries like one.
//
// Transient failures (a transport fault, `408`, `429`, `5xx`) retry on a bounded
// schedule; everything else fails at once. Every failure is a
// {@link BlobRequestError}: it carries the method, the status, the service's
// error code and request id, and the url with its SAS credential fields
// redacted. The request itself — `sig` included — is never kept.

import * as Duration from "effect/Duration";
import type * as Effect from "effect/Effect";
import * as E from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type { HttpClient, HttpClientResponse } from "effect/http";
import { HttpBody, HttpClientRequest } from "effect/http";
import * as PlatformError from "effect/PlatformError";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";
import type { DataBlobTransfer, FileBlobTransfer } from "../BlobTransfer.js";
import { BlobTransferError } from "../BlobTransfer.js";
import { blobUrl } from "./blobCause.js";
import { countingRetries } from "./outbound.js";

/**
 * The storage service version sent as `x-ms-version`.
 *
 * @remarks
 * The version `@azure/storage-blob` 12.34 sent, which is the one the transport
 * replaced. A SAS url's own `sv` governs what the signature authorizes; this
 * header selects the REST behaviour of the call.
 *
 * @internal
 */
export const SERVICE_VERSION = "2026-10-06";

const MIB = 1024 * 1024;

/**
 * The transfer sizing. `blockSize` and `concurrency` are what `actions/cache`
 * uses; a multi-gigabyte toolchain cache is the normal case.
 *
 * @internal
 */
export interface BlobTransferOptions {
	/** Payloads up to this many bytes go in one `PUT`. */
	readonly maxSingleShotSize: number;
	/** The size of each block above the threshold. */
	readonly blockSize: number;
	/** Blocks in flight at once. */
	readonly concurrency: number;
	/** The backoff between attempts of a transient failure. */
	readonly retrySchedule: Schedule.Schedule<unknown>;
	/** How many times a transient failure is retried. */
	readonly retries: number;
	/**
	 * How long a request may make no observable progress: the wait for a
	 * `GET`'s response headers, the gap between its body chunks, and the base
	 * allowance of a `PUT`.
	 */
	readonly stallTimeout: Duration.Duration;
	/**
	 * The slowest average upload rate a `PUT` may run at, in bytes per second:
	 * a `PUT` of `n` bytes answers within `stallTimeout + n / uploadFloor`
	 * seconds or counts as stalled.
	 */
	readonly uploadFloor: number;
}

/**
 * The default {@link BlobTransferOptions.stallTimeout}: a minute with no
 * response, or no body chunk, before a request counts as stalled.
 *
 * @internal
 */
export const BLOB_STALL_TIMEOUT: Duration.Duration = Duration.minutes(1);

/**
 * The default {@link BlobTransferOptions.uploadFloor}: 256 KiB/s. A 64 MiB
 * block gets the stall allowance plus 256 seconds, the 128 MiB single shot
 * plus 512 seconds. A link slower than that on average is treated as stalled.
 *
 * @internal
 */
export const BLOB_UPLOAD_FLOOR = 256 * 1024;

/** The sizing `ActionCache` and `Artifact` upload files with. @internal */
export const FILE_OPTIONS: BlobTransferOptions = {
	maxSingleShotSize: 128 * MIB,
	blockSize: 64 * MIB,
	concurrency: 8,
	retrySchedule: Schedule.exponential("1 second", 2),
	retries: 4,
	stallTimeout: BLOB_STALL_TIMEOUT,
	uploadFloor: BLOB_UPLOAD_FLOOR,
};

/** The sizing `BlobStore.githubCache` uploads buffers with. @internal */
export const DATA_OPTIONS: BlobTransferOptions = { ...FILE_OPTIONS, maxSingleShotSize: 256 * MIB };

/**
 * Why a blob request did not succeed.
 *
 * @remarks
 * A plain `Error` subclass rather than a Schema class: it is only ever kept as
 * `BlobTransferError.cause`, and it holds nothing that was not redacted on the
 * way in.
 *
 * @internal
 */
export class BlobRequestError extends Error {
	override readonly name = "BlobRequestError";
	readonly method: string;
	/** The request url with its SAS credential fields redacted. */
	readonly url: string;
	/** The HTTP status, absent for a transport fault. */
	readonly statusCode?: number;
	/** The storage service's `<Code>`, read from an XML error body. */
	readonly code?: string;
	/** The `x-ms-request-id` the service answered with. */
	readonly requestId?: string;

	constructor(fields: {
		readonly method: string;
		readonly url: string;
		readonly message: string;
		readonly statusCode?: number | undefined;
		readonly code?: string | undefined;
		readonly requestId?: string | undefined;
	}) {
		super(fields.message);
		this.method = fields.method;
		this.url = blobUrl(fields.url);
		if (fields.statusCode !== undefined) this.statusCode = fields.statusCode;
		if (fields.code !== undefined) this.code = fields.code;
		if (fields.requestId !== undefined) this.requestId = fields.requestId;
	}
}

const isTransient = (error: BlobRequestError): boolean =>
	error.statusCode === undefined || error.statusCode >= 500 || error.statusCode === 408 || error.statusCode === 429;

/** The service's `<Code>` out of an XML error body. */
const errorCode = (body: string): string | undefined => /<Code>([^<]+)<\/Code>/.exec(body)?.[1];

const base = (method: "PUT" | "GET", url: string) =>
	(method === "PUT" ? HttpClientRequest.put(url) : HttpClientRequest.get(url)).pipe(
		HttpClientRequest.setHeader("x-ms-version", SERVICE_VERSION),
	);

/** A request that made no progress within `after`: a transport fault, so transient. */
const stalled = (method: "PUT" | "GET", url: string, what: string, after: Duration.Duration) =>
	new BlobRequestError({ method, url, message: `${method} ${what} within ${Duration.format(after)}` });

/**
 * Send one request; a non-2xx answer, a transport fault or no answer within
 * `answerWithin` is a {@link BlobRequestError}.
 */
const send = (
	http: HttpClient.HttpClient,
	method: "PUT" | "GET",
	url: string,
	request: HttpClientRequest.HttpClientRequest,
	answerWithin: Duration.Duration,
): Effect.Effect<HttpClientResponse.HttpClientResponse, BlobRequestError> =>
	http.execute(request).pipe(
		// The core error holds the live request, signature included; only its
		// reason survives.
		E.mapError(
			(cause) => new BlobRequestError({ method, url, message: `${method} did not complete (${cause.reason._tag})` }),
		),
		// From the fiber's `Clock`, so a `TestClock` drives it.
		E.timeoutOrElse({
			duration: answerWithin,
			orElse: () => E.fail(stalled(method, url, "had no answer", answerWithin)),
		}),
		E.flatMap((response) => {
			if (response.status >= 200 && response.status < 300) return E.succeed(response);
			return response.text.pipe(
				E.orElseSucceed(() => ""),
				// The error body only adds the service's code; a stalled one is not worth waiting for.
				E.timeoutOrElse({ duration: answerWithin, orElse: () => E.succeed("") }),
				E.flatMap((body) =>
					E.fail(
						new BlobRequestError({
							method,
							url,
							message: `${method} answered ${response.status}`,
							statusCode: response.status,
							code: errorCode(body),
							requestId: response.headers["x-ms-request-id"],
						}),
					),
				),
			);
		}),
	);

/** `attempt`, retried while transient; each run after the first is one retry of a `method` request, counted. */
const withRetry = <A, Err>(
	options: BlobTransferOptions,
	method: "PUT" | "GET",
	attempt: Effect.Effect<A, Err>,
): Effect.Effect<A, Err> =>
	countingRetries(method, attempt, (counted) =>
		E.retry(counted, {
			schedule: options.retrySchedule,
			times: options.retries,
			while: (error) => error instanceof BlobRequestError && isTransient(error),
		}),
	);

const putBody = (
	http: HttpClient.HttpClient,
	options: BlobTransferOptions,
	url: string,
	params: Readonly<Record<string, string>>,
	body: HttpBody.HttpBody,
	blobType: boolean,
): Effect.Effect<void, BlobRequestError> => {
	const request = Object.entries(params).reduce(
		(req, [name, value]) => HttpClientRequest.setUrlParam(req, name, value),
		base("PUT", url).pipe(HttpClientRequest.setBody(body)),
	);
	const typed = blobType ? HttpClientRequest.setHeader(request, "x-ms-blob-type", "BlockBlob") : request;
	return withRetry(options, "PUT", E.asVoid(E.scoped(send(http, "PUT", url, typed, putAllowance(options, body)))));
};

/**
 * How long a `PUT` may take to answer: the stall allowance plus its body at
 * the floor rate. Every body this module sends is a `Uint8Array` (`HttpBody.text`
 * encodes to one too), so its length is known before the request is sent.
 */
const putAllowance = (options: BlobTransferOptions, body: HttpBody.HttpBody): Duration.Duration => {
	const bytes = body._tag === "Uint8Array" ? body.body.byteLength : 0;
	return Duration.sum(options.stallTimeout, Duration.seconds(Math.ceil(bytes / options.uploadFloor)));
};

/**
 * A `GET` body that fails as stalled when no chunk arrives within the stall
 * timeout. Only the gap between chunks is bounded, never the whole body.
 *
 * @internal
 */
export const unstalled = <A, Err>(
	options: BlobTransferOptions,
	url: string,
	body: Stream.Stream<A, Err>,
): Stream.Stream<A, Err | BlobRequestError> =>
	body.pipe(
		Stream.timeoutOrElse({
			duration: options.stallTimeout,
			orElse: () => Stream.fail(stalled("GET", url, "body delivered nothing", options.stallTimeout)),
		}),
	);

/** The fixed-width base64 id of block `index`; every id in a blob must be one length. */
const blockId = (index: number): string => btoa(String(index).padStart(8, "0"));

const blocklistXml = (count: number): string =>
	`<?xml version="1.0" encoding="utf-8"?><BlockList>${Array.from(
		{ length: count },
		(_, index) => `<Latest>${blockId(index)}</Latest>`,
	).join("")}</BlockList>`;

/**
 * Upload `size` bytes, whole or as blocks, reading each span with `read`.
 *
 * @remarks
 * `read` runs once per block, outside the retry: a retried `PUT` sends the
 * same bytes again, which a `Uint8Array` body can do and a consumed stream
 * could not.
 */
const upload = <E>(
	http: HttpClient.HttpClient,
	options: BlobTransferOptions,
	url: string,
	size: number,
	read: (offset: number, length: number) => Effect.Effect<Uint8Array, E>,
): Effect.Effect<void, BlobRequestError | E> => {
	if (size <= options.maxSingleShotSize) {
		return E.flatMap(read(0, size), (bytes) =>
			putBody(http, options, url, {}, HttpBody.uint8Array(bytes, "application/octet-stream"), true),
		);
	}
	const count = Math.ceil(size / options.blockSize);
	return E.forEach(
		Array.from({ length: count }, (_, index) => index),
		(index) =>
			E.flatMap(
				read(index * options.blockSize, Math.min(options.blockSize, size - index * options.blockSize)),
				(bytes) =>
					putBody(
						http,
						options,
						url,
						{ comp: "block", blockid: blockId(index) },
						HttpBody.uint8Array(bytes, "application/octet-stream"),
						false,
					),
			),
		{ concurrency: options.concurrency, discard: true },
	).pipe(
		E.andThen(
			putBody(http, options, url, { comp: "blocklist" }, HttpBody.text(blocklistXml(count), "application/xml"), false),
		),
	);
};

/**
 * Read `length` bytes of `file` from `offset` into one buffer, written as each chunk arrives: the chunks are never
 * held beside the joined copy, so a block costs its own size once. A file that ends early fails, rather than send
 * zero bytes the signature would accept.
 */
const readSpan = (
	fs: FileSystem.FileSystem,
	file: string,
	offset: number,
	length: number,
): Effect.Effect<Uint8Array, PlatformError.PlatformError> =>
	E.suspend(() => {
		const out = new Uint8Array(length);
		let at = 0;
		return fs.stream(file, { offset, bytesToRead: length }).pipe(
			Stream.runForEach((chunk) =>
				E.sync(() => {
					const take = Math.min(chunk.byteLength, length - at);
					out.set(take === chunk.byteLength ? chunk : chunk.subarray(0, take), at);
					at += take;
				}),
			),
			E.flatMap(() =>
				at === length
					? E.succeed(out)
					: E.fail(
							PlatformError.systemError({
								_tag: "UnexpectedEof",
								module: "FileSystem",
								method: "stream",
								description: `expected ${length} bytes at offset ${offset}, read ${at}`,
								pathOrDescriptor: file,
							}),
						),
			),
		);
	});

const uploadFailed = (cause: unknown): BlobTransferError => new BlobTransferError({ reason: "uploadFailed", cause });
const downloadFailed = (cause: unknown): BlobTransferError =>
	new BlobTransferError({ reason: "downloadFailed", cause });

/**
 * The {@link DataBlobTransfer} over `HttpClient`.
 *
 * @internal
 */
export const httpDataTransfer = (
	http: HttpClient.HttpClient,
	options: BlobTransferOptions = DATA_OPTIONS,
): DataBlobTransfer => ({
	uploadData: (url, data) =>
		upload(http, options, url, data.byteLength, (offset, length) =>
			E.succeed(data.subarray(offset, offset + length)),
		).pipe(E.mapError(uploadFailed)),
	downloadToBuffer: (url) =>
		withRetry(
			options,
			"GET",
			E.scoped(
				E.flatMap(send(http, "GET", url, base("GET", url), options.stallTimeout), (response) =>
					unstalled(
						options,
						url,
						response.stream.pipe(
							Stream.mapError(
								(cause) =>
									new BlobRequestError({
										method: "GET",
										url,
										message: `GET body did not complete (${cause.reason._tag})`,
									}),
							),
						),
					).pipe(
						Stream.runCollect,
						E.map((chunks) => {
							const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0));
							let at = 0;
							for (const chunk of chunks) {
								out.set(chunk, at);
								at += chunk.byteLength;
							}
							return out;
						}),
					),
				),
			),
		).pipe(E.mapError(downloadFailed)),
});

/**
 * The {@link FileBlobTransfer} over `HttpClient` and `FileSystem`.
 *
 * @internal
 */
export const httpFileTransfer = (
	http: HttpClient.HttpClient,
	fs: FileSystem.FileSystem,
	options: BlobTransferOptions = FILE_OPTIONS,
): FileBlobTransfer => ({
	uploadFile: (url, file) =>
		E.flatMap(fs.stat(file), (info) =>
			upload(http, options, url, Number(info.size), (offset, length) => readSpan(fs, file, offset, length)),
		).pipe(E.mapError(uploadFailed)),
	downloadToFile: (url, file) =>
		withRetry(
			options,
			"GET",
			E.scoped(
				E.flatMap(send(http, "GET", url, base("GET", url), options.stallTimeout), (response) =>
					unstalled(
						options,
						url,
						response.stream.pipe(
							Stream.mapError(
								(cause) =>
									new BlobRequestError({
										method: "GET",
										url,
										message: `GET body did not complete (${cause.reason._tag})`,
									}),
							),
						),
					).pipe(Stream.run(fs.sink(file))),
				),
			),
		).pipe(E.mapError(downloadFailed)),
});
