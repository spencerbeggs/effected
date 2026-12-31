import * as HttpRedaction from "@effected/crypto/HttpRedaction";
import { ActionsOidcClaims, ActionsOidcClaimsFromWire } from "@effected/github";
import * as Oidc from "@effected/jwt/Oidc";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Base64Url from "effect/encoding/Base64Url";
import { HttpClient, HttpClientRequest } from "effect/http";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { ActionOutputs } from "./ActionOutputs.js";
import { outboundClient } from "./internal/outbound.js";
import { unstubbed } from "./internal/unstubbed.js";
import { Secret } from "./Secret.js";

/**
 * An {@link (OidcTokenError:type)} whose token service answered with a status
 * outside 2xx: `reason` is `refused` and `status` is always set.
 *
 * @remarks
 * Its `_tag` is `OidcTokenError`, shared with {@link OidcTokenFailedError}, so
 * `Effect.catchTag("OidcTokenError", …)` catches both and a `switch` on
 * `reason` tells them apart. Build one with this class, or through the
 * {@link (OidcTokenError:variable)} constructor with `reason: "refused"`.
 *
 * @public
 */
export class OidcTokenRefusedError extends Schema.TaggedError<OidcTokenRefusedError>("OidcTokenRefusedError")(
	"OidcTokenError",
	{
		/** Always `refused`: see {@link OidcTokenFailedError.reason} for the others. */
		reason: Schema.Literal("refused"),
		/**
		 * The HTTP status the token service answered with: a 5xx or 429 is worth
		 * retrying, any other 4xx is not (`OidcTokenError.isTransient`).
		 */
		status: Schema.Number,
		/** What was wrong, in one line. */
		detail: Schema.optionalKey(Schema.String),
		/** The underlying failure, preserved structurally. */
		cause: Schema.optionalKey(Schema.Defect()),
	},
) {
	override get message(): string {
		return `The OIDC token service refused the request with status ${this.status}`;
	}
}

/**
 * An {@link (OidcTokenError:type)} for every reason but `refused`: the token was not
 * issued, or was issued and could not be read.
 *
 * @remarks
 * Its `_tag` is `OidcTokenError`, shared with {@link OidcTokenRefusedError}.
 * Its `status` is always `undefined`, because no reason it holds has one.
 *
 * @public
 */
export class OidcTokenFailedError extends Schema.TaggedError<OidcTokenFailedError>("OidcTokenFailedError")(
	"OidcTokenError",
	{
		/**
		 * `unavailable` — the runner did not publish the token-service variables,
		 * which almost always means the workflow is missing `permissions: id-token:
		 * write`. `unreachable` — the request got no answer: the token service
		 * could not be reached, or the connection failed (`cause` says how).
		 * `malformedResponse` — it answered 2xx with something that is not a token
		 * envelope. `malformedToken` — the token is not a decodable JWT.
		 * `missingClaims` — it decoded, but without the claims a provenance
		 * statement needs. The sixth reason, `refused`, is
		 * {@link OidcTokenRefusedError}.
		 */
		reason: Schema.Literals(["unavailable", "unreachable", "malformedResponse", "malformedToken", "missingClaims"]),
		/** What was wrong, in one line. */
		detail: Schema.optionalKey(Schema.String),
		/** The underlying failure, preserved structurally. */
		cause: Schema.optionalKey(Schema.Defect()),
	},
) {
	/**
	 * Never set: only {@link OidcTokenRefusedError} has a status. Declared so
	 * that `error.status` reads, as `number | undefined`, on an
	 * {@link (OidcTokenError:type)} not yet narrowed by `reason`.
	 */
	declare readonly status?: undefined;

	override get message(): string {
		switch (this.reason) {
			case "unavailable":
				return "The runner published no OIDC token service; the workflow needs `permissions: id-token: write`";
			case "unreachable":
				return "The OIDC token service could not be reached";
			case "malformedResponse":
				return "The OIDC token service answered with an unexpected shape";
			case "malformedToken":
				return `The OIDC token is not a decodable JWT${this.detail === undefined ? "" : `: ${this.detail}`}`;
			default:
				return "The OIDC token is missing claims a provenance statement needs";
		}
	}
}

