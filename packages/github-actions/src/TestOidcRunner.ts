import { ActionsOidc } from "@effected/github";
import type { JwtError } from "@effected/jwt";
import type { TestIssuerShape } from "@effected/jwt/testing";
import { TestIssuer } from "@effected/jwt/testing";
import { Effect, Layer } from "effect";
import type { Signature } from "effect/crypto";
import { HttpClient, HttpClientResponse } from "effect/http";

/** The token-request route the double answers, with the query string the runner's own URL carries. */
const REQUEST_URL = "https://runner.actions.test/_apis/idtoken?api-version=2.0";

/** The bearer the double accepts on that route. */
const REQUEST_TOKEN = "test-oidc-request-token";

/**
 * An in-memory runner OIDC token service: what {@link TestOidcRunner.make}
 * returns.
 *
 * @public
 */
export interface TestOidcRunnerShape {
	/**
	 * `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, as the
	 * runner publishes them under `permissions: id-token: write`. Merge them into
	 * the environment the live `OidcTokenIssuer.layer` reads; leave one out to
	 * test the issuer's `unavailable` failure.
	 */
	readonly env: Readonly<Record<string, string>>;
	/**
	 * An `HttpClient` serving the token-request route at
	 * `ACTIONS_ID_TOKEN_REQUEST_URL`, and 404 for any other URL.
	 *
	 * @remarks
	 * The route answers `{ "value": "<jwt>" }` for a request carrying
	 * `Authorization: Bearer <ACTIONS_ID_TOKEN_REQUEST_TOKEN>`, and 401 for any
	 * other bearer or none. The token is signed by
	 * {@link TestOidcRunnerShape.issuer} over `ActionsOidc.testClaims`, with the
	 * `claims` given to `make` applied over them. Its `aud` is the request's
	 * `audience` parameter, or the repository owner's URL
	 * (`https://github.com/<repository_owner>`) for a request naming none, as
	 * on the runner. Every token carries a distinct `jti`, so two tokens minted
	 * within the same second differ.
	 */
	readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
	/**
	 * The token-request route as a web-standard handler, for a test that
	 * serves it from a real server, such as one whose action under test runs
	 * as a separate process.
	 *
	 * @remarks
	 * Answers exactly as {@link TestOidcRunnerShape.httpClient} does, which is
	 * built over it, except that it matches the request's path and leaves the
	 * host to the server it is mounted on: point
	 * `ACTIONS_ID_TOKEN_REQUEST_URL` at that server's origin with the path and
	 * query of `env`'s URL. Any other path is 404, a wrong or missing bearer
	 * 401. A request naming no `audience` gets a token for the repository
	 * owner's URL, as the runner's does, not a refusal.
	 */
	readonly handle: (request: Request) => Effect.Effect<Response>;
	/**
	 * The issuer signing every token, made under `ActionsOidc.issuer`, the one
	 * issuer `ActionsOidc.verify` accepts. Provide its `resolverLayer` (and core
	 * `Signature`) to verify a minted token.
	 */
	readonly issuer: TestIssuerShape;
	/**
	 * A snapshot of the audience of each token minted, in order; `undefined`
	 * for a request that named none. A refused request mints nothing.
	 */
	readonly audiences: () => ReadonlyArray<string | undefined>;
}

const json = (status: number, body: unknown): Response =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const make = (
	options: { readonly claims?: Readonly<Record<string, unknown>> } = {},
): Effect.Effect<TestOidcRunnerShape, JwtError, Signature.Signature> =>
	Effect.gen(function* () {
		const issuer = yield* TestIssuer.make({ issuer: ActionsOidc.issuer });
		// The route signs inside an `HttpClient`, whose requests carry no requirements of their own.
		const signing = yield* Effect.context<Signature.Signature>();
		const claims = ActionsOidc.testClaims(options.claims);
		const route = new URL(REQUEST_URL);
		const audiences: Array<string | undefined> = [];

		const handle = (request: Request): Effect.Effect<Response> =>
			Effect.gen(function* () {
				const url = new URL(request.url);
				if (url.pathname !== route.pathname) {
					return json(404, { message: "not found" });
				}
				if (request.headers.get("authorization") !== `Bearer ${REQUEST_TOKEN}`) {
					return json(401, { message: "bad request token" });
				}
				const audience = url.searchParams.get("audience") ?? undefined;
				audiences.push(audience);
				const value = yield* issuer
					.sign({
						...claims,
						aud: audience ?? `https://github.com/${String(claims.repository_owner)}`,
						jti: `test-oidc-${audiences.length}`,
					})
					.pipe(Effect.provideContext(signing), Effect.orDie);
				return json(200, { value });
			});

		// The in-process route keeps the runner's host too: a request for any other origin is 404, as `handle` leaves
		// to whatever server mounts it.
		const httpClient = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request, url) =>
				Effect.map(
					url.origin === route.origin
						? handle(new Request(url, { method: request.method, headers: request.headers }))
						: Effect.succeed(json(404, { message: "not found" })),
					(response) => HttpClientResponse.fromWeb(request, response),
				),
			),
		);

		return {
			env: { ACTIONS_ID_TOKEN_REQUEST_URL: REQUEST_URL, ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN },
			httpClient,
			handle,
			issuer,
			audiences: () => audiences.slice(),
		};
	});

