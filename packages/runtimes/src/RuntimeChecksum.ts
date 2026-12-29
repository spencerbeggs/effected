// Fetching and reading a publisher's checksum file: the effectful half of a runtime digest, behind
// `@effected/runtimes/checksum`. The pure descriptor says where the file is; this module reads it.

import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import * as Sha256Hex from "@effected/crypto/Sha256Hex";
import * as HttpMetrics from "@effected/http/HttpMetrics";
import * as ResponseBody from "@effected/http/ResponseBody";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import { outbound, outboundClient } from "./internal/metrics.js";
import { shownUrl } from "./internal/shownUrl.js";

/**
 * Where a checksum file is, and which entry in it to read: the shape of a
 * `RuntimeDistribution`'s `checksum` from `@effected/runtimes/distribution`.
 *
 * @public
 */
export interface ChecksumLocation {
	/** The checksum file's URL. */
	readonly url: string;
	/** The archive's file name: the entry inside the file that holds its digest. */
	readonly name: string;
}

/**
 * What {@link RuntimeChecksum.sha256} reads: anything carrying an optional
 * {@link ChecksumLocation} as `checksum`, a `RuntimeDistribution` among them.
 *
 * @public
 */
export interface ChecksumSubject {
	/** Where the publisher's checksum for the archive is; absent when it ships none. */
	readonly checksum?: ChecksumLocation | undefined;
}

/** The bounds stated on {@link RuntimeChecksum}. */
const MAX_BYTES = 65_536;
const TIMEOUT: Duration.Duration = Duration.seconds(10);
const RETRIES = 2;

/**
 * Per-call bounds for {@link RuntimeChecksum.sha256}, each defaulting to its
 * static on {@link RuntimeChecksum}.
 *
 * @public
 */
export interface RuntimeChecksumOptions {
	/**
	 * How long one attempt may take, response and body together. Must be a
	 * finite, positive duration. Defaults to {@link RuntimeChecksum.timeout}.
	 */
	readonly timeout?: Duration.Input | undefined;
	/**
	 * How many times a transient failure is retried: a whole number, `0` for
	 * one attempt and no retry. Defaults to {@link RuntimeChecksum.retries}.
	 */
	readonly retries?: number | undefined;
}

/**
 * A checksum file could not be fetched.
 *
 * @remarks
 * A transport failure, never a statement about the archive: a caller may
 * fall back (to a `--version` probe, say) on this error, but never confuse it
 * with a publisher that ships no checksum, which is `Option.none()` from
 * `RuntimeChecksum.sha256`. `reason` says what happened:
 *
 * - `network` — the request did not complete; `cause` holds the transport
 *   failure, with its request headers redacted.
 * - `timeout` — an attempt outlived its timeout: {@link RuntimeChecksum.timeout},
 *   or the `timeout` option of {@link RuntimeChecksum.sha256}.
 * - `status` — the server answered outside `2xx`; `status` holds the code.
 * - `too-large` — the body passed {@link RuntimeChecksum.maxBytes}, by its
 *   `content-length` or by what arrived.
 *
 * @public
 */
