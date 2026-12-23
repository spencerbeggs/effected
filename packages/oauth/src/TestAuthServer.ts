import { Clock, Duration, Effect, Layer } from "effect";
import { Digest } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import type { HttpBody, HttpClientRequest } from "effect/http";
import { HttpClient, HttpClientError, HttpClientResponse, UrlParams } from "effect/http";

/**
 * How a {@link TestAuthServer} answers sign-ins.
 *
 * @public
 */
export interface TestAuthServerOptions {
	/**
	 * How long after its first use a refresh token may be used once more, as
	 * some issuers allow for an answer that was lost. By default it may not.
	 */
	readonly grace?: Duration.Input;
	/**
	 * The `expires_in` of each grant, as the protocol has it: a number of
	 * seconds, 3600 by default.
	 */
	readonly expiresIn?: number;
}

/**
 * What a {@link TestAuthServer} does with one request instead of answering it
 * normally.
 *
 * @remarks
 * - `hang`: never answers.
 * - `html`: answers a web page with status 200, as a captive portal does.
 * - `refuse`: answers status 401 with the error `invalid_client`.
 * - `drop_answer`: does what was asked, such as rotate the refresh token, and
 *   then loses the connection. `OAuthClient` fails as `no_answer`.
 * - `offline`: the connection is refused, so the request does not arrive and
 *   is not in {@link TestAuthServer.requests}. `OAuthClient` fails as
 *   `not_sent`.
 * - A status and a body: answers those.
 *
 * Only `drop_answer` acts on the request. After any other the code or the
 * token that was sent is as good as before.
 *
 * @public
 */
export type TestAuthBehaviour =
	"hang" | "html" | "refuse" | "drop_answer" | "offline" | { readonly status: number; readonly body: string };

/**
 * One request that arrived at the token or revocation endpoint of a
 * {@link TestAuthServer}, whether or not it was a proper one.
 *
 * @public
 */
export interface TestAuthRequest {
	/**
	 * What it asked for, by `OAuthClient`'s name for the step. A request to the
	 * token endpoint that names no grant the server knows is `unknown`.
	 */
	readonly operation: "exchange" | "refresh" | "revoke" | "unknown";
	/**
	 * The fields it sent, secrets in the clear, with those of the address's query
	 * among them. A field sent more than once is the list of its values.
	 */
	readonly form: Readonly<Record<string, string | ReadonlyArray<string>>>;
	/**
	 * The text of a body that was not sent as a form, such as JSON. It is absent
	 * where the body was a form or empty. A body that is neither text nor bytes
	 * is not read, and is its kind alone: `<FormData>`, `<Stream>` or `<Raw>`.
	 */
	readonly unreadable?: string;
}

/** The fields of a proper request, each sent once. */
type Form = Readonly<Record<string, string>>;

/** One person's consent and every token that came of it. */
interface SignIn {
	readonly clientId: string;
	readonly scope: string | null;
	/** Whether it was revoked, or ended for a second use: none of its tokens is good any more. */
	over: boolean;
}

interface IssuedCode {
	readonly signIn: SignIn;
	readonly redirectUri: string;
	readonly challenge: string;
	used: boolean;
}

interface IssuedToken {
	readonly signIn: SignIn;
	/** When it was first used, and whether it was used again since. */
	spentAt: number | undefined;
	resent: boolean;
}

const ISSUER = "https://issuer.example.com";
const AUTHORIZE = `${ISSUER}/oauth/authorize`;
const TOKEN = `${ISSUER}/oauth/token`;
const REVOKE = `${ISSUER}/oauth/revoke`;
/** Where RFC 8414 and OpenID Connect Discovery put an issuer's metadata. */
const METADATA: ReadonlyArray<string> = [
	`${ISSUER}/.well-known/oauth-authorization-server`,
	`${ISSUER}/.well-known/openid-configuration`,
];

