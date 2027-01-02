import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";

/**
 * What a {@link TestArtifactServer.TestArtifactServer} does with one request for an artifact.
 *
 * @remarks
 * - `bytes`: the API redirects to storage, and storage answers these. It
 *   declares their length unless `declareLength` is `false`, for a body whose
 *   size only shows while it is read.
 * - `storage`: the API redirects to storage, and storage refuses with this
 *   status, from 400 to 599.
 * - `api`: the API refuses with this status, from 400 to 599, and there is no
 *   redirect: 410 for an expired artifact, or 429 with a `retry-after` in
 *   `headers` for a rate limit. `message` is the one in GitHub's JSON body.
 *
 * @public
 */
export type TestArtifactAnswer =
	| { readonly bytes: Uint8Array; readonly declareLength?: boolean }
	| { readonly storage: number }
	| { readonly api: number; readonly headers?: Readonly<Record<string, string>>; readonly message?: string };

/**
 * One request that arrived at a {@link TestArtifactServer.TestArtifactServer}.
 *
 * @public
 */
export interface TestArtifactRequest {
	/** Which of the two hosts it was for. */
	readonly host: "api" | "storage";
	/** The artifact it was about. */
	readonly artifactId: number;
	/** The address, with its query. */
	readonly url: string;
	/** The headers it sent, their names in lower case and a token in the clear. */
	readonly headers: Readonly<Record<string, string>>;
}

/**
 * The artifacts a {@link TestArtifactServer.TestArtifactServer} has.
 *
 * @public
 */
export interface Options {
	/**
	 * For each artifact id, what happens to the requests for it, in order. The
	 * last answer is repeated. An artifact that is not here is a 404.
	 */
	readonly artifacts: Readonly<Record<number, ReadonlyArray<TestArtifactAnswer>>>;
	/** The API root, for a client that is given a `baseUrl`. `https://api.github.com` by default. */
	readonly baseUrl?: string;
}

const STORAGE = "https://artifact-storage.example.com";

const ROUTE = /^\/repos\/[^/]+\/[^/]+\/actions\/artifacts\/(\d+)\/zip$/;

const isRefusal = (status: number): boolean => Number.isInteger(status) && status >= 400 && status <= 599;

const refusal = (status: number, message: string, headers: Readonly<Record<string, string>> = {}) =>
	Response.json({ message }, { status, headers: { ...headers } });

/** Storage's own reply, for an answer that redirects to it. */
const stored = (answer: Exclude<TestArtifactAnswer, { readonly api: number }>): Response => {
	if ("storage" in answer) return new Response(`storage refused (${answer.storage})`, { status: answer.storage });
	const headers = { "content-type": "application/zip" };
	return new Response(answer.bytes.slice(), {
		headers: answer.declareLength === false ? headers : { ...headers, "content-length": String(answer.bytes.length) },
	});
};

/**
 * GitHub's API and the storage host of its workflow artifacts, in memory and
 * behind an `HttpClient`, for tests of a program that downloads one with
 * `WorkflowArtifact.download`. Build one with {@link TestArtifactServer.make}.
 *
 * @remarks
 * The program runs over the real `WorkflowArtifact.layer` and `GitHubClient`,
 * so the redirect, the retries, the size limit and the errors are theirs. The
 * other doubles do not go that far: `GitHubClient.makeTest` and
 * `GitHubFixtures.layer` have no download, and `WorkflowArtifact.makeTest` replaces the service.
 *
 * It answers one route, the download of an artifact's zip, for any repository.
 * A request for it needs an `authorization` header, whatever is in it, and is
 * a 401 without one. Each redirect is to an address of its own, which stays
 * good. Any other address is a 404.
 *
 * The client's retry policy waits by the `Clock`, so a test of a retry drives
 * `TestClock`, or gives the client a policy without a delay.
 *
 * @example
 * ```ts
 * import { GitHubClient, Repo, RetryPolicy, WorkflowArtifact } from "@effected/github";
 * import { TestArtifactServer } from "@effected/github/testing";
 * import { Effect, Layer, Redacted } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const server = TestArtifactServer.make({
 *     artifacts: { 77: [{ storage: 503 }, { bytes: Uint8Array.of(1, 2, 3) }] },
 *   });
 *   const client = GitHubClient.layerFromToken({ token: Redacted.make("test-token"), retry: RetryPolicy.none });
 *   const artifacts = WorkflowArtifact.layer.pipe(Layer.provide(client), Layer.provide(server.layer));
 *
 *   const download = Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (service) => service.download(77, { maxBytes: 1024 }));
 *   const error = yield* Effect.flip(download).pipe(Effect.provide(artifacts));
 *   const bytes = yield* download.pipe(Effect.provide(artifacts));
 *
 *   const toStorage = (yield* server.requests).filter(({ host }) => host === "storage");
 *   return { error, bytes, sentToken: toStorage.some(({ headers }) => "authorization" in headers) };
 * }).pipe(Effect.provide(Repo.layer(Repo.RepoRef.make({ owner: "acme", repo: "widget" }))));
 * // `error` is a `GitHubError` of the kind "transport", and `sentToken` is false.
 * ```
 *
 * @public
 */
