import { generateKeyPairSync } from "node:crypto";
import { inspect } from "node:util";
import { assert, describe, it, layer } from "@effect/vitest";
import * as ResponseBody from "@effected/http/ResponseBody";
import type { ByteSize } from "effect";
import { Deferred, Effect, Exit, Fiber, Layer, Logger, Metric, Redacted, References, Tracer } from "effect";
import { FetchHttpClient, HttpClient } from "effect/http";
import { GitHubApp } from "../src/GitHubApp.js";
import type { GitHubClientOptions } from "../src/GitHubClient.js";
import { GitHubClient } from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as Repo from "../src/Repo.js";
import { RetryPolicy } from "../src/RetryPolicy.js";
import * as WorkflowArtifact from "../src/WorkflowArtifact.js";
import { CryptoLive } from "./crypto.js";
import { fetchClient } from "./fixtures.js";
import { REPO, defectMessage } from "./harness.js";

const SIGNATURE = "sig-3c1f-do-not-print";
/** The secret is in the path too, because core hides a `sig` parameter when it renders a request. */
const ADDRESS = `https://storage.example/${SIGNATURE}/77.zip?se=2026&sig=${SIGNATURE}`;
const ZIP = Uint8Array.from({ length: 64 }, (_, index) => index);
const API_PATH = "/repos/acme/widget/actions/artifacts/77/zip";

interface Seen {
	readonly url: string;
	readonly headers: Readonly<Record<string, string>>;
}

type Answer = () => Response;

const redirect = (location: string = ADDRESS): Answer => {
	return () => new Response(null, { status: 302, headers: { location } });
};
const status = (code: number, message = "nope"): Answer => {
	return () => Response.json({ message }, { status: code });
};
const bytes = (body: Uint8Array<ArrayBuffer> = ZIP, headers: Record<string, string> = {}): Answer => {
	return () => new Response(body, { status: 200, headers });
};
/** `chunks` pieces of eight bytes with no declared length, counting the ones pulled. */
const chunked = (chunks: number, pulled: { count: number }, failAt = Number.POSITIVE_INFINITY): Answer => {
	return () =>
		new Response(
			new ReadableStream<Uint8Array>(
				{
					pull: (controller) => {
						if (pulled.count === failAt) return controller.error(new Error(`socket closed: ${ADDRESS}`));
						if (pulled.count === chunks) return controller.close();
						pulled.count += 1;
						controller.enqueue(new Uint8Array(8));
					},
				},
				{ highWaterMark: 0 },
			),
		);
};

/**
 * A network that answers in order and, like the real `fetch`, follows a
 * redirect itself unless it is told not to.
 */
const network = (answers: ReadonlyArray<Answer>) => {
	const seen: Array<Seen> = [];
	const signals: Array<AbortSignal | null | undefined> = [];
	const send = (url: string, headers: Headers): Response => {
		seen.push({ url, headers: Object.fromEntries(headers.entries()) });
		const answer = answers[seen.length - 1];
		if (answer === undefined) throw new Error("no more answers");
		return answer();
	};
	const fetch: typeof globalThis.fetch = async (input, init) => {
		signals.push(init?.signal);
		const request = new Request(input as string | URL, init);
		const response = send(request.url, request.headers);
		const location = response.headers.get("location");
		if (location === null || init?.redirect === "manual") return response;
		const onward = new Headers(request.headers);
		onward.delete("authorization");
		return send(location, onward);
	};
	return { fetch, seen, signals };
};

const run = (
	fetch: typeof globalThis.fetch,
	maxBytes: ByteSize.Input = 1024,
	options: Partial<GitHubClientOptions> = {},
	wrap: (client: HttpClient.HttpClient) => HttpClient.HttpClient = (client) => client,
) =>
	Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (artifacts) => artifacts.download(77, { maxBytes })).pipe(
		Effect.provide(
			WorkflowArtifact.layer.pipe(
				Layer.provide(
					GitHubClient.layerFromToken({ token: Redacted.make("ghs_secret"), retry: RetryPolicy.none, ...options }),
				),
				Layer.provide(
					Layer.effect(HttpClient.HttpClient, Effect.map(HttpClient.HttpClient, wrap)).pipe(
						Layer.provide(fetchClient(fetch)),
					),
				),
			),
		),
		Effect.provide(Repo.layer(REPO)),
	);

