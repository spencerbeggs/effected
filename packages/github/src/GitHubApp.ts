import * as Jwt from "@effected/jwt/Jwt";
import * as JwtKey from "@effected/jwt/JwtKey";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import { Signature } from "effect/crypto";
import * as DateTime from "effect/DateTime";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import type { GitHubClientShape } from "./GitHubClient.js";
import { GitHubClient } from "./GitHubClient.js";
import { GitHubError } from "./GitHubError.js";
import { GitHubGraphQLError } from "./GraphQL.js";
import { InstallationTokenStore } from "./InstallationTokenStore.js";
import { makeClientShape, resolveApiVersion } from "./internal/clientShape.js";
import type { Download } from "./internal/downloads.js";
import { downloadOf, withDownload } from "./internal/downloads.js";
import { numericId } from "./internal/ids.js";
import { SingleAttempt } from "./internal/singleAttempt.js";
import { Attr } from "./internal/telemetry.js";
import type { TokenScopeBody } from "./internal/tokenScope.js";
import { canonicalScope, isId, scopeBody, storeKey } from "./internal/tokenScope.js";
import { unstubbed } from "./internal/unstubbed.js";
import type { UploadChannel } from "./internal/uploads.js";
import { uploadChannelOf, withUploadChannel } from "./internal/uploads.js";
import type { RetryPolicy } from "./Resilience.js";
import type * as Rest from "./Rest.js";
import type { PermissionLevel } from "./TokenPermissions.js";

/**
 * A GitHub App call failed.
 *
 * @remarks
 * Distinct from `GitHubError` because "I could not obtain credentials" and "the
 * API call failed" are different problems with different fixes: the first is a
 * misconfigured app, a wrong private key or a missing installation; the second
 * is the request that used the credentials.
 *
 * @public
 */
