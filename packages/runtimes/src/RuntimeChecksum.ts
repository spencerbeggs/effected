// Fetching and reading a publisher's checksum file: the effectful half of a runtime digest, behind
// `@effected/runtimes/checksum`. The pure descriptor says where the file is; this module reads it.

import { HttpRedaction } from "@effected/crypto";
import { Duration, Effect, Option, Schedule, Schema, Stream } from "effect";
import { HttpClient } from "effect/http";
import { outboundClient, recordRetry } from "./internal/metrics.js";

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
 * - `timeout` — an attempt outlived {@link RuntimeChecksum.timeout}.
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
			timeout: `did not arrive within ${Duration.format(TIMEOUT)}`,
			status: `answered HTTP ${this.status ?? "status outside 2xx"}`,
			"too-large": `is larger than ${MAX_BYTES} bytes`,
		}[this.reason];
		return `the checksum file ${this.url} ${what}`;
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
 * - `malformed` — a line is neither `<sha256>  <name>` (64 lowercase hex
 *   digits) nor part of a PowerShell `Get-FileHash` block for SHA-256;
 *   `line` is its 1-based number.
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
		return `the checksum file ${this.url} ${what}`;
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
	readonly digest: string;
	readonly name?: string;
}

const SHA256SUM_LINE = /^([0-9a-f]{64})(?:[ \t][ *](.+))?$/;
const POWERSHELL_LINE = /^(Algorithm|Hash|Path)[ \t]*:[ \t]*(.*)$/;
const HEX64 = /^[0-9A-Fa-f]{64}$/;

type Parsed = { readonly entries: ReadonlyArray<Entry> } | { readonly malformed: number };

/** `sha256sum` output: `<hex>  <name>` or `<hex> *<name>` per line, or one bare `<hex>`. */
const parseSha256sum = (lines: ReadonlyArray<string>): Parsed => {
	const entries: Array<Entry> = [];
	for (const [index, raw] of lines.entries()) {
		const line = raw.trimEnd();
		if (line === "") continue;
		const match = SHA256SUM_LINE.exec(line);
		if (match === null) return { malformed: index + 1 };
		entries.push(match[2] === undefined ? { digest: match[1] } : { digest: match[1], name: match[2] });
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
		if (algorithm !== "SHA256" || hash === undefined || !HEX64.test(hash) || path === undefined) return start;
		const name = path.split(/[\\/]/).at(-1) ?? "";
		entries.push({ digest: hash.toLowerCase(), name });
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

/** Read the one digest a checksum file holds for `name`. */
const digestFor = (text: string, source: ChecksumLocation): Effect.Effect<string, ChecksumFileError> => {
	const lines = text.split(/\r?\n/);
	const powerShell = lines.some((line) => line.trimStart().startsWith("Algorithm"));
	const parsed = powerShell ? parsePowerShell(lines) : parseSha256sum(lines);
	const fail = (reason: "malformed" | "missing" | "ambiguous", line?: number) =>
		Effect.fail(
			ChecksumFileError.make({
				url: source.url,
				name: source.name,
				reason,
				...(line !== undefined ? { line } : {}),
			}),
		);
	if ("malformed" in parsed) return fail("malformed", parsed.malformed);
	const matches = parsed.entries.filter((entry) => entry.name === undefined || entry.name === source.name);
	if (matches.length === 0) return fail("missing");
	if (matches.length > 1) return fail("ambiguous");
	return Effect.succeed(matches[0].digest);
};

/** A failure worth another attempt: the network, a timeout, a 5xx or a 429. A 4xx or an oversized body is final. */
const transient = (error: ChecksumFetchError): boolean =>
	error.reason === "network" ||
	error.reason === "timeout" ||
	(error.reason === "status" && error.status !== undefined && (error.status >= 500 || error.status === 429));

/** One attempt: GET the file and read at most `MAX_BYTES` of it, all within `TIMEOUT`. */
const fetchOnce = (url: string): Effect.Effect<string, ChecksumFetchError, HttpClient.HttpClient> =>
	Effect.gen(function* () {
		const client = outboundClient(yield* HttpClient.HttpClient);
		const network = (cause: unknown) =>
			ChecksumFetchError.make({ url, reason: "network", cause: HttpRedaction.cause(cause) });
		const tooLarge = ChecksumFetchError.make({ url, reason: "too-large" });

		const response = yield* client.get(url).pipe(Effect.mapError(network));
		if (response.status < 200 || response.status >= 300) {
			return yield* ChecksumFetchError.make({ url, reason: "status", status: response.status });
		}
		const declared = Number(response.headers["content-length"]);
		if (Number.isFinite(declared) && declared > MAX_BYTES) return yield* tooLarge;

		// Counted as it arrives: a missing or false `content-length` must not let the body grow past the cap.
		const chunks = yield* response.stream.pipe(
			Stream.mapError(network),
			Stream.runFoldEffect(
				() => ({ size: 0, chunks: [] as Array<Uint8Array> }),
				(acc, chunk) => {
					acc.size += chunk.length;
					if (acc.size > MAX_BYTES) return Effect.fail(tooLarge);
					acc.chunks.push(chunk);
					return Effect.succeed(acc);
				},
			),
		);
		const bytes = new Uint8Array(chunks.size);
		let offset = 0;
		for (const chunk of chunks.chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		return new TextDecoder().decode(bytes);
	}).pipe(
		Effect.timeoutOrElse({
			duration: TIMEOUT,
			orElse: () => Effect.fail(ChecksumFetchError.make({ url, reason: "timeout" })),
		}),
	);

/** {@link fetchOnce}, retried on a transient failure with exponential backoff, each retry counted. */
const fetchText = (url: string): Effect.Effect<string, ChecksumFetchError, HttpClient.HttpClient> =>
	Effect.suspend(() => {
		let runs = 0;
		return Effect.suspend(() =>
			runs++ === 0 ? fetchOnce(url) : Effect.andThen(recordRetry("GET"), fetchOnce(url)),
		).pipe(Effect.retry({ schedule: Schedule.exponential("500 millis"), times: RETRIES, while: transient }));
	});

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
	 * The archive's SHA-256 digest as 64 lowercase hex digits, from the
	 * publisher's checksum file.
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
	 * Bounds: each attempt has {@link RuntimeChecksum.timeout} (10 s) for the
	 * response and its body, and the body is cut off past
	 * {@link RuntimeChecksum.maxBytes} (64 KiB). A network failure, a timeout,
	 * a `5xx` or a `429` is retried {@link RuntimeChecksum.retries} times (2)
	 * with exponential backoff from 500 ms; any other status and an oversized
	 * body fail at once. The worst case is three timed-out attempts, about 32
	 * seconds. Each attempt counts in `effected.runtimes.http.requests` and
	 * `effected.runtimes.http.duration`, each retry in
	 * `effected.runtimes.http.retries`, and no trace context is sent.
	 *
	 * @param distribution - the distribution whose archive's digest to fetch: a
	 *   `RuntimeDistribution`, or anything with its optional `checksum`
	 * @returns the digest, or `None` when the publisher ships no checksum
	 */
	static readonly sha256: (
		distribution: ChecksumSubject,
	) => Effect.Effect<Option.Option<string>, RuntimeChecksumError, HttpClient.HttpClient> = Effect.fn(
		"effected.runtimes.RuntimeChecksum.sha256",
	)(function* (distribution: ChecksumSubject) {
		const source = distribution.checksum;
		if (source === undefined) return Option.none<string>();
		const text = yield* fetchText(source.url);
		return Option.some(yield* digestFor(text, source));
	});
}