export class TestArtifactServer {
	/** The `HttpClient` that reaches the two hosts and nothing else. Every use of it shares the server's state. */
	readonly layer: Layer.Layer<HttpClient.HttpClient>;

	/**
	 * Every request for an artifact so far, in order, whatever it was answered.
	 * One to an address the server does not have is not in it.
	 */
	readonly requests: Effect.Effect<ReadonlyArray<TestArtifactRequest>>;

	/** Use {@link TestArtifactServer.make}. */
	constructor(members: Pick<TestArtifactServer, "layer" | "requests">) {
		this.layer = members.layer;
		this.requests = members.requests;
	}
}

/**
 * A new server. It throws where an artifact has no answer or a status that
 * is no refusal, or `baseUrl` is no address, and says which.
 *
 * @public
 */
export const make = (options: Options): TestArtifactServer => {
	const unusable = (what: string) => new Error(`TestArtifactServer.make: ${what}`);
	const { baseUrl = "https://api.github.com" } = options;
	if (!URL.canParse(baseUrl)) throw unusable("`baseUrl` is not an absolute URL");
	const base = new URL(baseUrl);
	const root = base.pathname.replace(/\/+$/, "");

	const scripts = new Map<number, Array<TestArtifactAnswer>>();
	for (const [key, answers] of Object.entries(options.artifacts)) {
		if (answers.length === 0) throw unusable(`artifact ${key} has no answer`);
		for (const answer of answers) {
			const status = "api" in answer ? answer.api : "storage" in answer ? answer.storage : 400;
			if (!isRefusal(status)) throw unusable(`artifact ${key} is refused with ${status}, which is not from 400 to 599`);
		}
		// Copied, so that a change to the caller's bytes changes no answer. A Buffer's own `slice` would not copy.
		scripts.set(
			Number(key),
			answers.map((answer) => ("bytes" in answer ? { ...answer, bytes: Uint8Array.from(answer.bytes) } : answer)),
		);
	}

	const requests: Array<TestArtifactRequest> = [];
	const addresses = new Map<string, { readonly artifactId: number; readonly reply: () => Response }>();

	const respond = (url: URL, headers: Readonly<Record<string, string>>): Response => {
		const arrived = (host: TestArtifactRequest["host"], artifactId: number) =>
			requests.push({ host, artifactId, url: url.href, headers: { ...headers } });

		const address = addresses.get(url.href);
		if (address !== undefined) {
			arrived("storage", address.artifactId);
			return address.reply();
		}
		const path = url.pathname.startsWith(root) ? url.pathname.slice(root.length) : "";
		const id = url.origin === base.origin ? ROUTE.exec(path)?.[1] : undefined;
		if (id === undefined) return refusal(404, "Not Found");
		const artifactId = Number(id);
		arrived("api", artifactId);
		if (headers.authorization === undefined) return refusal(401, "Requires authentication");
		const script = scripts.get(artifactId);
		const answer = script?.[0];
		if (script === undefined || answer === undefined) return refusal(404, "Not Found");
		if (script.length > 1) script.shift();
		if ("api" in answer) return refusal(answer.api, answer.message ?? `refused (${answer.api})`, answer.headers);
		const location = `${STORAGE}/${artifactId}/${addresses.size + 1}.zip?sig=test-signature`;
		addresses.set(location, { artifactId, reply: () => stored(answer) });
		return new Response(null, { status: 302, headers: { location } });
	};

	const client = HttpClient.make((request, url) =>
		Effect.sync(() =>
			HttpClientResponse.fromWeb(
				request,
				request.method === "GET" ? respond(url, request.headers) : refusal(404, "Not Found"),
			),
		),
	);
	return new TestArtifactServer({
		layer: Layer.succeed(HttpClient.HttpClient, client),
		requests: Effect.sync(() => [...requests]),
	});
};
