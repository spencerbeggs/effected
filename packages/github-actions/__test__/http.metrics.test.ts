import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { MetricSnapshot } from "@effected/testing";
import { Duration, Effect, Exit, Layer, Redacted, Schedule } from "effect";
import { FetchHttpClient, HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import type { DataBlobTransfer, FileBlobTransfer } from "../src/index.js";
import {
	ActionCache,
	ActionEnvironment,
	ActionOutputs,
	Artifact,
	BlobStore,
	BlobTransferError,
	GitHubCacheBlobStore,
	OidcTokenIssuer,
	S3BlobStore,
	ToolInstaller,
} from "../src/index.js";
import { httpDataTransfer } from "../src/internal/blobTransport.js";
import { outboundClient } from "../src/internal/outbound.js";
import { withoutZstd } from "./helpers/zstdProbe.js";
import { RESULTS_ENV, json, resultsEnv, settle, twirpFetch } from "./results.js";

/**
 * The outbound HTTP family on the package's own clients: the cache and artifact backends, both blob stores, tool
 * downloads and the OIDC token request.
 *
 * @remarks
 * Every test runs in `MetricSnapshot.isolated`, a fresh metric registry, so no count carries over. Retry sleeps are
 * driven by `TestClock` through `settle`; no test reads the real clock.
 */
const { isolated, series } = MetricSnapshot;

const REQUESTS = "effected.github_actions.http.requests";
const DURATION = "effected.github_actions.http.duration";
const RETRIES = "effected.github_actions.http.retries";

const requests = (method: string, statusClass: string, count: number) => ({
	attributes: { unit: "{request}", "http.request.method": method, status_class: statusClass },
	state: { count, incremental: true },
});

const retries = (method: string, count: number) => ({
	attributes: { unit: "{retry}", "http.request.method": method },
	state: { count, incremental: true },
});

/** A transport answering each request from `answer` by url, through core's fetch client. */
const fetching = (answer: (url: string) => Response) => {
	const fetch: typeof globalThis.fetch = async (input) => answer(String(input));
	return FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch)));
};

const unusedFile: FileBlobTransfer = {
	uploadFile: () => Effect.fail(new BlobTransferError({ reason: "uploadFailed" })),
	downloadToFile: () => Effect.fail(new BlobTransferError({ reason: "downloadFailed" })),
};

const unusedData: DataBlobTransfer = {
	uploadData: () => Effect.fail(new BlobTransferError({ reason: "uploadFailed" })),
	downloadToBuffer: () => Effect.fail(new BlobTransferError({ reason: "downloadFailed" })),
};

/** The results backend's answer to a read: nothing there. */
const twirpMiss = (url: string): Response =>
	url.endsWith("/ListArtifacts") ? json({ artifacts: [] }) : json({ ok: false });

const results = () =>
	Layer.mergeAll(resultsEnv(), NodeServices.layer, withoutZstd(NodeServices.layer), fetching(twirpMiss));

/** Asserts every duration series is per method, in seconds, and that the attempts were timed. */
const assertTimed = (method: string, attempts: number) =>
	Effect.gen(function* () {
		const durations = yield* series(DURATION);
		assert.deepStrictEqual(
			durations.map((entry) => entry.attributes),
			[{ unit: "s", "http.request.method": method }],
		);
		const state = durations[0]?.state;
		assert.strictEqual(state !== undefined && "count" in state ? state.count : undefined, attempts);
	});