export class GitHubAppError extends Schema.TaggedError<GitHubAppError>()("GitHubAppError", {
	/**
	 * Which step failed.
	 *
	 * @remarks
	 * `"permission"` is a token request that asked for a permission the installation lacks, or has at a lower level,
	 * such as `write` where it has `read`. Someone who administers the account has to accept the permission, or the
	 * request has to ask for less; a retry does not help. GitHub documents no code for this, only a 422, so the kind
	 * rests on the wording of GitHub's message. If GitHub words it another way, the kind is `"token"`, as it is for
	 * every other refused token request, one for a repository the installation cannot reach included.
	 */
	kind: Schema.Literals(["jwt", "token", "permission", "revoke", "identity", "installation"]),
	/** Human-readable cause. */
	reason: Schema.String,
	/**
	 * GitHub's HTTP status, when GitHub answered with a failure.
	 *
	 * @remarks
	 * Absent when no such answer exists: the request was refused before it was sent, signing failed, GitHub could not
	 * be reached, or GitHub answered with a success that this package could not use.
	 */
	status: Schema.optionalKey(Schema.Int),
	/** The underlying failure, when there is one. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		return `GitHub App ${this.kind} failed: ${this.reason}`;
	}

	/** @internal */
	static of(kind: GitHubAppError["kind"], reason: string, cause?: unknown): GitHubAppError {
		return new GitHubAppError({
			kind,
			reason,
			...(cause instanceof GitHubError && cause.status !== undefined ? { status: cause.status } : {}),
			...(cause !== undefined ? { cause } : {}),
		});
	}
}

/**
 * The credentials that identify a GitHub App.
 *
 * @remarks
 * `appId` accepts either the client id or the numeric app id: GitHub accepts
 * both as the JWT issuer and recommends the client id. A program that holds
 * only a client id passes it here; there is no separate field.
 *
 * @public
 */
export interface AppCredentials {
	/** The client id (`Iv…`) or the numeric app id, as a string. Sent as the App JWT's issuer. */
	readonly appId: string;
	/**
	 * The app's private key, in PEM.
	 *
	 * @remarks
	 * Both PKCS#1 (`-----BEGIN RSA PRIVATE KEY-----`, which is what github.com
	 * hands you) and PKCS#8 (`-----BEGIN PRIVATE KEY-----`) are accepted on every
	 * runtime with WebCrypto, Node and workerd alike: a PKCS#1 key is wrapped to
	 * PKCS#8 in-process, so no conversion step is needed. Newlines may also
	 * arrive escaped as the two characters backslash and `n`, the one-line form
	 * an environment variable carries. The key must be RSA of at least 2048
	 * bits; anything else fails with a `kind: "jwt"` error.
	 */
	readonly privateKey: Redacted.Redacted<string>;
}

/**
 * What to mint an installation token for.
 *
 * @remarks
 * A request is copied, its lists and its permissions included, each time a call that takes it runs, and
 * {@link GitHubApp.clientLayer} copies it when the layer builds. A later change to the object reaches the next run,
 * never one under way and never a client's rotation.
 *
 * @public
 */
export interface TokenRequest extends AppCredentials {
	/**
	 * The installation. Discovered from `owner` when omitted. An id that is not a positive safe integer is refused
	 * with a `GitHubAppError` of kind `"token"`, before anything is sent.
	 */
	readonly installationId?: number | undefined;
	/**
	 * The account whose installation to use, when `installationId` is omitted.
	 *
	 * @remarks
	 * Discovery costs a JWT mint plus a paginated walk of `GET /app/installations`,
	 * so supplying `installationId` is strictly cheaper. When both are omitted and
	 * the app has exactly one installation, that one is used; with several, the
	 * failure names them.
	 */
	readonly owner?: string | undefined;
	/**
	 * Narrows the token to these permissions, by GitHub's name for each, such as `contents` or `pull_requests`.
	 * Omitted, the token has every permission of the installation.
	 *
	 * @remarks
	 * A permission the installation lacks, or has at a lower level, fails with a `GitHubAppError` of kind `"permission"`. An empty
	 * map is refused with kind `"token"`, before anything is sent. GitHub adds `metadata: read` by itself;
	 * the `permissions` of {@link InstallationToken} are what it granted.
	 */
	readonly permissions?: Readonly<Record<string, PermissionLevel>> | undefined;
	/**
	 * Narrows the token to these repositories, by name without the owner. Omitted together with `repositoryIds`,
	 * the token reaches every repository of the installation.
	 *
	 * @remarks
	 * An empty list, an empty name, and names together with `repositoryIds`, are refused with a `GitHubAppError` of
	 * kind `"token"`, before anything is sent.
	 */
	readonly repositories?: ReadonlyArray<string> | undefined;
	/**
	 * Narrows the token to these repositories, by id. The rules of `repositories` apply, and an id that is not a
	 * positive safe integer is refused in the same way.
	 */
	readonly repositoryIds?: ReadonlyArray<number> | undefined;
}

/**
 * What to fetch a cached installation token for.
 *
 * @public
 */
export interface CachedTokenRequest extends TokenRequest {
	/**
	 * The installation. Required here: discovering it on every request would
	 * cost a JWT mint and a paginated walk, which defeats the cache.
	 */
	readonly installationId: number;
	/**
	 * How long before its expiry a stored token stops being served. Defaults to
	 * five minutes; must be finite and not negative.
	 *
	 * @remarks
	 * A served token has at least `margin` left to live unless GitHub issued it
	 * with less than that, in which case it is returned once and not stored.
	 * GitHub issues installation tokens for an hour, so a margin of an hour or
	 * more guarantees that case: every call mints and nothing is cached.
	 */
	readonly margin?: Duration.Input | undefined;
}

/**
 * An installation token from {@link GitHubApp.cachedToken}, and where it came
 * from.
 *
 * @public
 */
export interface CachedToken {
	/** The token. */
	readonly token: InstallationToken;
	/**
	 * `"cached"` when it was read from the store, `"minted"` when GitHub
	 * issued it to this call just now, `"joined"` when this call missed the
	 * store but another call in the same process was already minting for the
	 * same installation and scope, and this one took that token instead of
	 * minting its own.
	 *
	 * @remarks
	 * A `"joined"` token is as fresh as a `"minted"` one; the label exists so
	 * a caller counting mints against GitHub can tell the two apart.
	 */
	readonly source: "cached" | "minted" | "joined";
}

/**
 * An installation access token and what GitHub said about it.
 *
 * @remarks
 * Encodable on purpose. `@effected/github-actions` persists one across the
 * `pre`/`main`/`post` process boundary through `GITHUB_STATE`, and
 * `Schema.encodeUnknownEffect` produces JSON with the token as a plain string
 * and `expiresAt` as an ISO instant. A `Redacted` cannot survive serialization
 * by design, so masking the encoded value is the caller's job — Actions calls
 * `::add-mask::`.
 *
 * @public
 */
export class InstallationToken extends Schema.Class<InstallationToken>("InstallationToken")({
	/** The token. Decodes to `Redacted`, encodes back to the raw string. */
	token: Schema.RedactedFromValue(Schema.String),
	/** When GitHub will stop accepting it — about an hour out. */
	expiresAt: Schema.DateTimeUtcFromString,
	/** The installation it is scoped to. */
	installationId: Schema.Int,
	/** The permissions GitHub actually granted, which may be narrower than requested. */
	permissions: Schema.Record(Schema.String, Schema.String),
	/** The app's slug, when identity was resolved. */
	appSlug: Schema.optionalKey(Schema.String),
	/** The app's bot user id, when identity was resolved. */
	appUserId: Schema.optionalKey(Schema.Int),
	/** The app's display name, when identity was resolved. */
	appName: Schema.optionalKey(Schema.String),
}) {
	/**
	 * Whether this token is spent, `skew` before its stated expiry.
	 *
	 * @remarks
	 * `skew` defaults to one minute, so a token is treated as spent slightly early
	 * rather than answering 401 mid-request.
	 */
	isExpired(nowMillis: number, skew: Duration.Duration = DEFAULT_SKEW): boolean {
		return isSpent(DateTime.toEpochMillis(this.expiresAt), nowMillis, skew);
	}

	/** The committer identity a commit made with this token should carry. */
	botIdentity(): BotIdentity {
		return this.appSlug === undefined
			? BotIdentity.githubActions
			: BotIdentity.forApp({
					appSlug: this.appSlug,
					...(this.appUserId !== undefined ? { appUserId: this.appUserId } : {}),
				});
	}
}

/** Re-mint a minute before GitHub would start refusing the token. */
const DEFAULT_SKEW = Duration.seconds(60);

/** Whether a credential expiring at `expiresAtMillis` should be replaced at `nowMillis`. */
const isSpent = (expiresAtMillis: number, nowMillis: number, skew: Duration.Duration = DEFAULT_SKEW): boolean =>
	expiresAtMillis - Duration.toMillis(skew) <= nowMillis;

/**
 * Who a bot commits as.
 *
 * @remarks
 * A **pure class**, not a `GitHubApp` service member: a synchronous method on
 * the service shape would be required in every `Layer.mock` and would silently
 * degrade every partial double to a full implementation. Get one from
 * `InstallationToken.botIdentity` or `AppIdentity.botIdentity`.
 *
 * @public
 */
export class BotIdentity extends Schema.Class<BotIdentity>("BotIdentity")({
	/** The git author/committer name, e.g. `"my-app[bot]"`. */
	name: Schema.String,
	/** The no-reply address GitHub attributes to that account. */
	email: Schema.String,
}) {
	/** The identity for an app, given whatever of its identity is known. */
	static forApp(source: { readonly appSlug: string; readonly appUserId?: number | undefined }): BotIdentity {
		const name = `${source.appSlug}[bot]`;
		return BotIdentity.make({
			name,
			email:
				source.appUserId === undefined
					? `${name}@users.noreply.github.com`
					: `${source.appUserId}+${name}@users.noreply.github.com`,
		});
	}

	/** The well-known identity of the `github-actions` bot. */
	static readonly githubActions: BotIdentity = BotIdentity.make({
		name: "github-actions[bot]",
		email: "41898282+github-actions[bot]@users.noreply.github.com",
	});

	/**
	 * The DCO sign-off trailer for this identity.
	 *
	 * @remarks
	 * `Signed-off-by: name <email>` — DCO 1.1's fixed casing and spacing, with
	 * only the email in angle brackets, rendered by the type that owns the
	 * data. Commits created
	 * through the Git Data API bypass `git commit -s`, so no porcelain adds
	 * the trailer, and a hand-built one that is subtly wrong fails late as a
	 * red DCO check on someone else's pull request. Whether a missing
	 * identity falls back to {@link BotIdentity.githubActions} stays the
	 * caller's policy.
	 */
	get signoff(): string {
		return `Signed-off-by: ${this.name} <${this.email}>`;
	}
}

/**
 * What GitHub knows about the app itself.
 *
 * @public
 */
export class AppIdentity extends Schema.Class<AppIdentity>("AppIdentity")({
	/** The URL slug, e.g. `"my-app"`. */
	slug: Schema.String,
	/** The display name. */
	name: Schema.String,
	/** The bot user's numeric id, when it could be resolved. */
	userId: Schema.optionalKey(Schema.Int),
}) {
	/** The committer identity for this app. */
	botIdentity(): BotIdentity {
		return BotIdentity.forApp({
			appSlug: this.slug,
			...(this.userId !== undefined ? { appUserId: this.userId } : {}),
		});
	}
}

/**
 * An app's bot user: the account its installation tokens act as.
 *
 * @remarks
 * `id` is what to compare against an actor id on an event, such as
 * `workflow_run.triggering_actor.id`: a login can be renamed, an id cannot.
 *
 * @public
 */
export class BotUser extends Schema.Class<BotUser>("BotUser")({
	/** The bot user's numeric id. */
	id: Schema.Int,
	/** The bot user's login, `<slug>[bot]`. */
	login: Schema.String,
}) {}

/**
 * What {@link GitHubAppShape.botUser} looks up.
 *
 * @public
 */
export interface BotUserRequest {
	/** The app's slug; the bot user is `<slug>[bot]`. */
	readonly slug: string;
	/**
	 * An installation token to authenticate the lookup with. Without one the
	 * lookup runs unauthenticated, at GitHub's 60-requests-per-hour-per-IP
	 * limit: `GET /users/{username}` rejects an App JWT.
	 */
	readonly installationToken?: Redacted.Redacted<string> | undefined;
}

/** `suspended_at` as GitHub sends it: an ISO string, or `null` while active. */
const SuspendedAt = Schema.OptionFromNullOr(Schema.DateTimeUtcFromString);

/**
 * One optional field read leniently: `{ [key]: decoded }` when the value
 * decodes, `{}` otherwise. An absent key reads as `undefined`, which none of
 * the schemas this is called with accepts, so absence and an unreadable value
 * alike omit the field rather than failing the installation.
 */
const readField = <K extends string, S extends Schema.Top & { readonly DecodingServices: never }>(
	key: K,
	schema: S,
	value: unknown,
): { readonly [P in K]?: S["Type"] } => {
	const decoded = Schema.decodeUnknownOption(schema)(value);
	return Option.isSome(decoded) ? ({ [key]: decoded.value } as { readonly [P in K]?: S["Type"] }) : {};
};

/**
 * One installation of the app.
 *
 * @remarks
 * Every field but `id` is filled only when GitHub's response carries it and
 * it reads cleanly; an unreadable field is omitted rather than failing the
 * listing. A test double built with `Installation.make({ id })` stays valid.
 * An enterprise account carries `accountId` and `accountType` without a
 * login `account`. Encodable:
 * the dates encode to ISO strings and `suspendedAt` to an ISO string or
 * `null`, the same shape GitHub sends.
 *
 * @public
 */
export class Installation extends Schema.Class<Installation>("Installation")({
	/** The installation id, which is what a token is minted against. */
	id: Schema.Int,
	/** The account the app is installed on (its login), when GitHub reported one. */
	account: Schema.optionalKey(Schema.String),
	/** The account kind, e.g. "Organization" or "User"; open-ended, because GitHub adds kinds. */
	accountType: Schema.optionalKey(Schema.String),
	/**
	 * The account's numeric id.
	 *
	 * @remarks
	 * Not paired with `account`: an enterprise installation carries
	 * `accountId` (and may carry `accountType`) but has no login, so `account`
	 * is absent.
	 */
	accountId: Schema.optionalKey(Schema.Int),
	/** When the installation was suspended; `Option.none()` when it is active. */
	suspendedAt: Schema.optionalKey(SuspendedAt),
	/** When GitHub last changed the installation. */
	updatedAt: Schema.optionalKey(Schema.DateTimeUtcFromString),
}) {}

/**
 * Transport settings for the app's own API calls.
 *
 * @public
 */
export interface GitHubAppOptions {
	/** A GitHub Enterprise API root. */
	readonly baseUrl?: string | undefined;
	/** Prepended to the client's own user agent, `@effected/github`. */
	readonly userAgent?: string | undefined;
	/** Retry behavior for the app's own calls. Defaults to {@link RetryPolicy.default}; {@link RetryPolicy.none} disables it. */
	readonly retry?: RetryPolicy | undefined;
	/**
	 * The REST api-version the app's clients pin; defaults to `"2026-03-10"`.
	 *
	 * @remarks
	 * The same option as `GitHubClientOptions.apiVersion`, applied to every
	 * client this module builds: as the app, as an installation, and
	 * unauthenticated.
	 */
	readonly apiVersion?: string | undefined;
}

/**
 * GitHub App authentication: mint, revoke and identify.
 *
 * @remarks
 * **This is the only module in the package that imports a JWT signer**, which is
 * what makes the tree-shaking invariant structural rather than aspirational: a
 * consumer that authenticates with a token it already holds imports
 * `GitHubClient` and never reaches this module or its dependency.
 *
 * That constraint is also why the App-authenticated **client** layer lives here
 * as {@link GitHubApp.clientLayer} rather than as a third static on
 * `GitHubClient`: statics on one class share one module, and putting it there
 * would make every token-only consumer link the signer. The kit has this shape
 * already — `@effected/workspaces` ships `localExecLayer`, which builds
 * `@effected/commands`' service, for the same reason.
 *
 * The JWT signer is `@effected/jwt` — WebCrypto RS256 with no runtime
 * dependencies, so App auth runs on any runtime that has `crypto.subtle`.
 *
 * **App auth requires two services from the application**: an `HttpClient`, and
 * the `Signature` service from `effect/crypto` that signs the App JWT. A
 * platform's HTTP layer does not supply `Signature`, so provide both, once, at
 * the edge. The examples show Node and Workers.
 *
 * @example
 * ```ts
 * import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
 * import { GitHubApp, GitHubClient } from "@effected/github";
 * import { Effect, Layer, Redacted } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const accessible = yield* client.request("GET /installation/repositories", { per_page: 1 });
 *   return accessible.total_count;
 * });
 *
 * // The two services App auth requires, on Node.
 * const Edge = Layer.mergeAll(NodeCrypto.layerSignature, FetchHttpClient.layer);
 *
 * // Mints an installation token on build, re-mints before expiry, revokes on release.
 * const layer = GitHubApp.clientLayer({
 *   appId: "Iv23liExample", // the client id, or the numeric app id as a string
 *   privateKey: Redacted.make("-----BEGIN PRIVATE KEY-----\n..."),
 *   owner: "my-org",
 * }).pipe(Layer.provide(Edge));
 *
 * Effect.runPromise(Effect.provide(program, layer));
 * ```
 *
 * @example
 * On Cloudflare Workers, or any runtime with WebCrypto, `effect` alone supplies both services:
 *
 * ```ts
 * import { GitHubApp } from "@effected/github";
 * import { Layer } from "effect";
 * import { SecureRandom, Signature } from "effect/crypto";
 * import { FetchHttpClient } from "effect/http";
 *
 * const Edge = Layer.mergeAll(
 *   Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
 *   FetchHttpClient.layer,
 * );
 *
 * const AppLive = GitHubApp.layer.pipe(Layer.provide(Edge));
 * ```
 *
 * @public
 */
export class GitHubApp extends Context.Service<GitHubApp, GitHubAppShape>()("@effected/github/GitHubApp") {
	/**
	 * The default transport. Bind it once; layers are memoized by reference.
	 *
	 * @remarks
	 * Requires the application's `HttpClient`, read once when the layer builds,
	 * on the same terms as `GitHubClient.layerFromToken`: a plain client with no
	 * base URL, no credential of its own and no retries. `Signature` signs the
	 * App JWT: provide `NodeCrypto.layerSignature` from `@effect/platform-node`,
	 * or `Signature.layerWebCrypto` over `SecureRandom.layerWebCrypto` from
	 * `effect/crypto` on any runtime with WebCrypto.
	 */
	static readonly layer: Layer.Layer<GitHubApp, never, Signature.Signature | HttpClient.HttpClient> = Layer.effect(
		this,
		makeApp({}),
	);

	/**
	 * A transport with custom settings.
	 *
	 * @remarks
	 * Parameterized, so **bind the result to a `const`** and reuse it. Calling
	 * this at two provide sites builds two instances, because layers are
	 * memoized by reference.
	 *
	 * Requires the application's `HttpClient` and `Signature`, as
	 * {@link GitHubApp.layer} does.
	 */
	static readonly layerWith = (
		options: GitHubAppOptions,
	): Layer.Layer<GitHubApp, never, Signature.Signature | HttpClient.HttpClient> =>
		Layer.effect(GitHubApp, makeApp(options));

	/**
	 * A {@link GitHubClient} authenticated as an app installation.
	 *
	 * @remarks
	 * The token's lifetime is the layer's scope: it is minted on build and
	 * **revoked on release**, best-effort, so a workflow does not leave live
	 * credentials behind. It is also **re-minted automatically** a minute before
	 * it expires, so a long-running program does not start answering 401 when
	 * the hour ends.
	 *
	 * Building the layer mints the first token, so a misconfigured app fails
	 * construction with `GitHubAppError`. After that, a failure to obtain
	 * credentials surfaces to the caller as a `GitHubError` (a
	 * `GitHubGraphQLError` from `graphql`) carrying the `GitHubAppError` as its
	 * cause. It is `kind: "unauthorized"`, unless the mint failed in a way a
	 * retry may cure: a network failure or a 5xx is `kind: "transport"`, and a
	 * rate limit is `kind: "rateLimited"` with the delay GitHub advised. The
	 * mint is retried by the layer's `RetryPolicy` before that, and the request
	 * that needed it does not retry it again.
	 *
	 * A spent token is renewed before the client looks at the request, so a
	 * request it refuses still costs a revoke and a mint, and if that renewal
	 * fails the caller sees the renewal's kind, not `refused`.
	 *
	 * The layer copies the whole request when it builds, `appId` and
	 * `privateKey` included, and every rotation uses that copy: to use a changed
	 * key, build a new layer.
	 *
	 * Requires the application's `HttpClient`, on the same terms as
	 * `GitHubClient.layerFromToken`; the mint, every rotation and the revoke go
	 * through it too.
	 */
	static readonly clientLayer = (
		request: TokenRequest,
		options: GitHubAppOptions = {},
	): Layer.Layer<GitHubClient, GitHubAppError, Signature.Signature | HttpClient.HttpClient> =>
		Layer.effect(
			GitHubClient,
			Effect.gen(function* () {
				// Pinned once for the layer, so every rotation mints with the same scope.
				const pinned = yield* Effect.fromResult(pinRequest(request));
				const app = yield* GitHubApp;
				return yield* makeRotatingClient(
					Effect.map(app.token(pinned.request), (minted) => ({
						token: minted.token,
						expiresAtMillis: DateTime.toEpochMillis(minted.expiresAt),
					})),
					app.revoke,
					options,
					"GitHubApp.clientLayer",
				);
			}),
		).pipe(Layer.provide(GitHubApp.layerWith(options)));

	/**
	 * A {@link GitHubClient} authenticated as the app itself, with an App JWT.
	 *
	 * @remarks
	 * An App JWT authenticates only the app-level routes: `/app` and everything
	 * under `/app/*` (the app's installations and their token mint, its webhook
	 * configuration and deliveries), plus the three installation lookups that
	 * require a JWT: `GET /repos/{owner}/{repo}/installation`,
	 * `GET /orgs/{org}/installation` and `GET /users/{username}/installation`.
	 * Installation-scoped routes (a repository's contents, issues, pulls and the
	 * rest) answer 401 to it; reach those through {@link GitHubApp.clientLayer}
	 * with an installation token instead.
	 *
	 * The motivating use is a webhook redelivery sweep, which lists recent
	 * deliveries with `GET /app/hook/deliveries` and redelivers a failed one
	 * with `POST /app/hook/deliveries/{delivery_id}/attempts`.
	 *
	 * The JWT is signed locally, never fetched, so building the layer makes no
	 * request; a key that will not sign fails construction with
	 * `GitHubAppError { kind: "jwt" }`. A JWT lives nine minutes and is
	 * re-signed a minute before it expires, so a long-running sweep keeps
	 * authenticating; calls in between reuse it. It cannot be revoked, so
	 * release does nothing. A later signing failure surfaces to the caller as
	 * `GitHubError { kind: "unauthorized" }` carrying the `GitHubAppError` as
	 * its cause, as with {@link GitHubApp.clientLayer}.
	 *
	 * The layer reads `appId` and `privateKey` from `credentials` again for
	 * each signature, so a key can be rotated without a new layer: give an
	 * object whose `privateKey` is a getter, or assign to it. The JWT in use
	 * is kept until it is due to be re-signed, so keep the old key valid for
	 * nine minutes after the change. {@link GitHubApp.clientLayer} copies its
	 * request instead.
	 *
	 * @example
	 * ```ts
	 * import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
	 * import { GitHubApp, GitHubClient } from "@effected/github";
	 * import { Effect, Layer, Redacted } from "effect";
	 * import { FetchHttpClient } from "effect/http";
	 *
	 * const sweep = Effect.gen(function* () {
	 *   const client = yield* GitHubClient;
	 *   const deliveries = yield* client.request("GET /app/hook/deliveries", { per_page: 100 });
	 *   for (const delivery of deliveries) {
	 *     if (delivery.status_code >= 400) {
	 *       yield* client.request("POST /app/hook/deliveries/{delivery_id}/attempts", {
	 *         // octokit types a delivery id as number | bigint; the route takes a number.
	 *         delivery_id: Number(delivery.id),
	 *       });
	 *     }
	 *   }
	 * });
	 *
	 * const layer = GitHubApp.appClientLayer({
	 *   appId: "12345",
	 *   privateKey: Redacted.make("-----BEGIN RSA PRIVATE KEY-----\n..."),
	 * }).pipe(Layer.provide(Layer.mergeAll(NodeCrypto.layerSignature, FetchHttpClient.layer)));
	 *
	 * Effect.runPromise(Effect.provide(sweep, layer));
	 * ```
	 */
	static readonly appClientLayer = (
		credentials: AppCredentials,
		options: GitHubAppOptions = {},
	): Layer.Layer<GitHubClient, GitHubAppError, Signature.Signature | HttpClient.HttpClient> =>
		Layer.effect(
			GitHubClient,
			Effect.flatMap(Effect.service(Signature.Signature), (signature) =>
				makeRotatingClient(
					Effect.provideService(mintJwt(credentials), Signature.Signature, signature),
					() => Effect.void,
					options,
					"GitHubApp.appClientLayer",
				),
			),
		);

	/**
	 * An installation token, reused from an {@link InstallationTokenStore}
	 * while it has `margin` (five minutes by default) left to live.
	 *
	 * @remarks
	 * For a program that authenticates per request scope (a Worker handling a
	 * webhook, say) and would otherwise mint a fresh token every time.
	 *
	 * Tokens are cached per installation and scope. A request narrowed with
	 * `permissions`, `repositories` or `repositoryIds` is answered only with a
	 * token that was asked for with that same scope, never a wider or a narrower
	 * one, whatever the store does with its keys. The order of a list, a
	 * duplicate and the case of a repository name do not make another scope.
	 *
	 * A stored value that will not decode, or a token within `margin` of
	 * expiry, is a miss: the token is minted with
	 * {@link GitHubAppShape.token} and written back with a TTL of its expiry
	 * minus `margin`. A token minted with less than `margin` to live is returned
	 * but not stored.
	 *
	 * The store never fails this call: a `get` that fails or dies is a miss and
	 * a `set` that fails or dies is ignored. Only interruption propagates.
	 *
	 * **A cached token is never revoked**: another scope or isolate may be using
	 * it. It expires on its own, within the hour.
	 *
	 * Within one process, concurrent misses for one installation and scope are
	 * **single-flight**: the first caller mints and the others wait for that
	 * mint and return the same token with `source: "joined"`, so a batch that
	 * fans out over one scope on a cold store costs one mint, not one
	 * per fiber. The in-flight record lives with the `GitHubApp` service and is
	 * released when the mint settles, however it settles: a failed mint fails
	 * every waiter with the same `GitHubAppError`, and the next call mints
	 * again. Interrupting the leader does not strand the waiters: the mint runs
	 * in its own fiber and completes for them. Across isolates, two misses
	 * still both mint and the later write wins. That is expected: the store may
	 * span isolates, so the kit cannot lock it, and an extra token costs one
	 * call and expires on its own.
	 *
	 * The encoded value written to the store contains the raw token, so
	 * encrypting it at rest is the store's job.
	 */
	static readonly cachedToken = (
		request: CachedTokenRequest,
	): Effect.Effect<CachedToken, GitHubAppError, GitHubApp | InstallationTokenStore> =>
		Effect.flatMap(GitHubApp, (app) => app.cachedToken(request));

	/**
	 * A {@link GitHubClient} authenticated with {@link GitHubApp.cachedToken}.
	 *
	 * @remarks
	 * Built per request scope: provide it where the request is handled, over a
	 * `GitHubApp` and an `InstallationTokenStore` provided once at the edge.
	 * Unlike {@link GitHubApp.clientLayer} it **never revokes** the token, not
	 * even on release, because the token is shared through the store, and it
	 * does not rotate, so set `margin` longer than the scope's work can take;
	 * the token is good for at least `margin` unless GitHub issued it with less
	 * (see {@link CachedTokenRequest.margin}).
	 *
	 * `options` configures this client's transport only, not the mint: the
	 * token is minted by whichever `GitHubApp` the edge provides. On GitHub
	 * Enterprise, build that with the same API root, for example
	 * `GitHubApp.layerWith({ baseUrl })`, or the mint goes to github.com.
	 *
	 * Requires the application's `HttpClient` for this client's own requests,
	 * on the same terms as `GitHubClient.layerFromToken`.
	 *
	 * @example
	 * ```ts
	 * import { GitHubApp, GitHubClient, InstallationTokenStore } from "@effected/github";
	 * import { Effect, Layer, Redacted } from "effect";
	 * import { SecureRandom, Signature } from "effect/crypto";
	 * import { FetchHttpClient } from "effect/http";
	 *
	 * const handle = (installationId: number) =>
	 *   Effect.flatMap(GitHubClient, (client) =>
	 *     client.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "widgets" }),
	 *   ).pipe(
	 *     Effect.provide(
	 *       GitHubApp.cachedClientLayer({
	 *         appId: "12345",
	 *         privateKey: Redacted.make("-----BEGIN RSA PRIVATE KEY-----\n..."),
	 *         installationId,
	 *       }),
	 *     ),
	 *   );
	 *
	 * const Edge = Layer.mergeAll(
	 *   Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto)),
	 *   FetchHttpClient.layer,
	 * );
	 *
	 * // Once, at the edge. On GitHub Enterprise, use GitHubApp.layerWith({ baseUrl }).
	 * // provideMerge, because the cached client sends through the same HttpClient.
	 * const Live = Layer.mergeAll(GitHubApp.layer, InstallationTokenStore.layerMemory).pipe(Layer.provideMerge(Edge));
	 *
	 * Effect.runPromise(Effect.provide(handle(42), Live));
	 * ```
	 */
	static readonly cachedClientLayer = (
		request: CachedTokenRequest,
		options: GitHubAppOptions = {},
	): Layer.Layer<GitHubClient, GitHubAppError, GitHubApp | InstallationTokenStore | HttpClient.HttpClient> =>
		Layer.unwrap(
			Effect.map(GitHubApp.cachedToken(request), (cached) =>
				GitHubClient.layerFromToken({ ...options, token: cached.token.token }),
			),
		);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<GitHubAppShape> = {}): GitHubAppShape => {
		const token = overrides.token ?? (() => dies("token"));
		return {
			token,
			scopedToken: overrides.scopedToken ?? (() => dies("scopedToken")),
			revoke: overrides.revoke ?? (() => dies("revoke")),
			identity: overrides.identity ?? (() => dies("identity")),
			botUser: overrides.botUser ?? (() => dies("botUser")),
			installations: overrides.installations ?? (() => dies("installations")),
			// The real caching over the double's `token`, so a test that stubs
			// `token` exercises the store and the single-flight path for real.
			cachedToken: overrides.cachedToken ?? makeCachedToken(token),
		};
	};

	/** {@link GitHubApp.makeTest} behind a `Layer`. */
	static readonly layerTest = (overrides: Partial<GitHubAppShape> = {}): Layer.Layer<GitHubApp> =>
		Layer.succeed(GitHubApp, GitHubApp.makeTest(overrides));
}