const metadata = () =>
	Response.json({
		issuer: ISSUER,
		authorization_endpoint: AUTHORIZE,
		token_endpoint: TOKEN,
		revocation_endpoint: REVOKE,
		response_types_supported: ["code"],
		grant_types_supported: ["authorization_code", "refresh_token"],
		code_challenge_methods_supported: ["S256"],
		token_endpoint_auth_methods_supported: ["none"],
	});

const refusal = (error: string, status = 400) => Response.json({ error }, { status });

/** The answer of a behaviour that is one. An empty body is none, since a status such as 204 may have none. */
const scripted = ({ status, body }: { readonly status: number; readonly body: string }) =>
	new Response(body === "" ? null : body, { status });

/** What can be read of a body, or `undefined` for one that is neither text nor bytes. */
const textOf = (body: HttpBody.HttpBody): string | undefined => {
	if (body._tag === "Empty") return "";
	if (body._tag === "Uint8Array") return new TextDecoder().decode(body.body);
	return body._tag === "Raw" && typeof body.body === "string" ? body.body : undefined;
};

const isFormType = (contentType: string | undefined): boolean =>
	contentType?.split(";")[0]?.trim().toLowerCase() === "application/x-www-form-urlencoded";

const operationOf = (address: string, grantType: unknown): TestAuthRequest["operation"] => {
	if (address === REVOKE) return "revoke";
	if (grantType === "authorization_code") return "exchange";
	return grantType === "refresh_token" ? "refresh" : "unknown";
};

/** The one field that says what a request of each kind is about. */
const SUBJECT = { exchange: "code", refresh: "refresh_token", revoke: "token", unknown: "grant_type" } as const;

/** What arrived in a request to the endpoint at `address`, however it was sent. */
const recordOf = (request: HttpClientRequest.HttpClientRequest, url: URL, address: string): TestAuthRequest => {
	const text = textOf(request.body);
	const isForm = text !== undefined && isFormType(request.headers["content-type"]);
	const form = UrlParams.toReadonlyRecord(
		UrlParams.fromInput([...url.searchParams, ...new URLSearchParams(isForm ? text : "")]),
	);
	return {
		operation: operationOf(address, form.grant_type),
		form,
		...(isForm || text === "" ? {} : { unreadable: text ?? `<${request.body._tag}>` }),
	};
};

/** Whether each field was sent once. */
const isSingle = (form: TestAuthRequest["form"]): form is Form =>
	Object.values(form).every((value) => typeof value === "string");

/** The verifiers RFC 7636 section 4.1 allows. */
const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/u;

/** The `S256` challenge of `verifier`, computed here and not by `Pkce`, so that a fault there is not repeated. */
const challengeOf = (verifier: string): Effect.Effect<string> =>
	Digest.Digest.use((digest) => digest.digest(Digest.sha256, new TextEncoder().encode(verifier))).pipe(
		Effect.map(Base64Url.encode),
		Effect.provide(Digest.layerWebCrypto),
	);

/** A transport's failure in the system call `syscall`, shaped as Node gives it. */
const lost = (request: HttpClientRequest.HttpClientRequest, code: string, syscall: string) =>
	Effect.fail(
		new HttpClientError.HttpClientError({
			reason: new HttpClientError.TransportError({
				request,
				cause: Object.assign(new Error(`${syscall} ${code}`), { code, syscall }),
			}),
		}),
	);

