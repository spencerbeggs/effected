import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Fiber, Layer, Metric, Option, Result } from "effect";
import { FetchHttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import * as RuntimeChecksum from "../src/RuntimeChecksum.js";
import * as RuntimeDistribution from "../src/RuntimeDistribution.js";

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);

/** A descriptor from the real tables, so the checksum URL and entry name are the ones the publishers use. */
const distribution = (
	result: Result.Result<RuntimeDistribution.RuntimeDistribution, unknown>,
): RuntimeDistribution.RuntimeDistribution => {
	if (Result.isFailure(result)) assert.fail("expected a distribution");
	return result.success;
};
const NODE = distribution(RuntimeDistribution.nodeResult({ version: "24.11.0", os: "linux", arch: "x64" }));
const BUN = distribution(RuntimeDistribution.bunResult({ version: "1.4.5", os: "darwin", arch: "arm64" }));
const DENO = distribution(RuntimeDistribution.denoResult({ version: "2.6.8", os: "linux", arch: "x64" }));
const DENO_WIN = distribution(RuntimeDistribution.denoResult({ version: "2.6.8", os: "win32", arch: "x64" }));
const DENO_OLD = distribution(RuntimeDistribution.denoResult({ version: "1.46.3", os: "linux", arch: "x64" }));

type Reply = Response | "throw" | "hang";

/** A fake `fetch` that answers each request in turn with the next reply, the last one repeating, and records URLs. */
const fakeFetch = (...replies: ReadonlyArray<() => Reply>) => {
	const urls: Array<string> = [];
	const layer = Layer.provide(
		FetchHttpClient.layer,
		Layer.succeed(FetchHttpClient.Fetch)(async (input, init) => {
			urls.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
			const reply = (replies[urls.length - 1] ?? replies[replies.length - 1])();
			if (reply === "throw") throw new Error("network is down");
			if (reply === "hang") {
				return new Promise<Response>((_, reject) =>
					init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
				);
			}
			return reply;
		}),
	);
	return { urls, layer };
};

const text =
	(body: string, status = 200) =>
	() =>
		new Response(body, { status });

const sha256 = (
	d: RuntimeDistribution.RuntimeDistribution,
	fetch: ReturnType<typeof fakeFetch>,
	options?: RuntimeChecksum.Options,
) => RuntimeChecksum.sha256(d, options).pipe(Effect.provide(fetch.layer));

const fileError = (error: RuntimeChecksum.RuntimeChecksumError): RuntimeChecksum.ChecksumFileError => {
	if (!(error instanceof RuntimeChecksum.ChecksumFileError))
		return assert.fail(`expected a ChecksumFileError, got ${error._tag}`);
	return error;
};

const fetchError = (error: RuntimeChecksum.RuntimeChecksumError): RuntimeChecksum.ChecksumFetchError => {
	if (!(error instanceof RuntimeChecksum.ChecksumFetchError))
		return assert.fail(`expected a ChecksumFetchError, got ${error._tag}`);
	return error;
};