/**
 * Raised when an OIDC token cannot be issued or read: a union on `reason`,
 * whose `refused` member always carries `status`.
 *
 * @remarks
 * Both members share the `_tag` `OidcTokenError`. A `switch` over `reason`
 * with no `default` is exhaustive, and its `refused` arm reads `status` as a
 * `number`; a reason added upstream then fails to compile there instead of
 * falling through.
 *
 * @example
 * ```ts
 * import type { OidcTokenError } from "@effected/github-actions";
 *
 * const describe = (error: OidcTokenError): string => {
 *   switch (error.reason) {
 *     case "refused":
 *       return `refused ${error.status}`;
 *     case "unavailable":
 *     case "unreachable":
 *     case "malformedResponse":
 *     case "malformedToken":
 *     case "missingClaims":
 *       return error.reason;
 *   }
 * };
 * ```
 *
 * @public
 */
export type OidcTokenError = OidcTokenRefusedError | OidcTokenFailedError;

/**
 * The value side of {@link (OidcTokenError:type)}: a constructor that builds the
 * member its `reason` names, an `instanceof` test for either member, and the
 * kit's retry classification.
 *
 * @public
 */
export interface OidcTokenErrorConstructor {
	/** Build an {@link OidcTokenRefusedError}: `refused` requires `status`. */
	new (props: ConstructorParameters<typeof OidcTokenRefusedError>[0]): OidcTokenRefusedError;
	/** Build an {@link OidcTokenFailedError}, for every reason but `refused`. */
	new (props: ConstructorParameters<typeof OidcTokenFailedError>[0]): OidcTokenFailedError;
	/** True for an instance of either member. */
	[Symbol.hasInstance](value: unknown): value is OidcTokenError;
	/**
	 * Whether another attempt could succeed: `unreachable` (no answer), or
	 * `refused` with a 429 or a 5xx. Every other reason, a refusal with any
	 * other 4xx included, is permanent.
	 *
	 * @remarks
	 * The kit's one definition of a transient token failure; the issuer itself
	 * does not retry, so a caller that does reads this rather than restating
	 * the statuses.
	 */
	readonly isTransient: (error: OidcTokenError) => boolean;
	/**
	 * Whether an HTTP status is worth another attempt: a 429, or any status of
	 * 500 or more. It is the status rule
	 * {@link OidcTokenErrorConstructor.isTransient} applies to a `refused`.
	 *
	 * @remarks
	 * Exported so a caller classifying another service's responses the same
	 * way reads one definition. It is not the set core's
	 * `HttpClient.retryTransient` retries by default (`isTransientResponse`:
	 * 408, 429, 500, 502, 503 and 504): this one retries every 5xx, 501
	 * included, and never a 408.
	 */
	readonly isTransientStatus: (status: number) => boolean;
	/**
	 * The schema of the union: both members, told apart by `reason`.
	 *
	 * @remarks
	 * For a consumer that carries an {@link (OidcTokenError:type)} inside a
	 * schema of its own, such as an RPC failure or a journal entry, so it does
	 * not restate the members. Decoding rejects a `refused` with no `status`,
	 * and a `status` on any other reason is dropped, as on its class.
	 */
	readonly schema: Schema.Union<readonly [typeof OidcTokenRefusedError, typeof OidcTokenFailedError]>;
}

/**
 * Raised when an OIDC token cannot be issued or read. Called with `new`, it
 * builds the member its `reason` names, and `instanceof` holds for both
 * members. See {@link OidcTokenErrorConstructor}.
 *
 * @public
 */