/**
 * The runner's OIDC token service, in memory: a test double for the live
 * `OidcTokenIssuer.layer` whose tokens verify with `ActionsOidc.verify`.
 *
 * @remarks
 * `OidcTokenIssuer.layerTest`, `layerFor` and `recording` replace the issuer.
 * This replaces the runner under it instead, so a test runs the real request,
 * bearer, envelope, masking and decode, and can verify the token it got the
 * way a relying party does. Nothing reaches the network: the token route and
 * the issuer's discovery document and key set are all served in memory. A
 * test whose action runs as a separate process mounts
 * {@link TestOidcRunnerShape.handle} on a server of its own instead.
 *
 * **Signing is real asynchronous WebCrypto, so a token takes real time.**
 * Under `it.effect`'s `TestClock`, one `TestClock.adjust` after forking a
 * program that fetches a token and then sleeps, a retry's backoff say, runs
 * before the token exists: the sleep is registered later and waits on the
 * test clock for good. Run a test that interleaves token requests with
 * sleeps under `it.live`.
 *
 * Making it generates a key pair, so it needs core's `Signature` service, as
 * verifying does: provide `Signature.layerWebCrypto` over
 * `SecureRandom.layerWebCrypto` from `effect/crypto`. The live issuer also
 * needs `ActionOutputs`, because it masks every token it issues:
 * `ActionOutputs.recording()` records the mask.
 *
 * A free-standing export in a module of its own, apart from
 * `OidcTokenIssuer`, so an action that imports the issuer bundles none of it.
 *
 * @example
 * ```ts
 * import { ActionsOidc } from "@effected/github";
 * import { ActionEnvironment, ActionOutputs, OidcTokenIssuer, TestOidcRunner } from "@effected/github-actions";
 * import { Effect, Layer, Redacted } from "effect";
 * import { SecureRandom, Signature } from "effect/crypto";
 *
 * const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
 *
 * const program = Effect.gen(function* () {
 *   const runner = yield* TestOidcRunner.make();
 *   const issuer = OidcTokenIssuer.layer.pipe(
 *     Layer.provide(
 *       Layer.mergeAll(ActionEnvironment.layerTest(runner.env), runner.httpClient, ActionOutputs.recording().layer),
 *     ),
 *   );
 *   const token = yield* OidcTokenIssuer.use((oidc) => oidc.token("https://my-service.example")).pipe(
 *     Effect.provide(issuer),
 *   );
 *   return yield* ActionsOidc.verify(Redacted.value(token), { audience: "https://my-service.example" }).pipe(
 *     Effect.provide(runner.issuer.resolverLayer),
 *   );
 * }).pipe(Effect.provide(CryptoLive));
 * ```
 *
 * @public
 */
export class TestOidcRunner {
	private constructor() {}

	/**
	 * Make a runner token service with a fresh issuer key.
	 *
	 * @remarks
	 * `claims` are wire-shaped (snake_case keys, string ids, as
	 * `ActionsOidc.testClaims` takes them) and apply over its defaults to every
	 * token; `aud` and `jti` are set per request, and `iat` and `exp` by the
	 * signer from `Clock`.
	 */
	static readonly make: (options?: {
		readonly claims?: Readonly<Record<string, unknown>>;
	}) => Effect.Effect<TestOidcRunnerShape, JwtError, Signature.Signature> = make;
}