/**
 * An OAuth authorization server in memory, behind an `HttpClient`, for tests
 * of a program that signs in with `OAuthClient`.
 *
 * @remarks
 * It answers its metadata, the code exchange, the refresh and the revocation,
 * and holds a client to the rules a strict issuer does:
 *
 * - A code is good once, for the client and `redirect_uri` it was given to and
 *   the PKCE verifier of its challenge. A second use ends the sign-in it began.
 *   A use refused for another reason leaves it good.
 * - A verifier is 43 to 128 of the characters RFC 7636 allows.
 * - A refresh token is good once, for its own client, and the answer brings
 *   the next one. A second use ends the whole sign-in, so that its newest token
 *   stops working too. Within `grace` of the first use, one second use is
 *   answered with tokens of its own instead, and those of the first stay good.
 * - Revoking a refresh token ends its sign-in, and that is not counted in
 *   {@link TestAuthServer.signInEnded}.
 * - A request is a `POST` of one form, sent as
 *   `application/x-www-form-urlencoded`, with no query on the address and no
 *   field twice, and has the code or token it is about. Any other is refused
 *   as `invalid_request`, spends nothing, and is in
 *   {@link TestAuthServer.requests} all the same.
 *
 * Time is read from the `Clock`, so `TestClock` drives `grace` and the expiry
 * of a token set. A request is acted on in one step: of two fibers that send
 * the same token at once, one is first and the other is a second use. It is
 * acted on to its end even when its caller is interrupted meanwhile.
 *
 * It does not model:
 *
 * - The person: `authorize` consents at once, to any client, `redirect_uri`,
 *   scope and resource. A real issuer knows which it has registered.
 * - A client secret, and a `resource` or `scope` on a token request. None is
 *   looked at: a grant has the scope that was consented to.
 * - An API. Nothing checks an access token, and revoking one changes nothing.
 * - An end of its own for codes, refresh tokens and sign-ins. None is ever too
 *   old.
 * - A refresh token that depends on the scope asked for: every grant has one.
 * - An issuer that does not rotate refresh tokens.
 *
 * Its codes and tokens are counted up from 1, so they are no secret, and two
 * servers give the same ones.
 *
 * @example
 * ```ts
 * import { OAuthClient, Pkce } from "@effected/oauth";
 * import { TestAuthServer } from "@effected/oauth/testing";
 * import { Effect, Layer, Redacted } from "effect";
 * import { Digest, SecureRandom } from "effect/crypto";
 *
 * const program = Effect.gen(function* () {
 *   const server = TestAuthServer.make();
 *   const client = yield* OAuthClient.make({
 *     issuer: server.issuer,
 *     clientId: "example-client",
 *     scopes: ["read"],
 *   }).pipe(Effect.provide(server.layer));
 *
 *   const redirectUri = "http://127.0.0.1:50123/callback";
 *   const { verifier, challenge } = yield* Pkce.make;
 *   const state = yield* Pkce.state;
 *   const { code } = yield* server.authorize(client.authorizeUrl({ challenge, state, redirectUri }));
 *   const tokens = yield* client.exchange({ code: Redacted.make(code), verifier, redirectUri });
 *
 *   yield* server.next("drop_answer");
 *   const error = yield* Effect.flip(client.refresh({ tokens }));
 *   const requests = yield* server.requests;
 *   return { error, sent: requests.filter(({ operation }) => operation === "refresh").length };
 * }).pipe(Effect.provide(Layer.merge(Digest.layerWebCrypto, SecureRandom.layerWebCrypto)));
 * // `error` is an `OAuthRequestFailed` with the reason "no_answer", and `sent` is 1.
 * ```
 *
 * @public
 */
export class TestAuthServer {
	/** The issuer to give `OAuthClient.make`, which finds the endpoints in the server's metadata. */
	readonly issuer: string;

	/** The `HttpClient` that reaches the server and nothing else. Every use of it shares the server's state. */
	readonly layer: Layer.Layer<HttpClient.HttpClient>;

	/**
	 * What the browser and the person do: consents to the sign-in at `url`, and
	 * answers what the callback would bring.
	 *
	 * @remarks
	 * A URL that is no request for a code with an `S256` challenge, from
	 * `OAuthClient.authorizeUrl` of this issuer, is a defect that says what is
	 * wrong with it.
	 */
	readonly authorize: (url: string) => Effect.Effect<{ readonly code: string; readonly state: string }>;

	/**
	 * Every request that arrived at the token or revocation endpoint so far, in
	 * order, whatever it was answered. Metadata reads are not in it.
	 */
	readonly requests: Effect.Effect<ReadonlyArray<TestAuthRequest>>;