const ONE_RETRY = RetryPolicy.make({ ...RetryPolicy.none, maxRetries: 1 });

describe("WorkflowArtifact.download", () => {
	it.effect("asks GitHub for the address, then storage for the bytes, without the token", () =>
		Effect.gen(function* () {
			const { fetch, seen } = network([redirect(), bytes()]);
			assert.deepStrictEqual(yield* run(fetch), ZIP);
			assert.deepStrictEqual(
				seen.map((call) => call.url),
				[`https://api.github.com${API_PATH}`, ADDRESS],
			);
			assert.strictEqual(seen[0]?.headers.authorization, "token ghs_secret");
			assert.notProperty(seen[1]?.headers, "authorization");
			assert.notProperty(seen[1]?.headers, "x-github-api-version");
			assert.notInclude(JSON.stringify(seen[1]?.headers), "ghs_secret");
		}),
	);

	it.effect("asks a GitHub Enterprise Server on its own host", () =>
		Effect.gen(function* () {
			const { fetch, seen } = network([redirect(), bytes()]);
			yield* run(fetch, 1024, { baseUrl: "https://ghe.example/api/v3" });
			assert.strictEqual(seen[0]?.url, `https://ghe.example/api/v3${API_PATH}`);
		}),
	);

	it.effect("reads a body of exactly maxBytes and refuses one byte more", () =>
		Effect.gen(function* () {
			assert.strictEqual((yield* run(network([redirect(), bytes()]).fetch, ZIP.length)).length, ZIP.length);
			const declared = yield* Effect.flip(
				run(network([redirect(), bytes(ZIP, { "content-length": "64" })]).fetch, ZIP.length - 1),
			);
			assert.instanceOf(declared, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(declared.reason, "declared");
			const streamed = yield* Effect.flip(run(network([redirect(), bytes()]).fetch, ZIP.length - 1));
			assert.instanceOf(streamed, ResponseBody.HttpBodyTooLargeError);
			assert.strictEqual(streamed.reason, "streamed");
		}),
	);

	it.effect("stops reading at the piece that passes the limit, and does not try again", () =>
		Effect.gen(function* () {
			const pulled = { count: 0 };
			const { fetch, seen } = network([redirect(), chunked(1000, pulled), redirect(), bytes()]);
			const error = yield* Effect.flip(run(fetch, 20, { retry: ONE_RETRY }));
			assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
			assert.isAtMost(pulled.count, 4);
			assert.strictEqual(seen.length, 2);
		}),
	);

	it.effect("tells an expired artifact from a missing one and from a refusal", () =>
		Effect.gen(function* () {
			const gone = yield* Effect.flip(run(network([status(410)]).fetch));
			assert.instanceOf(gone, WorkflowArtifact.ArtifactGoneError);
			assert.strictEqual(gone.artifactId, 77);
			for (const [code, kind] of [
				[404, "notFound"],
				[401, "unauthorized"],
				[500, "transport"],
			] as const) {
				const error = yield* Effect.flip(run(network([status(code)]).fetch));
				assert.instanceOf(error, GitHubError.GitHubError);
				assert.deepStrictEqual([error.kind, error.status], [kind, code]);
			}
		}),
	);

	it.effect("asks GitHub for a new address when storage refuses the first", () =>
		Effect.gen(function* () {
			const answers = [redirect(), status(403), redirect(`${ADDRESS}-2`), bytes()];
			const { fetch, seen } = network(answers);
			assert.deepStrictEqual(yield* run(fetch, 1024, { retry: ONE_RETRY }), ZIP);
			assert.strictEqual(seen[3]?.url, `${ADDRESS}-2`);
			const refused = yield* Effect.flip(run(network(answers).fetch));
			assert.instanceOf(refused, GitHubError.GitHubError);
			// The status is storage's, so it is not reported as GitHub's own.
			assert.deepStrictEqual([refused.kind, refused.status], ["transport", undefined]);
			assert.include(refused.reason, "403");
		}),
	);

	it.effect("sends nothing to an address it cannot use", () =>
		Effect.gen(function* () {
			for (const location of ["", "http://storage.example/x?sig=1", "file:///etc/passwd", "https://"]) {
				const { fetch, seen } = network([redirect(location), bytes()]);
				const error = yield* Effect.flip(run(fetch));
				assert.instanceOf(error, GitHubError.GitHubError, location);
				assert.strictEqual(error.kind, "decode", location);
				assert.strictEqual(seen.length, 1, location);
			}
		}),
	);

	it.effect("refuses an HttpClient that follows the redirect itself", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				run(network([redirect(), bytes()]).fetch, 1024, {}, (client) => HttpClient.followRedirects(client)),
			);
			assert.instanceOf(error, GitHubError.GitHubError);
			assert.strictEqual(error.kind, "refused");
			assert.include(error.reason, "redirect");
		}),
	);

	it.effect("refuses that HttpClient whatever storage answered, and quotes none of it", () =>
		Effect.gen(function* () {
			for (const code of [403, 404, 410, 500]) {
				const { fetch } = network([redirect(), status(code, `refused ${ADDRESS}`)]);
				const error = yield* Effect.flip(run(fetch, 1024, {}, (client) => HttpClient.followRedirects(client)));
				assert.instanceOf(error, GitHubError.GitHubError, String(code));
				assert.deepStrictEqual([error.kind, error.status], ["refused", undefined], String(code));
				assert.notInclude(inspect(error, { depth: null, showHidden: true }), SIGNATURE);
			}
		}),
	);

	it.effect("follows a renamed repository's redirect to the API with the token", () =>
		Effect.gen(function* () {
			const moved = "https://api.github.com/repositories/5/actions/artifacts/77/zip";
			const { fetch, seen } = network([redirect(moved), redirect(), bytes()]);
			assert.deepStrictEqual(yield* run(fetch), ZIP);
			assert.deepStrictEqual(
				seen.map((call) => [call.url, call.headers.authorization]),
				[
					[`https://api.github.com${API_PATH}`, "token ghs_secret"],
					[moved, "token ghs_secret"],
					[ADDRESS, undefined],
				],
			);
		}),
	);

	it.effect("gives up on an API that redirects to itself forever", () =>
		Effect.gen(function* () {
			const loop = redirect(`https://api.github.com${API_PATH}`);
			const { fetch, seen } = network(Array.from({ length: 50 }, () => loop));
			const error = yield* Effect.flip(run(fetch));
			assert.instanceOf(error, GitHubError.GitHubError);
			assert.strictEqual(error.kind, "refused");
			assert.isBelow(seen.length, 12);
		}),
	);

	it.effect("sends no token to storage that a GitHub Enterprise Server hosts itself", () =>
		Effect.gen(function* () {
			for (const path of ["storage/77.zip", "api/v3-storage/77.zip"]) {
				const { fetch, seen } = network([redirect(`https://ghe.example/${path}`), bytes()]);
				yield* run(fetch, 1024, { baseUrl: "https://ghe.example/api/v3" });
				assert.strictEqual(seen.length, 2);
				assert.notProperty(seen[1]?.headers, "authorization", path);
			}
		}),
	);

	it.effect("keeps the status of a refusal whose body is absent or breaks off", () =>
		Effect.gen(function* () {
			const headers = { "retry-after": "7" };
			const empty = (code: number): Answer => {
				return () => new Response(null, { status: code, headers });
			};
			const broken: Answer = () =>
				new Response(new ReadableStream({ pull: (controller) => controller.error(new Error("closed")) }), {
					status: 429,
					headers,
				});
			assert.instanceOf(yield* Effect.flip(run(network([empty(410)]).fetch)), WorkflowArtifact.ArtifactGoneError);
			for (const answer of [empty(403), empty(429), broken]) {
				const error = yield* Effect.flip(run(network([answer]).fetch));
				assert.instanceOf(error, GitHubError.GitHubError);
				assert.deepStrictEqual([error.kind, error.retryAfterMillis], ["rateLimited", 7000]);
			}
		}),
	);

	it.effect("sends storage no header of the caller's RequestInit", () =>
		Effect.gen(function* () {
			const { fetch, seen } = network([redirect(), bytes()]);
			yield* run(fetch).pipe(
				Effect.provideService(FetchHttpClient.RequestInit, {
					headers: { "x-proxy": "yes", authorization: "token ambient" },
				}),
			);
			assert.strictEqual(seen[0]?.headers["x-proxy"], "yes");
			assert.strictEqual(seen[0]?.headers.authorization, "token ghs_secret");
			assert.notProperty(seen[1]?.headers, "x-proxy");
			assert.notProperty(seen[1]?.headers, "authorization");
		}),
	);

	it.effect("releases the connection of a body it does not read", () =>
		Effect.gen(function* () {
			for (const answer of [bytes(ZIP, { "content-length": "64" }), status(500)]) {
				const { fetch, signals } = network([redirect(), answer]);
				yield* Effect.flip(run(fetch, 8));
				assert.strictEqual(signals[1]?.aborted, true);
			}
		}),
	);

	it.effect("dies on an invalid maxBytes before it sends anything", () =>
		Effect.gen(function* () {
			const { fetch, seen } = network([redirect(), bytes()]);
			const exit = yield* Effect.exit(run(fetch, -1));
			assert.isDefined(defectMessage(exit));
			assert.strictEqual(seen.length, 0);
		}),
	);

	it.effect("counts both requests", () =>
		Effect.gen(function* () {
			yield* run(network([redirect(), bytes()]).fetch);
			const counted = (yield* Metric.snapshot)
				.filter((entry) => entry.id === "effected.github.http.requests")
				.map((entry) => [entry.attributes?.status_class, (entry.state as { count: number }).count]);
			assert.sameDeepMembers(counted, [
				["3xx", 1],
				["2xx", 1],
			]);
		}).pipe(Effect.provideService(Metric.MetricRegistry, new Map())),
	);
});