/**
 * The app-authentication surface.
 *
 * @remarks
 * Every member is a function returning an `Effect`, so a partial double stays
 * partial. `installations` takes credentials rather than being an
 * `Effect`-valued property because the credentials are per-call, not per-layer.
 *
 * @public
 */
export interface GitHubAppShape {
	/**
	 * Mint an installation token.
	 *
	 * @remarks
	 * `installationId` is used when given; otherwise the installation is
	 * discovered from `owner`, or from the app's only installation.
	 *
	 * The request that mints has no span of its own, only this method's: a
	 * tracer can read what a span ended with, and that would be GitHub's reply
	 * with the raw token.
	 */
	readonly token: (request: TokenRequest) => Effect.Effect<InstallationToken, GitHubAppError>;
	/**
	 * Mint a token that is revoked, best-effort, when the scope closes.
	 *
	 * @remarks
	 * Mints through `token` and releases through `revoke`.
	 */
	readonly scopedToken: (request: TokenRequest) => Effect.Effect<InstallationToken, GitHubAppError, Scope.Scope>;
	/**
	 * Revoke a token now.
	 */
	readonly revoke: (token: Redacted.Redacted<string>) => Effect.Effect<void, GitHubAppError>;
	/**
	 * Resolve the app's slug, name and bot user id.
	 *
	 * @remarks
	 * Supply `installationToken` when you have one: `GET /users/{slug}[bot]`
	 * rejects an app JWT, so without it the lookup runs unauthenticated at
	 * GitHub's 60-requests-per-hour-per-IP limit.
	 *
	 * An app that GitHub answers with no slug or no name fails with kind
	 * `"identity"`. A bot user that cannot be read is left out of the answer.
	 */
	readonly identity: (
		request: AppCredentials & { readonly installationToken?: Redacted.Redacted<string> | undefined },
	) => Effect.Effect<AppIdentity, GitHubAppError>;
	/**
	 * The app's bot user, `GET /users/{slug}[bot]`.
	 *
	 * @remarks
	 * Unlike {@link GitHubAppShape.identity}, which treats the bot user as
	 * optional enrichment and omits it when the lookup fails, this fails with
	 * `kind: "identity"` — for a caller that authorizes on the bot's id, a
	 * missing id is an error, not a degraded answer. Get the slug from
	 * `identity` or from `AuthenticatedApp.get`.
	 */
	readonly botUser: (request: BotUserRequest) => Effect.Effect<BotUser, GitHubAppError>;
	/** Every installation of the app. */
	readonly installations: (credentials: AppCredentials) => Effect.Effect<ReadonlyArray<Installation>, GitHubAppError>;
	/**
	 * An installation token, reused from the {@link InstallationTokenStore}
	 * while it has `margin` left to live; {@link GitHubApp.cachedToken} is this
	 * member on the provided service.
	 *
	 * @remarks
	 * A member rather than a free function because the in-process
	 * single-flight record for concurrent misses lives with the service: it is
	 * created with the layer and shared by every call through it.
	 * {@link GitHubApp.makeTest} builds it over the double's `token`, so a test
	 * that stubs `token` gets the real caching and single-flight behaviour.
	 */
	readonly cachedToken: (
		request: CachedTokenRequest,
	) => Effect.Effect<CachedToken, GitHubAppError, InstallationTokenStore>;
}