// A function called with `new` that returns an object yields that object, which is how one constructor builds either
// class. TypeScript cannot type a plain function as having construct signatures, hence the one cast below.
export const OidcTokenError: OidcTokenErrorConstructor = Object.defineProperties(
	function OidcTokenError(
		props:
			| ConstructorParameters<typeof OidcTokenRefusedError>[0]
			| ConstructorParameters<typeof OidcTokenFailedError>[0],
	): OidcTokenError {
		return props.reason === "refused" ? new OidcTokenRefusedError(props) : new OidcTokenFailedError(props);
	},
	{
		[Symbol.hasInstance]: {
			value: (value: unknown): boolean =>
				value instanceof OidcTokenRefusedError || value instanceof OidcTokenFailedError,
		},
		isTransient: {
			value: (error: OidcTokenError): boolean =>
				error.reason === "unreachable" ||
				(error.reason === "refused" && OidcTokenError.isTransientStatus(error.status)),
			enumerable: true,
		},
		isTransientStatus: {
			value: (status: number): boolean => status === 429 || status >= 500,
			enumerable: true,
		},
		schema: {
			value: Schema.Union([OidcTokenRefusedError, OidcTokenFailedError]),
			enumerable: true,
		},
	},
) as unknown as OidcTokenErrorConstructor;

/** The token envelope the runner's token service answers with. */
const TokenEnvelope = Schema.Struct({
	value: Schema.String,
	count: Schema.optionalKey(Schema.Number),
});

const REQUEST_TOKEN = "ACTIONS_ID_TOKEN_REQUEST_TOKEN";
const REQUEST_URL = "ACTIONS_ID_TOKEN_REQUEST_URL";

/**
 * Read the claims out of a JWT **without verifying its signature**.
 *
 * @remarks
 * The absence of verification is deliberate and is documented on
 * {@link OidcTokenIssuerShape.claims}; do not "fix" it here.
 */
const readClaims = (token: string): Effect.Effect<ActionsOidcClaims, OidcTokenError> =>
	Oidc.decodeUnverified(token, ActionsOidcClaimsFromWire).pipe(
		Effect.mapError((error) =>
			// `claims` is the one reason that means the token decoded and its
			// payload did not; every other reason is a token that is not a JWS.
			error.reason === "claims"
				? new OidcTokenError({ reason: "missingClaims", cause: error.cause ?? error })
				: new OidcTokenError({ reason: "malformedToken", detail: error.detail, cause: error }),
		),
	);

/**
 * An **unsigned** JWT: `header.payload.unsigned`, each JSON segment
 * base64url-encoded. For test doubles only; the signature segment is a
 * placeholder, so the token fails any verifier.
 */
const unsignedJwt = (header: unknown, payload: unknown): string => {
	const segment = (value: unknown): string => Base64Url.encode(JSON.stringify(value));
	return `${segment(header)}.${segment(payload)}.unsigned`;
};

/**
 * The members of the {@link OidcTokenIssuer} service: request an ID `token`
 * and read its decoded `claims`, both failing with {@link (OidcTokenError:type)}.
 *
 * @public
 */
