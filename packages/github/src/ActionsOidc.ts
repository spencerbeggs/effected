import type * as JwksResolver from "@effected/jwt/JwksResolver";
import type * as JwtError from "@effected/jwt/JwtError";
import * as Oidc from "@effected/jwt/Oidc";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type { Signature } from "effect/crypto";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

/** The issuer of every GitHub Actions OIDC token on github.com. */
const ISSUER = "https://token.actions.githubusercontent.com";

/**
 * A numeric id as GitHub's OIDC tokens carry it: a string of decimal digits,
 * decoded to a safe integer. Anything else (an empty string, a sign, a
 * fraction, an exponent, surrounding space) does not decode.
 */
const IdFromString = Schema.String.check(Schema.isPattern(/^\d+$/)).pipe(
	Schema.decodeTo(Schema.Int, SchemaTransformation.numberFromString),
);

/**
 * A boolean as GitHub's OIDC tokens carry it: exactly the string `"true"` or
 * `"false"`. Anything else (`"1"`, `"True"`, an empty string, a JSON boolean)
 * does not decode.
 */
const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
	Schema.decodeTo(
		Schema.Boolean,
		SchemaTransformation.transform({
			decode: (wire) => wire === "true",
			encode: (value) => (value ? "true" : "false"),
		}),
	),
);

/**
 * The claims of a verified GitHub Actions OIDC token.
 *
 * @remarks
 * Field names are camelCase; the token carries them in snake_case
 * (`repository_id`, `job_workflow_ref`, ...), and {@link ActionsOidc.verify}
 * maps between the two. GitHub sends the numeric ids (`repository_id`,
 * `repository_owner_id`, `run_id`, `run_attempt`, `actor_id`) as strings;
 * they decode to numbers here, and a non-numeric one fails verification as
 * `claims`.
 *
 * Claims GitHub adds that are not modelled here are dropped on decode.
 *
 * To decode a payload as it arrives in the token (snake_case keys, string
 * ids), use {@link ActionsOidcClaimsFromWire}; this class itself decodes the
 * camelCase form.
 *
 * @public
 */
export class ActionsOidcClaims extends Schema.Class<ActionsOidcClaims>("ActionsOidcClaims")({
	/** The issuer: always {@link ActionsOidc.issuer} once verified. */
	iss: Schema.String,
	/** The subject, e.g. `repo:octo-org/octo-repo:ref:refs/heads/main`. */
	sub: Schema.String,
	/** The audience or audiences the token was minted for. */
	aud: Schema.Union([Schema.String, Schema.Array(Schema.String)]),
	/** Expiry, in seconds since the epoch. */
	exp: Schema.Number,
	/** Issued at, in seconds since the epoch. */
	iat: Schema.Number,
	/** Not before, in seconds since the epoch. */
	nbf: Schema.optionalKey(Schema.Number),
	/** The token's unique id. */
	jti: Schema.optionalKey(Schema.String),
	/** The repository, `owner/name`. */
	repository: Schema.String,
	/** The repository's numeric id (wire key `repository_id`). */
	repositoryId: IdFromString,
	/** The repository owner's login (wire key `repository_owner`). */
	repositoryOwner: Schema.String,
	/** The repository owner's numeric id (wire key `repository_owner_id`). */
	repositoryOwnerId: IdFromString,
	/** The workflow run's id (wire key `run_id`). */
	runId: IdFromString,
	/** The run attempt, from 1 (wire key `run_attempt`). */
	runAttempt: IdFromString,
	/** The calling workflow's ref, e.g. `octo-org/octo-repo/.github/workflows/ci.yml@refs/heads/main` (wire key `workflow_ref`). */
	workflowRef: Schema.String,
	/** The ref of the workflow file the job runs, which differs from `workflowRef` for a reusable workflow (wire key `job_workflow_ref`). */
	jobWorkflowRef: Schema.String,
	/** The git ref the run is for. */
	ref: Schema.String,
	/**
	 * Whether `ref` is protected (wire key `ref_protected`): a protected
	 * branch, or a tag under a ruleset or tag protection. The token carries it
	 * as the string `"true"` or `"false"`; anything else fails verification as
	 * `claims`. Gate a privileged action, such as writing a build cache other
	 * runs restore from, on this rather than on the ref's name.
	 */
	refProtected: BooleanFromString,
	/** The kind of `ref`, `branch` or `tag` (wire key `ref_type`). */
	refType: Schema.Literals(["branch", "tag"]),
	/** A pull request's base ref; an empty string outside pull request events (wire key `base_ref`). */
	baseRef: Schema.String,
	/** A pull request's head ref; an empty string outside pull request events (wire key `head_ref`). */
	headRef: Schema.String,
	/** The commit SHA the run is for. */
	sha: Schema.String,
	/** The event that triggered the run, e.g. `push` (wire key `event_name`). */
	eventName: Schema.String,
	/** The login of the user who triggered the run. */
	actor: Schema.String,
	/** That user's numeric id (wire key `actor_id`). */
	actorId: IdFromString,
	/** The deployment environment, when the job names one. */
	environment: Schema.optionalKey(Schema.String),
	/** `github-hosted` or `self-hosted` (wire key `runner_environment`). */
	runnerEnvironment: Schema.String,
}) {}