/** The cached-token margin when a request names none. */
const DEFAULT_CACHE_MARGIN = Duration.minutes(5);

/** `InstallationToken` as the JSON string an {@link InstallationTokenStore} holds for a token that is not narrowed. */
const StoredToken = Schema.fromJsonString(InstallationToken);

/** The same for a narrowed token, with the scope that was asked for. Neither shape decodes as the other. */
const StoredScopedToken = Schema.fromJsonString(Schema.Struct({ scope: Schema.String, token: InstallationToken }));

/** The token in a stored value, when the value decodes and was asked for with exactly this scope. */
const readStored = (encoded: string, scope: string | undefined): Effect.Effect<Option.Option<InstallationToken>> =>
	scope === undefined
		? Effect.option(Schema.decodeUnknownEffect(StoredToken)(encoded))
		: Effect.map(Effect.option(Schema.decodeUnknownEffect(StoredScopedToken)(encoded)), (stored) =>
				Option.isSome(stored) && stored.value.scope === scope ? Option.some(stored.value.token) : Option.none(),
			);

const writeStored = (token: InstallationToken, scope: string | undefined): Effect.Effect<Option.Option<string>> =>
	Effect.option(
		scope === undefined
			? Schema.encodeUnknownEffect(StoredToken)(token)
			: Schema.encodeUnknownEffect(StoredScopedToken)({ scope, token }),
	);