	/**
	 * Sets what happens to the next request to the token or revocation endpoint.
	 * Called again before that one, it sets what happens to the one after.
	 * Metadata reads are always answered normally.
	 *
	 * @remarks
	 * A status and body that no answer can have, such as 204 with text, are a
	 * defect here.
	 */
	readonly next: (behaviour: TestAuthBehaviour) => Effect.Effect<void>;

	/**
	 * Whether the server has ended a sign-in because one of its codes or refresh
	 * tokens was used again.
	 *
	 * @remarks
	 * `false` does not prove that a token was sent once. A request met by `hang`,
	 * `html`, `refuse` or a scripted answer spent nothing, so sending its token
	 * again is a first use. After a revocation the sign-in is over already, and a
	 * second use leaves this `false`. Count {@link TestAuthServer.requests} there.
	 */
	readonly signInEnded: Effect.Effect<boolean>;

	private constructor(
		members: Pick<TestAuthServer, "issuer" | "layer" | "authorize" | "requests" | "next" | "signInEnded">,
	) {
		this.issuer = members.issuer;
		this.layer = members.layer;
		this.authorize = members.authorize;
		this.requests = members.requests;
		this.next = members.next;
		this.signInEnded = members.signInEnded;
	}

	/** A new server, with no sign-in yet. */
	static readonly make = ({ grace = 0, expiresIn = 3_600 }: TestAuthServerOptions = {}): TestAuthServer => {
		const graceMillis = Duration.toMillis(grace);
		const codes = new Map<string, IssuedCode>();
		const refreshTokens = new Map<string, IssuedToken>();
		const requests: Array<TestAuthRequest> = [];
		const behaviours: Array<TestAuthBehaviour> = [];
		let grants = 0;
		let ended = false;

		const endForReuse = (signIn: SignIn) => {
			signIn.over = true;
			ended = true;
			return refusal("invalid_grant");
		};

		const grant = (signIn: SignIn) => {
			grants += 1;
			const refreshToken = `test-refresh-token-${grants}`;
			refreshTokens.set(refreshToken, { signIn, spentAt: undefined, resent: false });
			return Response.json({
				access_token: `test-access-token-${grants}`,
				token_type: "Bearer",
				expires_in: expiresIn,
				refresh_token: refreshToken,
				...(signIn.scope === null ? {} : { scope: signIn.scope }),
			});
		};

		const exchange = (form: Form, challenge: string) => {
			const code = codes.get(form.code ?? "");
			if (code === undefined || code.signIn.over || code.signIn.clientId !== form.client_id) {
				return refusal("invalid_grant");
			}
			if (code.used) return endForReuse(code.signIn);
			if (code.redirectUri !== form.redirect_uri || code.challenge !== challenge) return refusal("invalid_grant");
			code.used = true;
			return grant(code.signIn);
		};

		const refresh = (form: Form, now: number) => {
			const token = refreshTokens.get(form.refresh_token ?? "");
			if (token === undefined || token.signIn.over || token.signIn.clientId !== form.client_id) {
				return refusal("invalid_grant");
			}
			if (token.spentAt === undefined) {
				token.spentAt = now;
				return grant(token.signIn);
			}
			if (token.resent || now - token.spentAt >= graceMillis) return endForReuse(token.signIn);
			token.resent = true;
			return grant(token.signIn);
		};

		const revoke = (form: Form) => {
			const token = refreshTokens.get(form.token ?? "");
			// RFC 7009 has a token that is unknown, or already gone, count as revoked.
			if (token === undefined) return new Response(null);
			if (token.signIn.clientId !== form.client_id) return refusal("unauthorized_client");
			token.signIn.over = true;
			return new Response(null);
		};

		/** Acts on a request and answers it. Whatever has to be awaited comes first, so that nothing divides the act. */
		const act = (operation: TestAuthRequest["operation"], form: Form): Effect.Effect<Response> => {
			// RFC 6749 has a parameter without a value count as one left out.
			if (!form[SUBJECT[operation]]) return Effect.succeed(refusal("invalid_request"));
			switch (operation) {
				case "exchange": {
					const verifier = form.code_verifier ?? "";
					return VERIFIER.test(verifier)
						? Effect.map(challengeOf(verifier), (challenge) => exchange(form, challenge))
						: Effect.succeed(refusal("invalid_request"));
				}
				case "refresh":
					return Effect.map(Clock.currentTimeMillis, (now) => refresh(form, now));
				case "revoke":
					return Effect.sync(() => revoke(form));
				case "unknown":
					return Effect.succeed(refusal("unsupported_grant_type"));
			}
		};

		// Uninterruptible: what arrived is acted on to its end, whatever became of the caller. Only the wait of `hang` is not.
		const respond = (
			request: HttpClientRequest.HttpClientRequest,
			url: URL,
			restore: <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>,
		): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> =>
			Effect.suspend(() => {
				const answer = (response: Response) => HttpClientResponse.fromWeb(request, response);
				if (request.method === "GET" && METADATA.includes(url.href)) return Effect.succeed(answer(metadata()));
				const address = `${url.origin}${url.pathname}`;
				if (address !== TOKEN && address !== REVOKE) {
					return Effect.succeed(answer(new Response(null, { status: 404 })));
				}

				const behaviour = behaviours.shift();
				if (behaviour === "offline") return lost(request, "ECONNREFUSED", "connect");
				const arrived = recordOf(request, url, address);
				requests.push(arrived);
				const { operation, form, unreadable } = arrived;
				const acted =
					request.method === "POST" && url.search === "" && unreadable === undefined && isSingle(form)
						? act(operation, form)
						: Effect.succeed(refusal("invalid_request"));
				if (behaviour === undefined) return Effect.map(acted, answer);
				if (behaviour === "drop_answer") return Effect.andThen(acted, lost(request, "ECONNRESET", "read"));
				if (behaviour === "hang") return restore(Effect.never);
				if (behaviour === "refuse") return Effect.succeed(answer(refusal("invalid_client", 401)));
				if (behaviour === "html") {
					const page = new Response("<!doctype html><title>Sign in</title>", {
						headers: { "content-type": "text/html" },
					});
					return Effect.succeed(answer(page));
				}
				return Effect.succeed(answer(scripted(behaviour)));
			});
		const client = HttpClient.make((request, url) =>
			Effect.uninterruptibleMask((restore) => respond(request, url, restore)),
		);

		const authorize: TestAuthServer["authorize"] = (text) =>
			Effect.suspend(() => {
				const wrong = (what: string) => Effect.die(new Error(`TestAuthServer.authorize: ${what}`));
				if (!text.startsWith(`${AUTHORIZE}?`)) return wrong("the address is not this issuer's authorization endpoint");
				const query = new URL(text).searchParams;
				if (query.get("response_type") !== "code") return wrong("response_type is not code");
				if (query.get("code_challenge_method") !== "S256") return wrong("code_challenge_method is not S256");
				const clientId = query.get("client_id");
				const redirectUri = query.get("redirect_uri");
				const state = query.get("state");
				const challenge = query.get("code_challenge");
				if (!clientId) return wrong("client_id is missing");
				if (!redirectUri) return wrong("redirect_uri is missing");
				if (!state) return wrong("state is missing");
				if (!challenge) return wrong("code_challenge is missing");
				const code = `test-code-${codes.size + 1}`;
				const signIn: SignIn = { clientId, scope: query.get("scope"), over: false };
				codes.set(code, { signIn, redirectUri, challenge, used: false });
				return Effect.succeed({ code, state });
			});

		return new TestAuthServer({
			issuer: ISSUER,
			layer: Layer.succeed(HttpClient.HttpClient, client),
			authorize,
			requests: Effect.sync(() => [...requests]),
			next: (behaviour) =>
				Effect.sync(() => {
					// Throws here, where the test is wrong, and not in the request that would get it.
					if (typeof behaviour === "object") scripted(behaviour);
					behaviours.push(behaviour);
				}),
			signInEnded: Effect.sync(() => ended),
		});
	};
}