export interface OidcTokenIssuerShape {
	/**
	 * Request an ID token, optionally bound to an audience.
	 *
	 * @remarks
	 * Omitting the audience sends no `audience` parameter at all, matching
	 * `@actions/core.getIDToken` — the runner's default audience is not the empty
	 * string.
	 *
	 * **{@link OidcTokenIssuer.layer} masks the token at issuance.** Every token
	 * it fetches is registered with the runner's log filter (`Secret.mask`, one
	 * `::add-mask::`) before it is returned, so a consumer that declassifies and
	 * logs it, or serializes an error carrying it, prints a redaction rather
	 * than the JWT. Masking is the issuer's job because it is the one place
	 * every token passes; a consumer masking again is harmless.
	 *
	 * The mask line spells the token, so it protects only while the runner is
	 * parsing this step's stdout, and is itself the leak once it is not. Two
	 * cases: a **detached worker**, whose stdout no runner parses (mint in the
	 * parent and compose `ActionOutputs.layerDetached` in the worker, under
	 * which the mask is a no-op), and an action that **lets other processes
	 * write to its stdout**, where a child printing `::stop-commands::<token>`
	 * and never resuming stops the runner parsing, and every later mask line
	 * prints a token in clear. The second is
	 * {@link OidcTokenIssuer.layerUnmasked}'s case. The doubles mask nothing:
	 * they issue no real token.
	 */
	readonly token: (audience?: string) => Effect.Effect<Redacted.Redacted<string>, OidcTokenError>;
	/**
	 * The token's claims, decoded into `@effected/github`'s `ActionsOidcClaims`,
	 * the same class `ActionsOidc.verify` returns.
	 *
	 * @remarks
	 * **The signature is deliberately not verified**, for three reasons that are
	 * recorded so nobody "fixes" it:
	 *
	 * 1. The token comes from the runner's own token-service endpoint over TLS.
	 *    The transport is the trust boundary, and the process asking for the
	 *    token is the process that received it.
	 * 2. The claims populate a provenance predicate, not a trust decision.
	 *    Nothing branches on them for authorization; they are recorded as
	 *    attested facts about the workflow that ran.
	 * 3. Verifying would need a JWKS fetch, which turns a decode into a network
	 *    call — untestable without a fixture server, and dependent on GitHub's
	 *    key endpoint being reachable at attestation time.
	 *
	 * A consumer that needs a *verified* token needs a different operation with a
	 * different name and a different error channel, not an option on this one.
	 *
	 * Claims are on the surface rather than left to the call site because that is
	 * what makes the provenance path reachable in a test: a double built with
	 * {@link OidcTokenIssuer.layerFor} answers with real, decodable claims, so
	 * a test cannot silently skip the path under test because the double
	 * returned a token that is not a JWT.
	 *
	 * The token this fetches to decode is masked too, exactly as
	 * {@link OidcTokenIssuerShape.token}'s is, though it never leaves: the raw
	 * JWT exists in this process for the decode, and a decode failure's cause can
	 * carry what it failed on, so the mask costs one command and closes that
	 * path. There is one mask site, where the token is issued, for both members,
	 * and {@link OidcTokenIssuer.layerUnmasked} masks neither.
	 */
	readonly claims: (audience?: string) => Effect.Effect<ActionsOidcClaims, OidcTokenError>;
}

/**
 * Keeps the raw JWT out of the span that issues it: the span ends with a stand-in, and the caller still receives the
 * token. A span ends with what its effect answers, and a tracer can read it. Each failure passes as
 * it is: none holds the token, since every kept cause goes through `HttpRedaction.cause`, which also drops the piece of
 * a body that `JSON.parse` quotes.
 */
const veiled = SpanVeil.veil((error) => error);

/**
 * The live issuer, registering every token it is issued through `mask` before anything else sees it.
 *
 * @remarks
 * `mask` is the masking layer's `Secret.mask` over the `ActionOutputs` it was built with, or nothing at all for the
 * unmasked layer, which is why `ActionOutputs` is not a requirement here.
 */