describe("github-actions outbound HTTP metrics", () => {
	it.effect("ActionCache counts and times its Twirp RPC", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["a"], "k")).pipe(
					Effect.provide(ActionCache.layerWith(unusedFile).pipe(Layer.provide(results()))),
				);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("POST", "2xx", 1)]);
				yield* assertTimed("POST", 1);
				assert.deepStrictEqual(yield* series(RETRIES), []);
			}),
		),
	);

	it.effect("Artifact counts and times its Twirp RPC", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flatMap(Artifact, (artifacts) => artifacts.list()).pipe(
					Effect.provide(Artifact.layerWith(unusedFile).pipe(Layer.provide(results()))),
				);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("POST", "2xx", 1)]);
				yield* assertTimed("POST", 1);
			}),
		),
	);

	it.effect("the GitHub-cache blob store counts and times its Twirp RPC", () =>
		isolated(
			Effect.gen(function* () {
				yield* Effect.flatMap(BlobStore, (blobs) => blobs.has("k")).pipe(
					Effect.provide(GitHubCacheBlobStore.layerWith(unusedData).pipe(Layer.provide(results()))),
				);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("POST", "2xx", 1)]);
				yield* assertTimed("POST", 1);
			}),
		),
	);

	it.effect("the S3 blob store counts and times each request by its status", () =>
		isolated(
			Effect.gen(function* () {
				yield* TestClock.setTime(Date.UTC(2024, 0, 2));
				const layer = S3BlobStore.layer({
					bucket: "cache",
					region: "auto",
					endpoint: "https://account.r2.cloudflarestorage.com",
					accessKeyId: "AKIAEXAMPLE",
					secretAccessKey: Redacted.make("secret-key"),
				}).pipe(
					Layer.provide(
						Layer.mergeAll(
							ActionOutputs.recording().layer,
							NodeCrypto.layerDigest,
							NodeCrypto.layerMac,
							fetching(() => new Response(null, { status: 404 })),
						),
					),
				);
				const present = yield* Effect.flatMap(BlobStore, (blobs) => blobs.has("k")).pipe(Effect.provide(layer));
				assert.isFalse(present);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("HEAD", "4xx", 1)]);
				yield* assertTimed("HEAD", 1);
			}),
		),
	);

	it.effect("OidcTokenIssuer counts and times the token request, a refusal by its status class", () =>
		isolated(
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					Effect.flatMap(OidcTokenIssuer, (issuer) => issuer.token()).pipe(
						Effect.provide(
							OidcTokenIssuer.layer.pipe(
								Layer.provide(
									Layer.mergeAll(
										ActionEnvironment.layerTest({
											ACTIONS_ID_TOKEN_REQUEST_TOKEN: "runner-bearer",
											ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.actions.example/?api-version=2.0",
										}),
										ActionOutputs.recording().layer,
										fetching(() => new Response(null, { status: 403 })),
									),
								),
							),
						),
					),
				);
				assert.strictEqual(error.reason, "refused");
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("GET", "4xx", 1)]);
				yield* assertTimed("GET", 1);
			}),
		),
	);

	it.effect("ToolInstaller counts each download attempt and each retry", () =>
		isolated(
			Effect.gen(function* () {
				const root = mkdtempSync(join(tmpdir(), "effected-http-metrics-test-"));
				let calls = 0;
				// Two 503s the download retries, then a 404 it does not: nothing reaches the disk.
				const layer = ToolInstaller.layer.pipe(
					Layer.provide(
						Layer.mergeAll(
							ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root }),
							NodeServices.layer,
							fetching(() => new Response(null, { status: calls++ < 2 ? 503 : 404 })),
						),
					),
				);
				const exit = yield* settle(
					Effect.flatMap(ToolInstaller, (installer) => installer.download("https://tools.example/tool.tgz")).pipe(
						Effect.provide(layer),
					),
					TestClock.adjust("10 seconds"),
				).pipe(Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))));
				assert.isTrue(Exit.isFailure(exit));
				assert.strictEqual(calls, 3);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("GET", "5xx", 2), requests("GET", "4xx", 1)]);
				assert.deepStrictEqual(yield* series(RETRIES), [retries("GET", 2)]);
				yield* assertTimed("GET", 3);
			}),
		),
	);

	it.effect("a retried Twirp RPC counts both attempts and one retry", () =>
		isolated(
			Effect.gen(function* () {
				const { calls, fetch } = twirpFetch({
					GetCacheEntryDownloadURL: (_body, index) =>
						index === 0 ? new Response(null, { status: 503 }) : json({ ok: false }),
				});
				const layer = GitHubCacheBlobStore.layerWith(unusedData).pipe(
					Layer.provide(
						Layer.mergeAll(
							resultsEnv(),
							FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch))),
						),
					),
				);
				const exit = yield* settle(
					Effect.flatMap(BlobStore, (blobs) => blobs.has("k")).pipe(Effect.provide(layer)),
					TestClock.adjust("10 seconds"),
				);
				assert.isTrue(Exit.isSuccess(exit));
				assert.lengthOf(calls, 2);
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("POST", "5xx", 1), requests("POST", "2xx", 1)]);
				assert.deepStrictEqual(yield* series(RETRIES), [retries("POST", 1)]);
			}),
		),
	);

	it.effect("a retried blob transfer counts both attempts and one retry", () =>
		isolated(
			Effect.gen(function* () {
				let calls = 0;
				const client = HttpClient.make((request) =>
					Effect.sync(() =>
						HttpClientResponse.fromWeb(request, new Response(null, { status: calls++ === 0 ? 503 : 201 })),
					),
				);
				const transfer = httpDataTransfer(outboundClient(client), {
					maxSingleShotSize: 1024,
					blockSize: 1024,
					concurrency: 1,
					retrySchedule: Schedule.spaced("1 second"),
					retries: 3,
					stallTimeout: Duration.seconds(10),
					uploadFloor: 1,
				});
				const exit = yield* settle(
					transfer.uploadData(`${RESULTS_ENV.ACTIONS_RESULTS_URL}/blob?sig=x`, new TextEncoder().encode("payload")),
					TestClock.adjust("2 seconds"),
				);
				assert.isTrue(Exit.isSuccess(exit));
				assert.deepStrictEqual(yield* series(REQUESTS), [requests("PUT", "5xx", 1), requests("PUT", "2xx", 1)]);
				assert.deepStrictEqual(yield* series(RETRIES), [retries("PUT", 1)]);
			}),
		),
	);
});