/**
 * {@link ActionsOidcClaims} as the claims arrive in the token: snake_case
 * keys and string ids, decoding to the class and encoding back to the wire.
 *
 * @remarks
 * The codec {@link ActionsOidc.verify} decodes a verified payload with.
 * Exported for reading a token this process already trusts, such as one the
 * runner's own token service just issued, and for building one: encoding an
 * instance yields the exact payload GitHub would sign.
 *
 * @example
 * ```ts
 * import { ActionsOidcClaimsFromWire } from "@effected/github";
 * import * as Oidc from "@effected/jwt/Oidc";
 *
 * // Unverified: only for a token handed over by a trusted runtime.
 * const read = (token: string) => Oidc.decodeUnverified(token, ActionsOidcClaimsFromWire);
 * ```
 *
 * @public
 */
export const ActionsOidcClaimsFromWire = ActionsOidcClaims.pipe(
	Schema.encodeKeys({
		repositoryId: "repository_id",
		repositoryOwner: "repository_owner",
		repositoryOwnerId: "repository_owner_id",
		runId: "run_id",
		runAttempt: "run_attempt",
		workflowRef: "workflow_ref",
		jobWorkflowRef: "job_workflow_ref",
		refProtected: "ref_protected",
		refType: "ref_type",
		baseRef: "base_ref",
		headRef: "head_ref",
		eventName: "event_name",
		actorId: "actor_id",
		runnerEnvironment: "runner_environment",
	}),
);

/**
 * Options for {@link ActionsOidc.verify}.
 *
 * @public
 */
export interface ActionsOidcVerifyOptions {
	/**
	 * The audience the token must have been minted for: what the workflow
	 * passed to `core.getIDToken(audience)`. Required and non-empty, because
	 * GitHub's one JWKS signs tokens for every relying party; without an
	 * audience check, any workflow's token for any service would verify.
	 */
	readonly audience: string;
	/** Allowed clock skew for `exp`, `nbf` and `iat`; 60 seconds by default. */
	readonly clockTolerance?: Duration.Input | undefined;
}

// `Oidc.verify` refuses an empty audience before reading the token, and looks
// the key up for the Actions issuer, never for the token's own `iss`.
const verify = Effect.fn("effected.github.ActionsOidc.verify")(function* (
	token: string,
	options: ActionsOidcVerifyOptions,
) {
	return yield* Oidc.verify(token, {
		issuer: ISSUER,
		audience: options.audience,
		claims: ActionsOidcClaimsFromWire,
		clockTolerance: options.clockTolerance,
	});
}, SpanSeal.seal);

const testClaims = (overrides: Readonly<Record<string, unknown>> = {}): Record<string, unknown> => ({
	iss: ISSUER,
	sub: "repo:octo-org/octo-repo:ref:refs/heads/main",
	aud: "https://github.com/octo-org",
	repository: "octo-org/octo-repo",
	repository_id: "123456789",
	repository_owner: "octo-org",
	repository_owner_id: "987654",
	run_id: "4242424242",
	run_attempt: "1",
	workflow_ref: "octo-org/octo-repo/.github/workflows/ci.yml@refs/heads/main",
	job_workflow_ref: "octo-org/octo-repo/.github/workflows/ci.yml@refs/heads/main",
	ref: "refs/heads/main",
	ref_protected: "true",
	ref_type: "branch",
	base_ref: "",
	head_ref: "",
	sha: "0123456789abcdef0123456789abcdef01234567",
	event_name: "push",
	actor: "octocat",
	actor_id: "583231",
	runner_environment: "github-hosted",
	...overrides,
});