/** A token request that nobody else can change, and its scope as GitHub's route takes it. */
interface PinnedRequest {
	readonly request: TokenRequest;
	readonly scope: TokenScopeBody;
}

/**
 * Copy `request` now, refusing a malformed installation id, or a scope that could widen the token, as a `token`
 * failure. An absent id is not refused here: `token` then discovers the installation.
 *
 * @remarks
 * A mutable list or map is assignable to the readonly fields, so a caller can change a request while a call is
 * waiting. Everything after this reads the copy alone, and this reads each field once: a token minted for one scope
 * and recorded under another would be served to callers that changed nothing. Called first in each run, so an effect that is run twice asks
 * for what the request holds at the start of each. It is synchronous, so no change can land halfway through.
 */
const pinRequest = (request: TokenRequest): Result.Result<PinnedRequest, GitHubAppError> => {
	const { appId, privateKey, installationId, owner } = request;
	if (installationId !== undefined && !isId(installationId)) return Result.fail(malformedInstallationId());
	return Result.mapBoth(scopeBody(request), {
		onFailure: (reason) => GitHubAppError.of("token", reason),
		onSuccess: (scope): PinnedRequest => {
			const { permissions, repositories, repository_ids: repositoryIds } = scope;
			return {
				request: {
					appId,
					privateKey,
					...(installationId !== undefined ? { installationId } : {}),
					...(owner !== undefined ? { owner } : {}),
					...(permissions !== undefined ? { permissions } : {}),
					...(repositories !== undefined ? { repositories } : {}),
					...(repositoryIds !== undefined ? { repositoryIds } : {}),
				},
				scope,
			};
		},
	});
};

