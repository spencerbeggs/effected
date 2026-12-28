import { ActionsOidc } from "@effected/github";
import type { JwtError } from "@effected/jwt";
import type { TestIssuerShape } from "@effected/jwt/testing";
import { TestIssuer } from "@effected/jwt/testing";
import type { Signature } from "effect/crypto";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";

/** The token-request route the double answers, with the query string the runner's own URL carries. */
const REQUEST_URL = "https://runner.actions.test/_apis/idtoken?api-version=2.0";

/** The bearer the double accepts on that route. */
const REQUEST_TOKEN = "test-oidc-request-token";

/**
 * The two variables the runner publishes under
 * `permissions: id-token: write`, as {@link TestOidcRunnerShape.env} and
 * {@link TestOidcRunnerShape.envFor} return them.
 *
 * @public
 */
// biome-ignore lint/style/useConsistentTypeDefinitions: a type alias stays assignable to Readonly<Record<string, string>>, which ActionEnvironment.layerFrom and a child process env take; an interface has no index signature
export type TestOidcRunnerEnv = {
	/** The token-request URL, carrying the query string the runner's own URL carries. */
	readonly ACTIONS_ID_TOKEN_REQUEST_URL: string;
	/** The bearer the token route accepts. */
	readonly ACTIONS_ID_TOKEN_REQUEST_TOKEN: string;
};

/**
 * Options for {@link TestOidcRunner.make}.
 *
 * @public
 */
export interface TestOidcRunnerOptions {
	/**
	 * Wire-shaped claims (snake_case keys, string ids, as
	 * `ActionsOidc.testClaims` takes them) applied over its defaults to every
	 * token; `aud` and `jti` are set per token, and `iat` and `exp` by the
	 * signer from `Clock` when the token is signed.
	 */
	readonly claims?: Readonly<Record<string, unknown>>;
	/**
	 * Sign the tokens up front, inside `make`: one per entry, for that
	 * audience (`undefined` for a request naming none, which gets the
	 * repository owner's URL). Repeat an audience for each token it needs.
	 *
	 * @remarks
	 * For a test that interleaves token requests with sleeps under
	 * `TestClock`, such as a retry's backoff. Signing is real asynchronous
	 * WebCrypto, so a token signed per request does not exist yet when the
	 * test's `TestClock.adjust` runs, and a sleep registered after it waits on
	 * the test clock for good. With `presign` the route answers from what
	 * `make` signed, with no asynchronous step, so the test needs no
	 * `it.live`.
	 *
	 * A request takes the next unused token for its audience, in order. Once
	 * `presign` is given nothing is signed per request: a request whose
	 * audience has no token left is a defect naming the audience, not a
	 * refusal, so a test cannot mistake running out for a token-service
	 * failure. Every token's `iat` and `exp` are `make`'s clock time and ten
	 * minutes later, so a test that advances the clock past that has tokens
	 * `ActionsOidc.verify` rejects as expired.
	 */
	readonly presign?: ReadonlyArray<string | undefined>;
}

/**
 * An in-memory runner OIDC token service: what {@link TestOidcRunner.make}
 * returns.
 *
 * @public
 */
export interface TestOidcRunnerShape {
	/**
	 * `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, as the
	 * runner publishes them under `permissions: id-token: write`, for the
	 * in-process {@link TestOidcRunnerShape.httpClient}. Merge them into the
	 * environment the live `OidcTokenIssuer.layer` reads; leave one out to test
	 * the issuer's `unavailable` failure.
	 */
	readonly env: TestOidcRunnerEnv;
	/**
	 * The same two variables, pointing at `origin` instead: for a server of the
	 * test's own that mounts {@link TestOidcRunnerShape.handle}.
	 *
	 * @remarks
	 * The URL is `origin` with the token route's path and query; a path or
	 * query `origin` carries is replaced. The query is kept because the issuer
	 * appends `&audience=` to it.
	 */
	readonly envFor: (origin: string | URL) => TestOidcRunnerEnv;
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
	 * host to the server it is mounted on: take the environment for that
	 * server from {@link TestOidcRunnerShape.envFor}. Any other path is 404, a wrong or missing bearer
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
	/**
	 * A snapshot of each token minted, in order, beside
	 * {@link TestOidcRunnerShape.audiences}: entry `n` of one is the token for
	 * entry `n` of the other. A refused request mints nothing, and a
	 * `presign` token counts once a request is answered with it.
	 *
	 * @remarks
	 * Plain strings rather than `Redacted`: they are signed by a throwaway test
	 * key, and the reason to read them is to search an action's output for
	 * them, which needs the text.
	 */
	readonly tokens: () => ReadonlyArray<string>;
}