/**
 * Verify GitHub Actions OIDC tokens: a workflow proving to your service which
 * repository, workflow and run it is.
 *
 * @remarks
 * {@link ActionsOidc.verify} is `@effected/jwt`'s `Oidc.verify` pinned to the
 * Actions issuer: it checks the signature against GitHub's published JWKS
 * (through `@effected/jwt`'s `JwksResolver`, which caches it; the signature
 * itself runs on core `effect/jose` and needs core's `Signature` service), then `iss`,
 * `aud`, `exp`, `nbf` and `iat`, then decodes the payload into
 * {@link ActionsOidcClaims}. Every failure is a `JwtError`; route on its
 * `reason` (`wrongAudience`, `expired`, `claims`, ...), never on its message.
 *
 * Authorizing the caller is still yours: a verified token proves who is
 * calling, not that they may. Pin the **immutable ids**, `repositoryId` or
 * `repositoryOwnerId`, together with `jobWorkflowRef` (or `workflowRef`),
 * never the `repository` or `repositoryOwner` name alone: a deleted
 * repository's or account's name can be registered again by someone else,
 * whose workflows then mint tokens carrying the old name.
 *
 * Only the github.com issuer is accepted. A GitHub Enterprise Cloud
 * enterprise's unique issuer (`https://token.actions.githubusercontent.com/<enterprise>`)
 * and a GitHub Enterprise Server issuer (`https://<host>/_services/token`)
 * are refused as `wrongIssuer`.
 *
 * This module does not reach the REST transport: a service that only verifies tokens
 * links `@effected/jwt` and `@effected/telemetry` and
 * nothing else from this package.
 *
 * @example
 * ```ts
 * import { ActionsOidc } from "@effected/github";
 * import * as JwksResolver from "@effected/jwt/JwksResolver";
 * import { Data, Effect, Layer } from "effect";
 * import { SecureRandom, Signature } from "effect/crypto";
 *
 * class Forbidden extends Data.TaggedError("Forbidden")<{ readonly repositoryId: number }> {}
 *
 * // Pinned by id, which survives a rename and cannot be re-registered.
 * const ALLOWED_REPOSITORY_ID = 123456789;
 * const ALLOWED_WORKFLOW = "octo-org/octo-repo/.github/workflows/deploy.yml@refs/heads/main";
 *
 * const authorize = (bearer: string) =>
 *   Effect.gen(function* () {
 *     const claims = yield* ActionsOidc.verify(bearer, { audience: "https://my-service.example" });
 *     if (claims.repositoryId !== ALLOWED_REPOSITORY_ID || claims.jobWorkflowRef !== ALLOWED_WORKFLOW) {
 *       return yield* new Forbidden({ repositoryId: claims.repositoryId });
 *     }
 *     return claims;
 *   });
 *
 * // JwksResolver.layer needs an HttpClient and a JwksStore, provided once at the edge.
 * const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
 * export const program = authorize("eyJ...").pipe(Effect.provide(Layer.merge(JwksResolver.layer, CryptoLive)));
 * ```
 *
 * @public
 */
export class ActionsOidc {
	private constructor() {}

	/** The Actions OIDC issuer, `https://token.actions.githubusercontent.com`. */
	static readonly issuer: "https://token.actions.githubusercontent.com" = ISSUER;

	/** Verify a runner-issued OIDC token: signature against GitHub's JWKS, iss, aud, exp/nbf, then typed claims; requires `JwksResolver` and core `Signature`. */
	static readonly verify: (
		token: string,
		options: ActionsOidcVerifyOptions,
	) => Effect.Effect<ActionsOidcClaims, JwtError.JwtError, JwksResolver.JwksResolver | Signature.Signature> = verify;

	/**
	 * A valid claims payload for tests, overridable field by field.
	 *
	 * @remarks
	 * Wire-shaped (snake_case keys, string ids) and complete except for the
	 * time claims `iat` and `exp`, which depend on the clock: a signer stamps
	 * them, as `TestIssuer.sign` from `@effected/jwt/testing` does. `iss` is
	 * {@link ActionsOidc.issuer}; `aud` is a placeholder to override with the
	 * audience under test.
	 */
	static readonly testClaims: (overrides?: Readonly<Record<string, unknown>>) => Record<string, unknown> = testClaims;
}