const malformedInstallationId = () => GitHubAppError.of("token", "installationId must be a positive integer");

/** A store call that can never fail its caller: failures and defects become `fallback`; interruption propagates. */
const swallowStore = <A>(effect: Effect.Effect<A>, fallback: A): Effect.Effect<A> =>
	Effect.catchCause(effect, (cause) =>
		Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause) : Effect.succeed(fallback),
	);

/**
 * The caching read over `token`, with one in-flight mint per installation and scope.
 *
 * @remarks
 * The map is the single-flight record. A key is present exactly while a mint
 * for that installation and scope is running in this process; the first miss
 * creates it and forks the mint, later misses await the same `Deferred`, and the mint's
 * exit finalizer deletes the key before completing the `Deferred` with
 * whatever exit the mint produced, so a failed mint fails every waiter with the
 * same error and never pins the key. The mint is forked detached from the
 * leader, so the leader being interrupted does not interrupt the mint the
 * waiters depend on; the leader itself just stops waiting. The key holds the
 * whole canonical scope, not the short form the store's key has: two scopes
 * that share a store key must not share a token.
 */
const makeCachedToken = (token: GitHubAppShape["token"]): GitHubAppShape["cachedToken"] => {
	const inFlight = new Map<string, Deferred.Deferred<InstallationToken, GitHubAppError>>();
	return Effect.fn("effected.github.GitHubApp.cachedToken")(function* (input: CachedTokenRequest) {
		const pinned = yield* Effect.fromResult(pinRequest(input));
		const { installationId } = pinned.request;
		// The type requires it. Without one, requests for different owners would share a key and a flight.
		if (installationId === undefined) return yield* malformedInstallationId();
		// `Duration.fromInput(NaN)` is zero, not `None`, so a raw non-finite
		// number is refused before the conversion; an infinite input converts to
		// an infinite duration and is refused after it.
		const marginInput = input.margin ?? DEFAULT_CACHE_MARGIN;
		const margin =
			typeof marginInput === "number" && !Number.isFinite(marginInput)
				? Option.none<Duration.Duration>()
				: Option.filter(
						Duration.fromInput(marginInput),
						(duration) => Duration.isFinite(duration) && !Duration.isNegative(duration),
					);
		if (Option.isNone(margin)) {
			return yield* GitHubAppError.of("token", "the cache margin must be a finite, non-negative duration");
		}
		const scope = canonicalScope(pinned.scope);
		const key = storeKey(installationId, scope);
		const flight = `${installationId}:${scope ?? ""}`;
		const store = yield* InstallationTokenStore;

		const stored = yield* swallowStore(store.get(key), Option.none<string>());
		if (Option.isSome(stored)) {
			const decoded = yield* readStored(stored.value, scope);
			const now = yield* Clock.currentTimeMillis;
			if (
				Option.isSome(decoded) &&
				decoded.value.installationId === installationId &&
				!decoded.value.isExpired(now, margin.value)
			) {
				return { token: decoded.value, source: "cached" } satisfies CachedToken;
			}
		}

		// A miss. Nothing yields between the lookup and the insert below, so two
		// fibers cannot both find the key absent.
		const joined = inFlight.get(flight);
		if (joined !== undefined) {
			return { token: yield* Deferred.await(joined), source: "joined" } satisfies CachedToken;
		}
		const deferred = Deferred.makeUnsafe<InstallationToken, GitHubAppError>();
		const mint = Effect.gen(function* () {
			const minted = yield* token(pinned.request);
			const now = yield* Clock.currentTimeMillis;
			const ttlMillis = DateTime.toEpochMillis(minted.expiresAt) - Duration.toMillis(margin.value) - now;
			// A token that will not outlive the margin is served once but never stored:
			// a zero or negative TTL means nothing a store can honour.
			if (ttlMillis > 0) {
				const encoded = yield* writeStored(minted, scope);
				if (Option.isSome(encoded)) {
					yield* swallowStore(store.set(key, encoded.value, Duration.millis(ttlMillis)), undefined);
				}
			}
			return minted;
		}).pipe(
			Effect.onExit((exit) =>
				Effect.andThen(
					Effect.sync(() => inFlight.delete(flight)),
					Deferred.done(deferred, exit),
				),
			),
		);
		// Registering the key and forking the mint happen in one uninterruptible step:
		// once the key is in the map, the mint's onExit is guaranteed to run and clear
		// it. An interrupt landing between the two would otherwise leave a key that
		// nothing completes, and every later miss for the same scope would hang.
		yield* Effect.uninterruptible(
			Effect.suspend(() => {
				inFlight.set(flight, deferred);
				return Effect.forkDetach(mint);
			}),
		);
		return { token: yield* Deferred.await(deferred), source: "minted" } satisfies CachedToken;
	}, SpanSeal.seal);
};

const dies = unstubbed("GitHubApp.makeTest");

/** Mint an app JWT: iat 60 s in the past (clock drift), exp 9 minutes after now (GitHub caps at 10). */
const mintJwt = (credentials: AppCredentials): Effect.Effect<RotatingCredential, GitHubAppError, Signature.Signature> =>
	Effect.gen(function* () {
		// Read together: `appClientLayer` signs with whatever the caller's object holds now, and a wait comes next.
		const { appId, privateKey } = credentials;
		const key = yield* JwtKey.fromPkcs8Pem(privateKey, { alg: "RS256" });
		const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
		const exp = now + 9 * 60;
		const token = yield* Jwt.sign({ iat: now - 60, exp, iss: appId }, key);
		return { token: Redacted.make(token), expiresAtMillis: exp * 1000 };
	}).pipe(Effect.catchTag("JwtError", (error) => Effect.fail(GitHubAppError.of("jwt", error.detail, error))));

/** A client speaking as the app itself. */
const appClientOf = (
	credentials: AppCredentials,
	options: GitHubAppOptions,
): Effect.Effect<GitHubClientShape, GitHubAppError, Signature.Signature | HttpClient.HttpClient> =>
	Effect.flatMap(mintJwt(credentials), ({ token }) => makeClientShape({ ...options, token }));

/** A client speaking as a holder of `token`, or as nobody when there is none. */
const asBearer = (
	token: Redacted.Redacted<string> | undefined,
	options: GitHubAppOptions,
): Effect.Effect<GitHubClientShape, never, HttpClient.HttpClient> =>
	makeClientShape({ ...options, token: token ?? Redacted.make("") });

const appFailure = (kind: GitHubAppError["kind"]) => (error: GitHubError) =>
	Effect.fail(GitHubAppError.of(kind, error.reason, error));