describe("RuntimeChecksum.sha256", () => {
	it.effect("sends no request when the publisher ships no checksum", () =>
		Effect.gen(function* () {
			assert.isUndefined(DENO_OLD.checksum);
			const fetch = fakeFetch(text(`${HEX_A}  deno-x86_64-unknown-linux-gnu.zip`));
			assert.isTrue(Option.isNone(yield* sha256(DENO_OLD, fetch)));
			assert.deepStrictEqual(fetch.urls, []);
		}),
	);

	it.effect("reads the archive's line from Node's multi-line SHASUMS256.txt", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(
				text(
					[
						`${HEX_B}  node-v24.11.0-darwin-arm64.tar.gz`,
						`${HEX_A}  node-v24.11.0-linux-x64.tar.gz`,
						`${HEX_B}  node-v24.11.0-linux-x64.tar.xz`,
						"",
					].join("\n"),
				),
			);
			assert.deepStrictEqual(yield* sha256(NODE, fetch), Option.some(HEX_A));
			assert.deepStrictEqual(fetch.urls, ["https://nodejs.org/dist/v24.11.0/SHASUMS256.txt"]);
		}),
	);

	it.effect("reads Bun's SHASUMS256.txt, which ends without a newline", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(text(`${HEX_B}  bun-darwin-aarch64-profile.zip\n${HEX_A}  bun-darwin-aarch64.zip`));
			assert.deepStrictEqual(yield* sha256(BUN, fetch), Option.some(HEX_A));
			assert.deepStrictEqual(fetch.urls, [
				"https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/SHASUMS256.txt",
			]);
		}),
	);

	it.effect("reads Deno's per-archive file with the file name after the hash", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(text(`${HEX_A}  deno-x86_64-unknown-linux-gnu.zip\n`));
			assert.deepStrictEqual(yield* sha256(DENO, fetch), Option.some(HEX_A));
			assert.deepStrictEqual(fetch.urls, [
				"https://github.com/denoland/deno/releases/download/v2.6.8/deno-x86_64-unknown-linux-gnu.zip.sha256sum",
			]);
		}),
	);

	it.effect("reads a per-archive file holding the hash alone", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* sha256(DENO, fakeFetch(text(`${HEX_A}\n`))), Option.some(HEX_A));
		}),
	);

	it.effect("reads Deno's Windows file, PowerShell's Get-FileHash block, as lowercase", () =>
		Effect.gen(function* () {
			const body = [
				"",
				"Algorithm : SHA256",
				`Hash      : ${HEX_A.toUpperCase()}`,
				"Path      : C:\\a\\deno\\deno\\target\\release\\deno-x86_64-pc-windows-msvc.zip",
				"",
				"",
			].join("\r\n");
			assert.deepStrictEqual(yield* sha256(DENO_WIN, fakeFetch(text(body))), Option.some(HEX_A));
		}),
	);

	it.effect("refuses a PowerShell block for another archive or another algorithm", () =>
		Effect.gen(function* () {
			const other = `Algorithm : SHA256\nHash : ${HEX_A}\nPath : C:\\release\\deno.exe\n`;
			assert.strictEqual(fileError(yield* Effect.flip(sha256(DENO_WIN, fakeFetch(text(other))))).reason, "missing");
			const sha1 = `Algorithm : SHA1\nHash : ${HEX_A}\nPath : C:\\release\\deno-x86_64-pc-windows-msvc.zip\n`;
			assert.strictEqual(fileError(yield* Effect.flip(sha256(DENO_WIN, fakeFetch(text(sha1))))).reason, "malformed");
		}),
	);

	it.effect("a file with no entry for the archive is missing, not absent", () =>
		Effect.gen(function* () {
			const error = fileError(
				yield* Effect.flip(sha256(NODE, fakeFetch(text(`${HEX_A}  node-v24.11.0-linux-arm64.tar.gz\n`)))),
			);
			assert.strictEqual(error.reason, "missing");
			assert.strictEqual(error.name, "node-v24.11.0-linux-x64.tar.gz");
		}),
	);

	it.effect("two entries for the archive are ambiguous, even when they agree", () =>
		Effect.gen(function* () {
			const line = `${HEX_A}  node-v24.11.0-linux-x64.tar.gz`;
			const error = fileError(yield* Effect.flip(sha256(NODE, fakeFetch(text(`${line}\n${line}\n`)))));
			assert.strictEqual(error.reason, "ambiguous");
		}),
	);

	it.effect("a malformed hash fails with its line, whichever line it is on", () =>
		Effect.gen(function* () {
			for (const [bad, line] of [
				[`${"a".repeat(63)}  node-v24.11.0-linux-x64.tar.gz`, 2],
				[`${"A".repeat(65)}  node-v24.11.0-linux-x64.tar.gz`, 2],
				[`${"g".repeat(64)}  node-v24.11.0-darwin-x64.tar.gz`, 2],
				[HEX_B, 2],
			] as const) {
				const body = `${HEX_B}  node-v24.11.0-darwin-arm64.tar.gz\n${bad}\n`;
				const error = fileError(yield* Effect.flip(sha256(NODE, fakeFetch(text(body)))));
				assert.strictEqual(error.reason, "malformed", bad);
				assert.strictEqual(error.line, line, bad);
			}
		}),
	);

	it.effect("reads an upper- or mixed-case sha256sum digest, answered in lower case", () =>
		Effect.gen(function* () {
			for (const digest of [HEX_A.toUpperCase(), `${"A".repeat(32)}${"a".repeat(32)}`]) {
				const body = `${HEX_B}  node-v24.11.0-darwin-arm64.tar.gz\n${digest}  node-v24.11.0-linux-x64.tar.gz\n`;
				assert.deepStrictEqual(yield* sha256(NODE, fakeFetch(text(body))), Option.some(HEX_A), digest);
			}
		}),
	);

	it.effect("a file that is not UTF-8 is malformed, with no line, and is not retried", () =>
		Effect.gen(function* () {
			const bytes = new Uint8Array([...new TextEncoder().encode(`${HEX_A}  `), 0xff, 0xfe]);
			const fetch = fakeFetch(() => new Response(bytes, { status: 200 }));
			const error = fileError(yield* Effect.flip(sha256(DENO, fetch)));
			assert.strictEqual(error.reason, "malformed");
			assert.isFalse(Object.hasOwn(error, "line"));
			assert.strictEqual(fetch.urls.length, 1);
		}),
	);

	it.effect("a 404 is a fetch failure with its status, and is not retried", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(text("Not Found", 404));
			const error = fetchError(yield* Effect.flip(sha256(NODE, fetch)));
			assert.strictEqual(error.reason, "status");
			assert.strictEqual(error.status, 404);
			assert.strictEqual(fetch.urls.length, 1);
		}),
	);

	it.effect("a body declared larger than the cap fails before it is read", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(
				() => new Response("x", { status: 200, headers: { "content-length": String(RuntimeChecksum.MAX_BYTES + 1) } }),
			);
			assert.strictEqual(fetchError(yield* Effect.flip(sha256(NODE, fetch))).reason, "too-large");
			assert.strictEqual(fetch.urls.length, 1, "an oversized body is not retried");
		}),
	);

	it.effect("a body that grows past the cap without declaring its length fails as it arrives", () =>
		Effect.gen(function* () {
			const line = `${HEX_A}  node-v24.11.0-linux-x64.tar.gz\n`;
			// Two chunks, each under the cap and together over it, with no content-length.
			const chunk = new TextEncoder().encode(line.repeat(400));
			const fetch = fakeFetch(() => {
				const stream = new ReadableStream<Uint8Array>({
					start(controller) {
						controller.enqueue(chunk);
						controller.enqueue(chunk);
						controller.close();
					},
				});
				return new Response(stream, { status: 200 });
			});
			assert.isBelow(chunk.length, RuntimeChecksum.MAX_BYTES);
			assert.isAbove(chunk.length * 2, RuntimeChecksum.MAX_BYTES);
			assert.strictEqual(fetchError(yield* Effect.flip(sha256(NODE, fetch))).reason, "too-large");
		}),
	);

	it.effect("a body at the cap is read", () =>
		Effect.gen(function* () {
			const line = `${HEX_A}  node-v24.11.0-linux-x64.tar.gz\n`;
			const body = line + " ".repeat(RuntimeChecksum.MAX_BYTES - line.length);
			assert.strictEqual(body.length, RuntimeChecksum.MAX_BYTES);
			assert.deepStrictEqual(yield* sha256(NODE, fakeFetch(text(body))), Option.some(HEX_A));
		}),
	);

	it.effect("a network failure is retried twice, then fails as network, each retry counted", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(() => "throw");
			const fiber = yield* Effect.forkChild(Effect.flip(sha256(NODE, fetch)));
			// Backoff before the second attempt is 500 ms: just short of it, the retry has not fired.
			yield* TestClock.adjust("499 millis");
			assert.strictEqual(fetch.urls.length, 1);
			yield* TestClock.adjust("1 millis");
			yield* TestClock.adjust("1 second");
			const error = fetchError(yield* Fiber.join(fiber));
			assert.strictEqual(error.reason, "network");
			assert.strictEqual(fetch.urls.length, 1 + RuntimeChecksum.RETRIES);
			const retries = (yield* Metric.snapshot).filter((m) => m.id === "effected.runtimes.http.retries");
			assert.deepStrictEqual(
				retries.map((m) => ({ attributes: m.attributes, state: m.state })),
				[{ attributes: { unit: "{retry}", "http.request.method": "GET" }, state: { count: 2, incremental: true } }],
			);
		}).pipe(Effect.provideService(Metric.MetricRegistry, new Map())),
	);

	it.effect("a 503 is retried, and a later success answers", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(text("busy", 503), text(`${HEX_A}  node-v24.11.0-linux-x64.tar.gz\n`));
			const fiber = yield* Effect.forkChild(sha256(NODE, fetch));
			yield* TestClock.adjust("500 millis");
			assert.deepStrictEqual(yield* Fiber.join(fiber), Option.some(HEX_A));
			assert.strictEqual(fetch.urls.length, 2);
		}),
	);

	it.effect("an attempt that outlives the timeout fails as timeout, after its retries", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(() => "hang");
			const fiber = yield* Effect.forkChild(Effect.flip(sha256(NODE, fetch)));
			yield* TestClock.adjust("9999 millis");
			assert.isUndefined(fiber.pollUnsafe(), "no attempt times out before 10 seconds");
			for (const step of ["1 millis", "500 millis", "10 seconds", "1 second", "10 seconds"] as const) {
				yield* TestClock.adjust(step);
			}
			const error = fetchError(yield* Fiber.join(fiber));
			assert.strictEqual(error.reason, "timeout");
			assert.strictEqual(fetch.urls.length, 3);
		}),
	);
});