export class ChecksumFetchError extends Schema.TaggedError<ChecksumFetchError>()("ChecksumFetchError", {
	/** The checksum file's URL. */
	url: Schema.String,
	/** What happened. */
	reason: Schema.Literals(["network", "timeout", "status", "too-large"]),
	/** The HTTP status, when the server answered outside `2xx`. */
	status: Schema.optionalKey(Schema.Number),
	/** The transport failure, for `network`. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		const what = {
			network: "could not be fetched",
			timeout: "did not arrive within the time allowed for an attempt",
			status: `answered HTTP ${this.status ?? "status outside 2xx"}`,
			"too-large": `is larger than ${MAX_BYTES} bytes`,
		}[this.reason];
		return `the checksum file ${shownUrl(this.url)} ${what}`;
	}
}

/**
 * A checksum file arrived, but does not name exactly one valid digest for
 * the archive.
 *
 * @remarks
 * An integrity problem, not a transport one: the publisher's file is not
 * what it should be, so no digest is trusted from it. `reason` says why:
 *
 * - `malformed` — a line is neither `<sha256>  <name>` (64 hex digits in
 *   either case) nor part of a PowerShell `Get-FileHash` block for SHA-256,
 *   and `line` is its 1-based number; or the file is not valid UTF-8, and
 *   `line` is absent.
 * - `missing` — no entry names the archive.
 * - `ambiguous` — two or more entries name it, whether or not they agree.
 *
 * @public
 */
export class ChecksumFileError extends Schema.TaggedError<ChecksumFileError>()("ChecksumFileError", {
	/** The checksum file's URL. */
	url: Schema.String,
	/** The archive's file name: the entry looked for. */
	name: Schema.String,
	/** Why no digest was read. */
	reason: Schema.Literals(["malformed", "missing", "ambiguous"]),
	/** The 1-based line that is malformed. */
	line: Schema.optionalKey(Schema.Number),
}) {
	override get message(): string {
		const what = {
			malformed: `is malformed at line ${this.line ?? "?"}`,
			missing: `has no entry for ${this.name}`,
			ambiguous: `has more than one entry for ${this.name}`,
		}[this.reason];
		return `the checksum file ${shownUrl(this.url)} ${what}`;
	}
}

/**
 * Every way reading a runtime's checksum fails.
 *
 * @public
 */
export type RuntimeChecksumError = ChecksumFetchError | ChecksumFileError;

/** One entry of a checksum file: a lowercase digest, and the file it names when it names one. */
interface Entry {
	readonly digest: Sha256Hex.Sha256Hex;
	readonly name?: string;
}

/** A line's shape only: the digest token is validated, and lowered, by `digestOf`. */
const SHA256SUM_LINE = /^(\S+)(?:[ \t][ *](.+))?$/;
const POWERSHELL_LINE = /^(Algorithm|Hash|Path)[ \t]*:[ \t]*(.*)$/;
const digestOf = Schema.decodeUnknownOption(Sha256Hex.Sha256Hex);

type Parsed = { readonly entries: ReadonlyArray<Entry> } | { readonly malformed: number };

/** `sha256sum` output: `<hex>  <name>` or `<hex> *<name>` per line, or one bare `<hex>`. */
const parseSha256sum = (lines: ReadonlyArray<string>): Parsed => {
	const entries: Array<Entry> = [];
	for (const [index, raw] of lines.entries()) {
		const line = raw.trimEnd();
		if (line === "") continue;
		const match = SHA256SUM_LINE.exec(line);
		const digest = match === null ? Option.none() : digestOf(match[1]);
		if (match === null || Option.isNone(digest)) return { malformed: index + 1 };
		entries.push(match[2] === undefined ? { digest: digest.value } : { digest: digest.value, name: match[2] });
	}
	// A bare digest names no file, so it is only meaningful as a per-archive file's one entry.
	const bare = entries.findIndex((entry) => entry.name === undefined);
	return bare !== -1 && entries.length > 1 ? { malformed: bare + 1 } : { entries };
};

/** PowerShell's `Get-FileHash | Format-List`: `Algorithm`, `Hash` and `Path` lines per file, blocks between blanks. */
const parsePowerShell = (lines: ReadonlyArray<string>): Parsed => {
	const entries: Array<Entry> = [];
	let block: { algorithm?: string; hash?: string; path?: string; start: number } | undefined;
	const close = (): number | undefined => {
		if (block === undefined) return undefined;
		const { algorithm, hash, path, start } = block;
		block = undefined;
		const digest = digestOf(hash);
		if (algorithm !== "SHA256" || Option.isNone(digest) || path === undefined) return start;
		const name = path.split(/[\\/]/).at(-1) ?? "";
		entries.push({ digest: digest.value, name });
		return undefined;
	};
	for (const [index, raw] of lines.entries()) {
		const line = raw.trim();
		if (line === "") {
			const bad = close();
			if (bad !== undefined) return { malformed: bad };
			continue;
		}
		const match = POWERSHELL_LINE.exec(line);
		if (match === null) return { malformed: index + 1 };
		block ??= { start: index + 1 };
		const key = match[1] === "Algorithm" ? "algorithm" : match[1] === "Hash" ? "hash" : "path";
		if (block[key] !== undefined) return { malformed: index + 1 };
		block[key] = match[2].trimEnd();
	}
	const bad = close();
	return bad !== undefined ? { malformed: bad } : { entries };
};

const fileError = (source: ChecksumLocation, reason: ChecksumFileError["reason"], line?: number) =>
	ChecksumFileError.make({ url: source.url, name: source.name, reason, ...(line !== undefined ? { line } : {}) });

/** Read the one digest a checksum file holds for `name`. */
const digestFor = (text: string, source: ChecksumLocation): Effect.Effect<Sha256Hex.Sha256Hex, ChecksumFileError> => {
	const lines = text.split(/\r?\n/);
	const powerShell = lines.some((line) => line.trimStart().startsWith("Algorithm"));
	const parsed = powerShell ? parsePowerShell(lines) : parseSha256sum(lines);
	const fail = (reason: ChecksumFileError["reason"], line?: number) => Effect.fail(fileError(source, reason, line));
	if ("malformed" in parsed) return fail("malformed", parsed.malformed);
	const matches = parsed.entries.filter((entry) => entry.name === undefined || entry.name === source.name);
	if (matches.length === 0) return fail("missing");
	if (matches.length > 1) return fail("ambiguous");
	return Effect.succeed(matches[0].digest);
};

/**
 * A failure worth another attempt: the network, a timeout, a 5xx or a 429. A 4xx, an oversized body and a file that
 * is not text are final.
 */
const transient = (error: RuntimeChecksumError): boolean =>
	error._tag === "ChecksumFetchError" &&
	(error.reason === "network" ||
		error.reason === "timeout" ||
		(error.reason === "status" && error.status !== undefined && (error.status >= 500 || error.status === 429)));

/** The bounds one call runs under, resolved and checked. */
interface Bounds {
	readonly timeout: Duration.Duration;
	readonly retries: number;
}

/**
 * Resolve the options over the statics. A bad bound is a wiring error, so it dies naming the option, as the
 * resolvers' numeric bounds do. `Duration.fromInput(NaN)` is zero, so a raw non-finite number is refused first.
 */
const boundsOf = (options: RuntimeChecksumOptions | undefined): Effect.Effect<Bounds> => {
	const input = options?.timeout ?? TIMEOUT;
	const timeout = typeof input === "number" && !Number.isFinite(input) ? Option.none() : Duration.fromInput(input);
	if (Option.isNone(timeout) || !Duration.isFinite(timeout.value) || !Duration.isPositive(timeout.value)) {
		return Effect.die(new Error("RuntimeChecksum.sha256: timeout must be a finite, positive duration"));
	}
	const retries = options?.retries ?? RETRIES;
	if (!Number.isSafeInteger(retries) || retries < 0) {
		return Effect.die(new Error("RuntimeChecksum.sha256: retries must be a whole number, 0 or more"));
	}
	return Effect.succeed({ timeout: timeout.value, retries });
};

/** One attempt: GET the file and read at most `MAX_BYTES` of it as UTF-8, all within the attempt's timeout. */
const fetchOnce = (
	source: ChecksumLocation,
	timeout: Duration.Duration,
): Effect.Effect<string, RuntimeChecksumError, HttpClient.HttpClient> => {
	const { url } = source;
	const network = (cause: unknown) =>
		ChecksumFetchError.make({ url, reason: "network", cause: HttpRedaction.cause(cause) });
	return Effect.gen(function* () {
		const client = outboundClient(yield* HttpClient.HttpClient);
		const response = yield* client.get(url).pipe(Effect.mapError(network));
		if (response.status < 200 || response.status >= 300) {
			return yield* ChecksumFetchError.make({ url, reason: "status", status: response.status });
		}
		// A declared length over the cap is refused unread, and the stream stops at the chunk that crosses it.
		return yield* ResponseBody.readLimitedText(response, { maxBytes: MAX_BYTES }).pipe(
			Effect.catchTags({
				HttpClientError: (error) => Effect.fail(network(error)),
				HttpBodyTooLargeError: () => Effect.fail(ChecksumFetchError.make({ url, reason: "too-large" })),
				HttpBodyDecodeError: () => Effect.fail(fileError(source, "malformed")),
			}),
		);
	}).pipe(
		Effect.timeoutOrElse({
			duration: timeout,
			orElse: () => Effect.fail(ChecksumFetchError.make({ url, reason: "timeout" })),
		}),
	);
};

/** {@link fetchOnce}, retried on a transient failure with exponential backoff, each retry counted. */
const fetchText = (
	source: ChecksumLocation,
	bounds: Bounds,
): Effect.Effect<string, RuntimeChecksumError, HttpClient.HttpClient> =>
	HttpMetrics.countRetries(outbound, "GET", fetchOnce(source, bounds.timeout), (counted) =>
		Effect.retry(counted, { schedule: Schedule.exponential("500 millis"), times: bounds.retries, while: transient }),
	);

/**
 * The publisher's SHA-256 digest for a runtime archive, fetched from the
 * checksum file its `RuntimeDistribution` names.
 *
 * @remarks
 * Needs `HttpClient` alone; provide `FetchHttpClient.layer` at the edge.
 * Lives on `@effected/runtimes/checksum`, apart from the pure
 * `./distribution` subpath and from the resolvers, so an Action bundle that
 * imports it carries neither the resolvers nor their release snapshots.
 *
 * @public
 */
export class RuntimeChecksum {
	/**
	 * The most bytes a checksum file may hold: 64 KiB. The largest file
	 * published (Node.js's `SHASUMS256.txt`) is about 3 KiB.
	 */
	static readonly maxBytes: number = MAX_BYTES;

	/**
	 * How long one attempt may take, response and body together: 10 seconds.
	 */
	static readonly timeout: Duration.Duration = TIMEOUT;

	/**
	 * How many times a transient failure is retried: 2, so at most three
	 * attempts, after 500 ms and then 1 s.
	 */
	static readonly retries: number = RETRIES;

	/**
	 * The archive's SHA-256 digest as a `Sha256Hex.Sha256Hex` from `@effected/crypto`
	 * (64 lowercase hex digits), from the publisher's checksum file.
	 *
	 * @remarks
	 * Three outcomes, kept apart so a caller can act on each:
	 *
	 * - `Option.none()` — the distribution has no `checksum`: the publisher
	 *   ships none for this release. No request is sent.
	 * - `Option.some(digest)` — the file names the archive exactly once.
	 * - a {@link ChecksumFetchError} — the file could not be fetched; or a
	 *   {@link ChecksumFileError} — it arrived but does not name exactly one
	 *   valid digest for the archive.
	 *
	 * The file's digests are read in either case and answered in lower case,
	 * so a publisher that prints upper case matches the digest a caller
	 * computes. A file that is not valid UTF-8 is a `malformed`
	 * {@link ChecksumFileError} with no `line`.
	 *
	 * Bounds: each attempt has `options.timeout`, by default
	 * {@link RuntimeChecksum.timeout} (10 s), for the response and its body,
	 * and the body is cut off past {@link RuntimeChecksum.maxBytes} (64 KiB),
	 * by its `content-length` or by what arrives. A network failure, a
	 * timeout, a `5xx` or a `429` is retried `options.retries` times, by
	 * default {@link RuntimeChecksum.retries} (2), with exponential backoff
	 * from 500 ms; `retries: 0` makes one attempt. Any other status, an
	 * oversized body and a malformed file fail at once. With the defaults the
	 * worst case is three timed-out attempts, about 32 seconds. A timeout
	 * that is not a finite, positive duration, or a `retries` that is not a
	 * whole number of 0 or more, is a defect. Each attempt counts in
	 * `effected.runtimes.http.requests` and
	 * `effected.runtimes.http.duration`, each retry in
	 * `effected.runtimes.http.retries`, and no trace context is sent.
	 *
	 * @param distribution - the distribution whose archive's digest to fetch: a
	 *   `RuntimeDistribution`, or anything with its optional `checksum`
	 * @param options - per-call bounds, each defaulting to its static
	 * @returns the digest, or `None` when the publisher ships no checksum
	 */
	static readonly sha256: (
		distribution: ChecksumSubject,
		options?: RuntimeChecksumOptions,
	) => Effect.Effect<Option.Option<Sha256Hex.Sha256Hex>, RuntimeChecksumError, HttpClient.HttpClient> = Effect.fn(
		"effected.runtimes.RuntimeChecksum.sha256",
	)(function* (distribution: ChecksumSubject, options?: RuntimeChecksumOptions) {
		const bounds = yield* boundsOf(options);
		const source = distribution.checksum;
		if (source === undefined) return Option.none<Sha256Hex.Sha256Hex>();
		const text = yield* fetchText(source, bounds);
		return Option.some(yield* digestFor(text, source));
	}, SpanSeal.seal);
}