/** The permissions the token route takes, as octokit types them. */
type AppPermissions = NonNullable<
	Rest.Params<"POST /app/installations/{installation_id}/access_tokens">["permissions"]
>;

/**
 * What GitHub's two known messages end with: "The permissions requested are …" for a permission the installation
 * lacks, and "The level of access for permissions requested are …" for one it has at a lower level. No code says it,
 * and the docs do not name it.
 */
const NOT_GRANTED = /permissions requested are not granted to this installation\.?$/i;

/** A refused token request: the one place GitHub's wording decides between the kinds `permission` and `token`. */
const mintFailure = (error: GitHubError) =>
	appFailure(error.status === 422 && NOT_GRANTED.test(error.reason) ? "permission" : "token")(error);

function makeApp(
	options: GitHubAppOptions,
): Effect.Effect<GitHubAppShape, never, Signature.Signature | HttpClient.HttpClient> {
	// Validated here, eagerly, so a malformed version fails at layer
	// construction rather than on the first token mint.
	return Effect.gen(function* () {
		const signature = yield* Signature.Signature;
		const http = yield* HttpClient.HttpClient;
		yield* resolveApiVersion(options.apiVersion);
		return makeAppWith(options, signature, http);
	});
}

// The layer's `Signature` and `HttpClient` are captured once, so the service's
// methods sign the App JWT and send without widening their own requirements.
function makeAppWith(
	options: GitHubAppOptions,
	signature: Signature.Signature["Service"],
	http: HttpClient.HttpClient,
): GitHubAppShape {
	const asApp = (credentials: AppCredentials, clientOptions: GitHubAppOptions) =>
		appClientOf(credentials, clientOptions).pipe(
			Effect.provideService(Signature.Signature, signature),
			Effect.provideService(HttpClient.HttpClient, http),
		);
	const asBearerHere = (token: Redacted.Redacted<string> | undefined) =>
		Effect.provideService(asBearer(token, options), HttpClient.HttpClient, http);
	const installations = Effect.fn("effected.github.GitHubApp.installations")(function* (credentials: AppCredentials) {
		const client = yield* asApp(credentials, options);
		const raw = yield* client.paginate("GET /app/installations", {}).pipe(Effect.catch(appFailure("installation")));
		return yield* Effect.forEach(raw, (reply) => {
			const entry = fieldsOf(reply);
			const account = fieldsOf(entry.account);
			const id = readId(entry.id);
			return isId(id)
				? Effect.succeed(
						Installation.make({
							id,
							...readField("account", Schema.String, account.login),
							...readField("accountType", Schema.String, account.type),
							...readField("accountId", Schema.Int, readId(account.id)),
							...readField("suspendedAt", SuspendedAt, entry.suspended_at),
							...readField("updatedAt", Schema.DateTimeUtcFromString, entry.updated_at),
						}),
					)
				: GitHubAppError.of("installation", "GitHub returned an installation without a usable id");
		});
	}, SpanSeal.seal);

	const resolveInstallationId = (request: TokenRequest): Effect.Effect<number, GitHubAppError> =>
		request.installationId !== undefined
			? Effect.succeed(request.installationId)
			: Effect.gen(function* () {
					const all = yield* installations(request);
					if (request.owner !== undefined) {
						const wanted = request.owner.toLowerCase();
						const match = all.find((entry) => entry.account?.toLowerCase() === wanted);
						if (match !== undefined) return match.id;
						return yield* Effect.fail(
							GitHubAppError.of(
								"installation",
								`the app is not installed on ${request.owner} (installed on: ${all.map((entry) => entry.account ?? entry.id).join(", ") || "nothing"})`,
							),
						);
					}
					const only = all[0];
					if (all.length === 1 && only !== undefined) return only.id;
					return yield* Effect.fail(
						GitHubAppError.of(
							"installation",
							all.length === 0
								? "the app has no installations"
								: `the app has ${all.length} installations; pass installationId or owner`,
						),
					);
				});

	const token = Effect.fn("effected.github.GitHubApp.token")(function* (input: TokenRequest) {
		// First, so a refused scope sends nothing, not even the walk that finds the installation.
		const { request, scope } = yield* Effect.fromResult(pinRequest(input));
		const { permissions, ...repositories } = scope;
		const installationId = yield* resolveInstallationId(request);
		const client = yield* asApp(request, options);
		const minted = yield* client
			.request("POST /app/installations/{installation_id}/access_tokens", {
				installation_id: installationId,
				...repositories,
				// octokit types every permission by name; GitHub adds names, and refuses one it does not know.
				...(permissions !== undefined ? { permissions: permissions as AppPermissions } : {}),
			})
			.pipe(
				// The client's span ends with the reply, and core's with the response that holds its text: the raw token in
				// both. So neither is recorded, and this method's own span is what times the request.
				Effect.withTracerEnabled(false),
				Effect.catch(mintFailure),
			);
		const reply = fieldsOf(minted);
		return yield* Schema.decodeUnknownEffect(InstallationToken)({
			token: reply.token,
			expiresAt: reply.expires_at,
			installationId,
			permissions: normalizePermissions(reply.permissions),
		}).pipe(
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(GitHubAppError.of("token", "GitHub returned an unexpected token payload", error)),
			),
		);
	}, SpanSeal.seal);

	const revoke = Effect.fn("effected.github.GitHubApp.revoke")(function* (value: Redacted.Redacted<string>) {
		const client = yield* asBearerHere(value);
		yield* client.request("DELETE /installation/token", {}).pipe(
			// The bearer is the token this revokes, still live when the request fails, and core's span holds the request.
			Effect.withTracerEnabled(false),
			Effect.catch(appFailure("revoke")),
		);
	}, SpanSeal.seal);

	const scopedToken = (request: TokenRequest): Effect.Effect<InstallationToken, GitHubAppError, Scope.Scope> =>
		Effect.acquireRelease(token(request), (minted) => Effect.ignore(revoke(minted.token)));

	const identity = Effect.fn("effected.github.GitHubApp.identity")(function* (
		request: AppCredentials & { readonly installationToken?: Redacted.Redacted<string> | undefined },
	) {
		const appClient = yield* asApp(request, options);
		const app = yield* appClient.request("GET /app", {}).pipe(Effect.catch(appFailure("identity")));
		const { slug, name } = fieldsOf(app);
		// An empty slug would look up the user `[bot]`, which is no app's.
		if (typeof slug !== "string" || slug === "" || typeof name !== "string") {
			return yield* GitHubAppError.of("identity", "GitHub returned an unexpected app");
		}
		// `GET /users/{slug}[bot]` rejects an app JWT, so this bears the
		// installation token when one was supplied and otherwise runs
		// unauthenticated — 60 requests per hour per IP.
		const userClient = yield* asBearerHere(request.installationToken);
		const user = yield* userClient.request("GET /users/{username}", { username: `${slug}[bot]` }).pipe(Effect.option);
		return AppIdentity.make({
			slug,
			name,
			...readField("userId", Schema.Int, readId(fieldsOf(Option.getOrUndefined(user)).id)),
		});
	}, SpanSeal.seal);

	const botUser = Effect.fn("effected.github.GitHubApp.botUser")(function* (request: BotUserRequest) {
		yield* Effect.annotateCurrentSpan({ [Attr.appSlug]: request.slug });
		const client = yield* asBearerHere(request.installationToken);
		const user = yield* client
			.request("GET /users/{username}", { username: `${request.slug}[bot]` })
			.pipe(Effect.catch(appFailure("identity")));
		const { id, login } = fieldsOf(user);
		return yield* Schema.decodeUnknownEffect(BotUser)({ id: readId(id), login }).pipe(
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(GitHubAppError.of("identity", "GitHub returned an unexpected bot user", error)),
			),
		);
	}, SpanSeal.seal);

	return { token, scopedToken, revoke, identity, botUser, installations, cachedToken: makeCachedToken(token) };
}