describe("RuntimeChecksum.sha256 options", () => {
	it.effect("a timeout option bounds each attempt, and still fails as timeout", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(() => "hang");
			const fiber = yield* Effect.forkChild(Effect.flip(sha256(NODE, fetch, { timeout: "1 second", retries: 0 })));
			yield* TestClock.adjust("999 millis");
			assert.isUndefined(fiber.pollUnsafe(), "the attempt has not timed out before its 1 second");
			yield* TestClock.adjust("1 millis");
			const error = fetchError(yield* Fiber.join(fiber));
			assert.strictEqual(error.reason, "timeout");
			assert.strictEqual(fetch.urls.length, 1);
		}),
	);

	it.effect("retries: 0 makes one attempt", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(text("busy", 503), text(`${HEX_A}  node-v24.11.0-linux-x64.tar.gz\n`));
			const error = fetchError(yield* Effect.flip(sha256(NODE, fetch, { retries: 0 })));
			assert.strictEqual(error.reason, "status");
			assert.strictEqual(error.status, 503);
			assert.strictEqual(fetch.urls.length, 1);
		}),
	);

	it.effect("a retries option sets how many retries follow the first attempt", () =>
		Effect.gen(function* () {
			const fetch = fakeFetch(() => "throw");
			const fiber = yield* Effect.forkChild(Effect.flip(sha256(NODE, fetch, { retries: 3 })));
			for (const step of ["500 millis", "1 second", "2 seconds"] as const) yield* TestClock.adjust(step);
			assert.strictEqual(fetchError(yield* Fiber.join(fiber)).reason, "network");
			assert.strictEqual(fetch.urls.length, 4);
		}),
	);

	it.effect("an invalid bound is a defect naming the option, before any request", () =>
		Effect.gen(function* () {
			const cases: ReadonlyArray<readonly [RuntimeChecksum.Options, string]> = [
				[{ retries: -1 }, "retries"],
				[{ retries: Number.NaN }, "retries"],
				[{ retries: 1.5 }, "retries"],
				[{ retries: Number.POSITIVE_INFINITY }, "retries"],
				[{ timeout: Number.NaN }, "timeout"],
				[{ timeout: 0 }, "timeout"],
				[{ timeout: -5 }, "timeout"],
				[{ timeout: "Infinity" }, "timeout"],
			];
			for (const [options, name] of cases) {
				const fetch = fakeFetch(text(`${HEX_A}  node-v24.11.0-linux-x64.tar.gz\n`));
				const exit = yield* Effect.exit(sha256(NODE, fetch, options));
				if (!Exit.isFailure(exit)) return assert.fail(`expected a defect for ${JSON.stringify(options)}`);
				const defect = Cause.findDefect(exit.cause);
				if (Result.isFailure(defect)) return assert.fail(`expected a defect, got ${Cause.pretty(exit.cause)}`);
				assert.include(String(defect.success), name, JSON.stringify(options));
				assert.deepStrictEqual(fetch.urls, [], "no request is sent");
			}
		}),
	);
});