const make = (mask: (token: Redacted.Redacted<string>) => Effect.Effect<void>) =>
	Effect.gen(function* () {
		const env = yield* ActionEnvironment;
		// Counted in the outbound HTTP family, and sending no trace context to a third party (see `outboundClient`).
		const http = outboundClient(yield* HttpClient.HttpClient);

		const required = (name: string): Effect.Effect<string, OidcTokenError> =>
			env.get(name).pipe(Effect.mapError(() => new OidcTokenError({ reason: "unavailable", detail: name })));

		/**
		 * The raw JWT, masked, before it is wrapped.
		 *
		 * @remarks
		 * `claims` reads this rather than unwrapping what `token` returns, so
		 * `Redacted.value` does not appear in this module at all — the package's
		 * declassification invariant is that `Secret.ts` is the only place a secret
		 * becomes a string, and a wrap-then-immediately-unwrap here would be a
		 * genuine exception to it rather than a cosmetic one.
		 *
		 * This is the one place every issued token passes, so it is where the token
		 * is registered with the runner's log filter: `token` and `claims` both get
		 * it, once per token, before anything downstream can decode, fail on or
		 * declassify it.
		 */
		const issueInSpan = Effect.fn("effected.github_actions.OidcTokenIssuer.token")(function* (
			audience: string | undefined,
		) {
			const bearer = yield* required(REQUEST_TOKEN);
			const base = yield* required(REQUEST_URL);
			// The runner's URL already carries a query string, so the audience is
			// appended with `&` rather than `?`.
			const url = audience === undefined ? base : `${base}&audience=${encodeURIComponent(audience)}`;

			const response = yield* http
				.execute(HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(bearer), HttpClientRequest.acceptJson))
				// Every kept cause is redacted: core's error holds the live request,
				// the runner's request token included, as a readable field.
				.pipe(
					// Core's client span ends with the response, whose text is the token, and with the request that carries
					// the runner's own token. So it is not recorded, and this method's span is what times the request.
					Effect.withTracerEnabled(false),
					Effect.mapError((cause) => new OidcTokenError({ reason: "unreachable", cause: HttpRedaction.cause(cause) })),
				);

			if (response.status < 200 || response.status >= 300) {
				return yield* Effect.fail(new OidcTokenError({ reason: "refused", status: response.status }));
			}

			const envelope = yield* HttpClientResponse.schemaBodyJson(TokenEnvelope)(response).pipe(
				Effect.mapError(
					(cause) => new OidcTokenError({ reason: "malformedResponse", cause: HttpRedaction.cause(cause) }),
				),
			);
			yield* mask(Redacted.make(envelope.value));
			return envelope.value;
		}, veiled);
		const issue = (audience?: string) => SpanVeil.unveil(issueInSpan(audience));

		return {
			token: (audience?: string) => Effect.map(issue(audience), Redacted.make),
			claims: Effect.fn("effected.github_actions.OidcTokenIssuer.claims")(function* (audience?: string) {
				return yield* readClaims(yield* issue(audience));
			}, SpanSeal.seal),
		} satisfies OidcTokenIssuerShape;
	});

const dies = unstubbed("OidcTokenIssuer.makeTest");

/**
 * The claims {@link OidcTokenIssuer.recording} answers with when given none: a
 * plausible push to `main` of `acme/example`, its `aud` the audience the call
 * asked for (the repository owner's URL, as on the runner, for a call naming
 * none). For a test that asserts on the audience and on nothing in the token.
 */
const placeholderClaims = (audience: string | undefined): ActionsOidcClaims =>
	ActionsOidcClaims.make({
		iss: "https://token.actions.githubusercontent.com",
		sub: "repo:acme/example:ref:refs/heads/main",
		aud: audience ?? "https://github.com/acme",
		exp: 1_800_000_600,
		iat: 1_800_000_000,
		ref: "refs/heads/main",
		refProtected: true,
		refType: "branch",
		baseRef: "",
		headRef: "",
		sha: "0000000000000000000000000000000000000000",
		repository: "acme/example",
		eventName: "push",
		jobWorkflowRef: "acme/example/.github/workflows/release.yml@refs/heads/main",
		workflowRef: "acme/example/.github/workflows/release.yml@refs/heads/main",
		repositoryId: 1,
		repositoryOwner: "acme",
		repositoryOwnerId: 2,
		runnerEnvironment: "github-hosted",
		runId: 3,
		runAttempt: 1,
		actor: "octocat",
		actorId: 583231,
	});

/**
 * What {@link OidcTokenIssuer.recording} returns: the layer to provide and the
 * audiences it was asked for.
 *
 * @public
 */
export interface RecordingOidcTokenIssuer {
	/** The double. */
	readonly layer: Layer.Layer<OidcTokenIssuer>;
	/**
	 * A snapshot of the audience each `token` or `claims` call asked for, in
	 * order; `undefined` for a call that named none.
	 */
	readonly audiences: () => ReadonlyArray<string | undefined>;
}