/**
 * The fields of a reply, none for one that is not an object. A 2xx reply can be anything, whatever its type says, and
 * a field read off `null` would be a defect.
 */
const fieldsOf = (reply: unknown): Readonly<Record<string, unknown>> =>
	typeof reply === "object" && reply !== null ? (reply as Record<string, unknown>) : {};

/** An id as a number where octokit's type allows a bigint, and any other value as it is, for a schema to judge. */
const readId = (id: unknown): unknown => (typeof id === "bigint" ? numericId(id) : id);

/** GitHub's permission values are strings; anything else is not a permission. */
const normalizePermissions = (raw: unknown): Record<string, string> => {
	const out: Record<string, string> = {};
	for (const [key, value] of Object.entries(fieldsOf(raw))) {
		if (typeof value === "string") out[key] = value;
	}
	return out;
};

/** A credential a rotating client holds: the bearer value and when it stops working. */
interface RotatingCredential {
	readonly token: Redacted.Redacted<string>;
	readonly expiresAtMillis: number;
}

/**
 * What a failed mint is to the request that needed it. One that another try may cure keeps the kind and the advised delay
 * GitHub's answer had; any other is an authorization failure.
 */
const mintOutcome = ({ cause }: GitHubAppError) =>
	cause instanceof GitHubError && (cause.kind === "transport" || cause.kind === "rateLimited")
		? {
				kind: cause.kind,
				...(cause.retryAfterMillis !== undefined ? { retryAfterMillis: cause.retryAfterMillis } : {}),
			}
		: { kind: "unauthorized" as const };

/**
 * A client shape that re-mints its credential before it expires.
 *
 * @remarks
 * The rotation is invisible to a caller: each member resolves the current
 * client first, and "current" means "minted, and not within a minute of
 * expiry" (the same skew as {@link InstallationToken.isExpired}). Rotating
 * releases the credential it replaces, so at most one live credential exists
 * at a time and the scope's release releases the last of them. An
 * installation token is released by revoking it; an App JWT has nothing to
 * release.
 */
const makeRotatingClient = (
	mint: Effect.Effect<RotatingCredential, GitHubAppError>,
	release: (token: Redacted.Redacted<string>) => Effect.Effect<void, GitHubAppError>,
	options: GitHubAppOptions,
	operation: string,
): Effect.Effect<GitHubClientShape, GitHubAppError, Scope.Scope | HttpClient.HttpClient> =>
	Effect.gen(function* () {
		// Read once: every client this rotates through sends through it.
		const http = yield* HttpClient.HttpClient;
		// Every client this rotates through pins the same version, so it is
		// resolved once, before the first mint.
		const apiVersion = yield* resolveApiVersion(options.apiVersion);
		const held = yield* Ref.make(Option.none<{ credential: RotatingCredential; client: GitHubClientShape }>());

		const revokeHeld = Effect.flatMap(Ref.get(held), (current) =>
			Option.isSome(current) ? Effect.ignore(release(current.value.credential.token)) : Effect.void,
		);

		const rotate = Effect.gen(function* () {
			yield* revokeHeld;
			const minted = yield* mint;
			const client = yield* Effect.provideService(
				makeClientShape({ ...options, token: minted.token }),
				HttpClient.HttpClient,
				http,
			);
			yield* Ref.set(held, Option.some({ credential: minted, client }));
			return client;
		});

		// Mint eagerly so a misconfigured app fails at layer construction, where
		// the error is a `GitHubAppError` a caller can read, rather than on the
		// first request as an opaque authorization failure.
		yield* rotate;
		yield* Effect.addFinalizer(() => revokeHeld);

		const live: Effect.Effect<Option.Option<GitHubClientShape>> = Effect.gen(function* () {
			const now = yield* Clock.currentTimeMillis;
			const state = yield* Ref.get(held);
			return Option.isSome(state) && !isSpent(state.value.credential.expiresAtMillis, now)
				? Option.some(state.value.client)
				: Option.none();
		});

		// One rotation at a time. Without the lock, N fibers that find the
		// credential spent together each mint, overwriting (and so leaking) all
		// but the last replacement, and one fiber's release can revoke the token
		// another has just installed and is using. A fiber that waited re-checks
		// after acquiring, so the first rotation serves every waiter.
		const lock = yield* Semaphore.make(1);

		/** The live client, re-minting first if the held credential is spent. */
		const fresh: Effect.Effect<GitHubClientShape, GitHubAppError> = Effect.flatMap(live, (current) =>
			Option.isSome(current)
				? Effect.succeed(current.value)
				: lock.withPermit(
						Effect.flatMap(live, (rechecked) =>
							Option.isSome(rechecked)
								? Effect.succeed(rechecked.value)
								: // A caller that sends its own request once still gets a mint that is retried, because the request
									// has not been sent yet.
									Effect.provideService(rotate, SingleAttempt, false),
						),
					),
		);

		// A credential failure is reported in the channel the caller is already
		// handling: widening every method's error type to add a GitHubAppError
		// would tax every caller for a case only this layer can produce. Nothing
		// here retries it: the mint has had its own retries by now.
		const current: Effect.Effect<GitHubClientShape, GitHubError> = fresh.pipe(
			Effect.catchTag("GitHubAppError", (error) =>
				Effect.fail(
					new GitHubError({
						...mintOutcome(error),
						operation,
						reason: error.reason,
						cause: error,
					}),
				),
			),
		);

		const currentForGraphQL: Effect.Effect<GitHubClientShape, GitHubGraphQLError> = fresh.pipe(
			Effect.catchTag("GitHubAppError", (error) =>
				Effect.fail(
					new GitHubGraphQLError({
						...mintOutcome(error),
						operation,
						reason: error.reason,
						errors: [],
						cause: error,
					}),
				),
			),
		);

		// The upload channel goes through the live inner client, exactly as the
		// public members do, so an upload carries the current credential and
		// reaches the host derived from the configured base. A fresh literal
		// without it reads as "not built here", and `GitHubRelease.uploadAsset`
		// would then send the asset to the API host.
		const upload: UploadChannel["upload"] = (route, params, schema) =>
			Effect.flatMap(current, (client) => {
				const channel = uploadChannelOf(client);
				return channel === undefined
					? Effect.die(new Error(`${operation}: the inner client carries no upload channel`))
					: channel.upload(route, params, schema);
			});

		// The storage download, on the same terms.
		const download: Download = (route, params, limit) =>
			Effect.flatMap(current, (client) => {
				const inner = downloadOf(client);
				return inner === undefined
					? Effect.die(new Error(`${operation}: the inner client carries no download`))
					: inner(route, params, limit);
			});

		const shape = {
			request: (route, params) => Effect.flatMap(current, (client) => client.request(route, params)),
			requestDecoded: (route, params, schema) =>
				Effect.flatMap(current, (client) => client.requestDecoded(route, params, schema)),
			paginate: (route, params, pageOptions) =>
				Effect.flatMap(current, (client) => client.paginate(route, params, pageOptions)),
			paginateStream: (route, params, pageOptions) =>
				Stream.unwrap(Effect.map(current, (client) => client.paginateStream(route, params, pageOptions))),
			graphql: (document, variables) =>
				Effect.flatMap(currentForGraphQL, (client) => client.graphql(document, variables)),
			rateLimit: Effect.flatMap(Ref.get(held), (state) =>
				Option.isSome(state) ? state.value.client.rateLimit : Effect.succeed(Option.none()),
			),
			apiVersion,
		} satisfies GitHubClientShape;
		return withDownload(withUploadChannel(shape, { baseUrl: options.baseUrl, upload }), download);
	});