describe("WorkflowArtifact.download and the storage address", () => {
	/** Everything a run leaves behind: its exit, its logs, and each span with what it ended with. */
	const traces = <A, E>(effect: Effect.Effect<A, E>) =>
		Effect.gen(function* () {
			const spans: Array<Tracer.Span> = [];
			const logs: Array<unknown> = [];
			const tracer = Tracer.make({
				span: (options) => {
					const span = new Tracer.NativeSpan(options);
					spans.push(span);
					return span;
				},
			});
			const exit = yield* Effect.exit(effect).pipe(
				Effect.withTracer(tracer),
				Effect.provide(Logger.layer([Logger.make((entry) => void logs.push(entry.message, entry.cause))])),
				Effect.provideService(References.MinimumLogLevel, "All"),
			);
			const text = [exit, logs, ...spans.map((span) => [span.name, span.attributes, span.status])]
				.map((part) => inspect(part, { depth: 20, showHidden: true, getters: true }))
				.join("\n");
			return { exit, spans, logs, text };
		});

	const cases: ReadonlyArray<readonly [string, () => ReadonlyArray<Answer>, number]> = [
		["a download that works", () => [redirect(), bytes()], 1024],
		["storage refusing", () => [redirect(), status(403, `bad signature ${SIGNATURE}`)], 1024],
		["storage redirecting again", () => [redirect(), redirect(`${ADDRESS}&again=1`)], 1024],
		["no connection to storage", () => [redirect()], 1024],
		["a body that breaks off", () => [redirect(), chunked(5, { count: 0 }, 2)], 1024],
		["a body over the limit", () => [redirect(), bytes()], 8],
		["a declared length over the limit", () => [redirect(), bytes(ZIP, { "content-length": "64" })], 8],
		["an address that is not https", () => [redirect(ADDRESS.replace("https", "http"))], 1024],
	];
	for (const [name, answers, maxBytes] of cases) {
		it.effect(`never shows it: ${name}`, () =>
			Effect.gen(function* () {
				const { exit, spans, text } = yield* traces(run(network(answers()).fetch, maxBytes));
				assert.strictEqual(Exit.isSuccess(exit), name === "a download that works");
				// The control: the operation's span is there, ended, and holds what it should.
				const operation = spans.find((span) => span.name === "effected.github.WorkflowArtifact.download");
				assert.strictEqual(operation?.status._tag, "Ended");
				assert.strictEqual(operation?.attributes.get("effected.github.artifact_id"), 77);
				assert.include(text, "effected.github.artifact_id");
				assert.notInclude(text, SIGNATURE);
				assert.notInclude(text, "storage.example");
				assert.notInclude(text, "ghs_secret");
			}),
		);
	}

	it.effect("never shows it in what a retry logs", () =>
		Effect.gen(function* () {
			const answers = [redirect(), status(403), redirect(), status(500)];
			const { exit, logs, text } = yield* traces(run(network(answers).fetch, 1024, { retry: ONE_RETRY }));
			assert.isTrue(Exit.isFailure(exit));
			assert.isAbove(logs.length, 0);
			assert.notInclude(text, SIGNATURE);
			assert.notInclude(text, "storage.example");
		}),
	);

	it.effect("never shows it when the HttpClient follows the redirect itself", () =>
		Effect.gen(function* () {
			const { text } = yield* traces(
				run(network([redirect(), bytes()]).fetch, 1024, {}, (client) => HttpClient.followRedirects(client)),
			);
			assert.include(text, "effected.github.artifact_id");
			assert.notInclude(text, SIGNATURE);
		}),
	);

	it.effect("never shows it when the caller cancels while a finalizer of the failed request dies", () =>
		Effect.gen(function* () {
			const reached = yield* Deferred.make<void>();
			const release = yield* Deferred.make<void>();
			const { fetch } = network([redirect()]);
			// A dying finalizer turns the failure beside it into a defect, which core keeps, and the interruption
			// pending at that moment makes core skip every ordinary recovery handler.
			const holding = (client: HttpClient.HttpClient) =>
				HttpClient.transform(client, (effect, request) =>
					request.url === ADDRESS
						? (Effect.andThen(
								Effect.addFinalizer(() =>
									Deferred.succeed(reached, undefined).pipe(
										Effect.andThen(Deferred.await(release)),
										Effect.andThen(Effect.die("finalizer defect")),
									),
								),
								effect,
							) as typeof effect)
						: effect,
				);
			const { text } = yield* traces(
				Effect.gen(function* () {
					const fiber = yield* Effect.forkChild(run(fetch, 1024, {}, holding));
					yield* Deferred.await(reached);
					fiber.interruptUnsafe();
					yield* Deferred.succeed(release, undefined);
					return yield* Fiber.await(fiber);
				}),
			);
			assert.include(text, "effected.github.artifact_id");
			assert.notInclude(text, SIGNATURE);
		}),
	);
});