/**
 * The runner's OIDC token service.
 *
 * @remarks
 * Lives here rather than with attestation because it reads
 * `ACTIONS_ID_TOKEN_REQUEST_TOKEN` and `ACTIONS_ID_TOKEN_REQUEST_URL`, which
 * exist only when a workflow declares `permissions: id-token: write` — that is
 * a fact about the runner, not about signing.
 *
 * @example
 * ```ts
 * import { OidcTokenIssuer } from "@effected/github-actions";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const issuer = yield* OidcTokenIssuer;
 *   const claims = yield* issuer.claims("sigstore");
 *   return claims.jobWorkflowRef;
 * });
 * ```
 *
 * @public
 */
export class OidcTokenIssuer extends Context.Service<OidcTokenIssuer, OidcTokenIssuerShape>()(
	"@effected/github-actions/OidcTokenIssuer",
) {
	/**
	 * The live issuer, requesting tokens from the runner's token service.
	 *
	 * @remarks
	 * Fails with {@link (OidcTokenError:type)} (`unavailable`) at use when the workflow
	 * lacks `permissions: id-token: write`.
	 *
	 * Requires {@link ActionOutputs} because every token it issues is masked
	 * through it at issuance (see {@link OidcTokenIssuerShape.token}). Under
	 * `ActionRuntime.layer` that is already at hand; a worker that composes
	 * `ActionOutputs.layerDetached` gets an issuer whose mask is the documented
	 * no-op, which is the right thing there and no substitute for minting in
	 * the parent.
	 *
	 * The mask line is a leak when the runner has stopped parsing this step's
	 * stdout, which an action that lets other processes write to its stdout
	 * cannot rule out: build {@link OidcTokenIssuer.layerUnmasked} there instead.
	 */
	static readonly layer: Layer.Layer<
		OidcTokenIssuer,
		never,
		ActionEnvironment | HttpClient.HttpClient | ActionOutputs
	> = Layer.effect(
		this,
		Effect.gen(function* () {
			const outputs = yield* ActionOutputs;
			return yield* make((token) => Secret.mask(token).pipe(Effect.provideService(ActionOutputs, outputs)));
		}),
	);

	/**
	 * The live issuer, never masking what it is issued: it writes no
	 * `::add-mask::` line.
	 *
	 * @remarks
	 * The safe choice for an action that **lets other processes write to its
	 * stdout**, such as one running a plan's commands with stdout inherited. A
	 * child that prints `::stop-commands::<token>` and exits without resuming
	 * stops the runner parsing workflow commands for the rest of the step, and
	 * from then on {@link OidcTokenIssuer.layer}'s mask line prints every token
	 * it issues in clear. A mask can only travel as a stdout command, so the
	 * choice is the caller's: this layer gives the runner nothing to redact.
	 *
	 * What is lost: **a token printed anywhere else in the step is no longer
	 * redacted by the runner.** It is still `Redacted`, so it renders as a
	 * redaction unless code declassifies it; keep it that way, and never log,
	 * echo or serialize its plaintext, because nothing downstream catches it.
	 *
	 * Only the issuer changes: the action's own `ActionOutputs`, and every
	 * `setSecret` through it, are untouched, so every other masking site still
	 * writes its line. `ActionsRegistryCredential.workload` is one: it masks
	 * the token it is handed whichever issuer minted it. Requires no
	 * `ActionOutputs`, as masking was its only use.
	 */
	static readonly layerUnmasked: Layer.Layer<OidcTokenIssuer, never, ActionEnvironment | HttpClient.HttpClient> =
		Layer.effect(
			this,
			make(() => Effect.void),
		);

	/**
	 * An **unsigned** JWT carrying these claims.
	 *
	 * @remarks
	 * For building test doubles, and nothing else: the signature segment is a
	 * placeholder, so this token would fail any verifier. It exists because a
	 * double returning a synthetic non-JWT would make the provenance path
	 * structurally unreachable in a test.
	 */
	static readonly unsignedTokenFor = (claims: ActionsOidcClaims): Redacted.Redacted<string> =>
		Redacted.make(unsignedJwt({ alg: "RS256", typ: "JWT" }, Schema.encodeSync(ActionsOidcClaimsFromWire)(claims)));

	/** A test double. Unstubbed members die rather than answering with a non-token. */
	static readonly makeTest = (overrides: Partial<OidcTokenIssuerShape> = {}): OidcTokenIssuerShape => ({
		token: () => dies("token"),
		claims: () => dies("claims"),
		...overrides,
	});

	/** {@link OidcTokenIssuer.makeTest} behind `Layer.succeed`. */
	static readonly layerTest = (overrides: Partial<OidcTokenIssuerShape> = {}): Layer.Layer<OidcTokenIssuer> =>
		Layer.succeed(OidcTokenIssuer, OidcTokenIssuer.makeTest(overrides));

	/**
	 * A double that answers with these claims, consistently on both members.
	 *
	 * @remarks
	 * `token()` returns a real decodable JWT built from the same claims
	 * `claims()` returns, so a consumer that decodes the token itself and a
	 * consumer that asks the service both see the same thing. A double whose two
	 * members can disagree is how a test proves a path works while production
	 * takes the other one.
	 */
	static readonly layerFor = (claims: ActionsOidcClaims): Layer.Layer<OidcTokenIssuer> =>
		Layer.succeed(OidcTokenIssuer, {
			token: () => Effect.succeed(OidcTokenIssuer.unsignedTokenFor(claims)),
			claims: () => Effect.succeed(claims),
		});

	/**
	 * A {@link OidcTokenIssuer.layerFor} double that also records the audience
	 * every call asked for.
	 *
	 * @remarks
	 * A sibling of `layerTest` rather than a recording `layerTest`, following
	 * `ActionOutputs.recording`: the doubles here are override-and-die, and a
	 * recorder is a different contract. The audience is the one input a token
	 * request carries, and a token minted for the wrong audience is refused by
	 * the party it was meant for — so "which audience did this ask for" is
	 * worth an assertion rather than an assumption.
	 *
	 * Each call returns a fresh journal and a fresh layer: bind the result to a
	 * `const` and provide its `layer` once.
	 *
	 * `claims` is optional. Without it the double answers with placeholder
	 * claims for a push to `main` of `acme/example`, whose `aud` is the
	 * audience each call asked for (the owner's URL for a call naming none), so
	 * a test that only checks the audience needs no `@effected/github` import.
	 * Pass claims whenever the code under test reads them.
	 *
	 * @example
	 * ```ts
	 * import type { ActionsOidcClaims } from "@effected/github";
	 * import { OidcTokenIssuer } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 *
	 * declare const claims: ActionsOidcClaims;
	 * const recorder = OidcTokenIssuer.recording(claims); // or recording() when the claims do not matter
	 * const program = Effect.gen(function* () {
	 *   const issuer = yield* OidcTokenIssuer;
	 *   yield* issuer.token("https://registry.example");
	 *   return recorder.audiences();
	 * });
	 * Effect.runPromise(Effect.provide(program, recorder.layer)).then(console.log);
	 * // => ["https://registry.example"]
	 * ```
	 */
	static readonly recording = (claims?: ActionsOidcClaims): RecordingOidcTokenIssuer => {
		const audiences: Array<string | undefined> = [];
		const record = (audience: string | undefined): Effect.Effect<void> =>
			Effect.sync(() => {
				audiences.push(audience);
			});
		const layer = Layer.succeed(OidcTokenIssuer, {
			token: (audience) =>
				Effect.as(record(audience), OidcTokenIssuer.unsignedTokenFor(claims ?? placeholderClaims(audience))),
			claims: (audience) => Effect.as(record(audience), claims ?? placeholderClaims(audience)),
		});
		return { layer, audiences: () => audiences.slice() };
	};
}
