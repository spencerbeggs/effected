import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import type { DataBlobTransfer, FileBlobTransfer } from "../src/index.js";
import {
	ActionCache,
	ActionEnvironment,
	ActionOutputs,
	Artifact,
	BlobStore,
	BlobTransferError,
	DetachedProcess,
	GitHubCacheBlobStore,
	OidcTokenIssuer,
	ToolInstaller,
} from "../src/index.js";
import { RESULTS_ENV, json, resultsEnv } from "./results.js";

/**
 * Every request the package's own clients send, checked for trace context.
 *
 * @remarks
 * `it.effect` runs under core's native tracer, so the client span exists and a client that propagates writes `b3` and
 * `traceparent`. The control sends through the same transport directly and must see both headers.
 */

/** Records every request's headers and answers each from `answer` by url. */
const recording = (answer: (url: string) => Response) => {
	const seen: Array<{ readonly url: string; readonly headers: Headers }> = [];
	const fetch: typeof globalThis.fetch = async (input, init) => {
		seen.push({ url: String(input), headers: new Headers(init?.headers) });
		return answer(String(input));
	};
	const http = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fetch)));
	return { seen, http };
};

const unusedFile: FileBlobTransfer = {
	uploadFile: () => Effect.fail(new BlobTransferError({ reason: "uploadFailed" })),
	downloadToFile: () => Effect.fail(new BlobTransferError({ reason: "downloadFailed" })),
};

const unusedData: DataBlobTransfer = {
	uploadData: () => Effect.fail(new BlobTransferError({ reason: "uploadFailed" })),
	downloadToBuffer: () => Effect.fail(new BlobTransferError({ reason: "downloadFailed" })),
};

/** The results backend's answer to the read each test sends: nothing there. */
const twirpMiss = (url: string): Response =>
	url.endsWith("/ListArtifacts") ? json({ artifacts: [] }) : json({ ok: false });

describe("github-actions trace context", () => {
	it.effect("the control: the transport propagates when used directly", () =>
		Effect.gen(function* () {
			const { seen, http } = recording(() => new Response(null, { status: 204 }));
			yield* HttpClient.get("https://elsewhere.example/").pipe(Effect.provide(http));
			assert.isTrue(seen[0]?.headers.has("traceparent"));
			assert.isTrue(seen[0]?.headers.has("b3"));
		}),
	);

	it.effect("sends no trace context from the cache, artifact, blob store, OIDC, tool and probe clients", () =>
		Effect.gen(function* () {
			const { seen, http } = recording((url) =>
				url.startsWith(RESULTS_ENV.ACTIONS_RESULTS_URL ?? "") ? twirpMiss(url) : new Response(null, { status: 404 }),
			);
			const services = Layer.mergeAll(resultsEnv(), NodeServices.layer, http);

			yield* Effect.flatMap(ActionCache, (cache) => cache.restore(["a"], "k")).pipe(
				Effect.provide(ActionCache.layerWith(unusedFile).pipe(Layer.provide(services))),
			);
			yield* Effect.flatMap(Artifact, (artifacts) => artifacts.list()).pipe(
				Effect.provide(Artifact.layerWith(unusedFile).pipe(Layer.provide(services))),
			);
			yield* Effect.flatMap(BlobStore, (blobs) => blobs.has("k")).pipe(
				Effect.provide(GitHubCacheBlobStore.layerWith(unusedData).pipe(Layer.provide(services))),
			);
			yield* Effect.exit(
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
									http,
								),
							),
						),
					),
				),
			);
			const root = mkdtempSync(join(tmpdir(), "effected-propagation-test-"));
			yield* Effect.exit(
				Effect.flatMap(ToolInstaller, (installer) => installer.download("https://tools.example/tool.tgz")).pipe(
					Effect.provide(
						ToolInstaller.layer.pipe(
							Layer.provide(
								Layer.mergeAll(ActionEnvironment.layerTest({ RUNNER_TOOL_CACHE: root }), NodeServices.layer, http),
							),
						),
					),
					Effect.ensuring(Effect.sync(() => rmSync(root, { recursive: true, force: true }))),
				),
			);
			yield* DetachedProcess.httpProbe("https://service.example/status").pipe(Effect.provide(http));

			const hosts = seen.map((request) => new URL(request.url).host);
			for (const host of ["results.example", "token.actions.example", "tools.example", "service.example"]) {
				assert.include(hosts, host);
			}
			assert.include(
				seen.map((request) => request.url),
				`${RESULTS_ENV.ACTIONS_RESULTS_URL}/twirp/github.actions.results.api.v1.ArtifactService/ListArtifacts`,
			);
			for (const request of seen) {
				assert.isFalse(request.headers.has("traceparent"), request.url);
				assert.isFalse(request.headers.has("b3"), request.url);
			}
		}),
	);
});