describe("WorkflowArtifact doubles", () => {
	it.effect("an unstubbed member dies naming itself, and a stub answers", () =>
		Effect.gen(function* () {
			const download = Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (artifacts) =>
				artifacts.download(1, { maxBytes: 1 }),
			);
			const dead = yield* Effect.exit(download.pipe(Effect.provide(WorkflowArtifact.layerTest())));
			assert.include(defectMessage(dead) ?? "", "download");
			const stubbed = WorkflowArtifact.layerTest({ download: () => Effect.succeed(ZIP) });
			assert.strictEqual(yield* download.pipe(Effect.provide(stubbed)), ZIP);
		}).pipe(Effect.provide(Repo.layer(REPO))),
	);

	it.effect("the live service over a client double dies and names the double to use", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (artifacts) =>
				artifacts.download(1, { maxBytes: 1 }),
			).pipe(
				Effect.provide(WorkflowArtifact.layer.pipe(Layer.provide(GitHubClient.layerTest()))),
				Effect.provide(Repo.layer(REPO)),
				Effect.exit,
			);
			assert.include(defectMessage(exit) ?? "", "WorkflowArtifact.layerTest");
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("WorkflowArtifact.download under GitHub App auth", (it) => {
	it.effect("downloads through an installation's client, whose token never reaches storage", () =>
		Effect.gen(function* () {
			const { privateKey } = generateKeyPairSync("rsa", {
				modulusLength: 2048,
				privateKeyEncoding: { type: "pkcs8", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			});
			const minted: Answer = () =>
				Response.json(
					{ token: "ghs_installation", expires_at: "2099-01-01T00:00:00Z", permissions: { actions: "read" } },
					{ status: 201 },
				);
			const revoked: Answer = () => new Response(null, { status: 204 });
			const { fetch, seen } = network([minted, redirect(), bytes(), revoked]);
			const client = GitHubApp.clientLayer(
				{ appId: "Iv1.download", privateKey: Redacted.make(privateKey), installationId: 42 },
				{ retry: RetryPolicy.none },
			).pipe(Layer.provide(fetchClient(fetch)));
			const archive = yield* Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (artifacts) =>
				artifacts.download(77, { maxBytes: 1024 }),
			).pipe(Effect.provide(WorkflowArtifact.layer.pipe(Layer.provide(client))), Effect.provide(Repo.layer(REPO)));
			assert.deepStrictEqual(archive, ZIP);
			assert.strictEqual(seen[1]?.headers.authorization, "token ghs_installation");
			assert.strictEqual(seen[2]?.url, ADDRESS);
			assert.notProperty(seen[2]?.headers, "authorization");
		}),
	);
});