const json = (status: number, body: unknown): Response =>
	new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const make = (options: TestOidcRunnerOptions = {}): Effect.Effect<TestOidcRunnerShape, JwtError, Signature.Signature> =>
	Effect.gen(function* () {
		const issuer = yield* TestIssuer.make({ issuer: ActionsOidc.issuer });
		// The route signs inside an `HttpClient`, whose requests carry no requirements of their own.
		const signing = yield* Effect.context<Signature.Signature>();
		const claims = ActionsOidc.testClaims(options.claims);
		const route = new URL(REQUEST_URL);
		const audiences: Array<string | undefined> = [];
		const tokens: Array<string> = [];
		let signed = 0;

		const sign = (audience: string | undefined): Effect.Effect<string, JwtError> =>
			Effect.suspend(() => {
				signed += 1;
				return issuer
					.sign({
						...claims,
						aud: audience ?? `https://github.com/${String(claims.repository_owner)}`,
						jti: `test-oidc-${signed}`,
					})
					.pipe(Effect.provideContext(signing));
			});

		// Under `presign`, each audience's tokens, signed here and taken in order; no request signs.
		let presigned: Map<string | undefined, Array<string>> | undefined;
		if (options.presign !== undefined) {
			presigned = new Map();
			for (const audience of options.presign) {
				const token = yield* sign(audience);
				const pool = presigned.get(audience);
				if (pool === undefined) presigned.set(audience, [token]);
				else pool.push(token);
			}
		}

		const mint = (audience: string | undefined): Effect.Effect<string> => {
			if (presigned === undefined) {
				return Effect.orDie(sign(audience));
			}
			const token = presigned.get(audience)?.shift();
			return token === undefined
				? Effect.die(
						new Error(
							`TestOidcRunner: no presigned token left for ${audience === undefined ? "a request naming no audience" : `the audience ${audience}`}`,
						),
					)
				: Effect.succeed(token);
		};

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
				const value = yield* mint(audience);
				audiences.push(audience);
				tokens.push(value);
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

		const envFor = (origin: string | URL): TestOidcRunnerEnv => ({
			ACTIONS_ID_TOKEN_REQUEST_URL: new URL(`${route.pathname}${route.search}`, origin).href,
			ACTIONS_ID_TOKEN_REQUEST_TOKEN: REQUEST_TOKEN,
		});

		return {
			env: envFor(route.origin),
			envFor,
			httpClient,
			handle,
			issuer,
			audiences: () => audiences.slice(),
			tokens: () => tokens.slice(),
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
 * **Signing is real asynchronous WebCrypto, so a token signed per request
 * takes real time.** Under `it.effect`'s `TestClock`, one `TestClock.adjust`
 * after forking a program that fetches a token and then sleeps, a retry's
 * backoff say, runs before the token exists: the sleep is registered later
 * and waits on the test clock for good. Give `make` the audiences to sign up
 * front ({@link TestOidcRunnerOptions.presign}) and the route answers with no
 * asynchronous step, so the test stays on `TestClock`.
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
	 * See {@link TestOidcRunnerOptions}: `claims` apply to every token, and
	 * `presign` signs the tokens here rather than per request.
	 */
	static readonly make: (
		options?: TestOidcRunnerOptions,
	) => Effect.Effect<TestOidcRunnerShape, JwtError, Signature.Signature> = make;
}
