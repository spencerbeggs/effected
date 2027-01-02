# Client construction and the App surface

Load when: choosing between the five `GitHubClient` constructors, wiring
`GitHubApp` directly (outside the `GitHubToken` bridge), or auditing why
`@effected/github` doesn't depend on `@octokit/rest`/`@octokit/auth-app`.

## Five ways to get a `GitHubClient`, in two modules

| Constructor | Module | Needs | Error |
| --- | --- | --- | --- |
| `GitHubClient.layerFromToken({ token, ... })` | `GitHubClient` | a `Redacted<string>` you already hold; `HttpClient` in `R` | none |
| `GitHubClient.layerFromConfig({ name?, ... })` | `GitHubClient` | `Config.Redacted("GITHUB_TOKEN")` via the ambient `ConfigProvider`; `HttpClient` in `R` | `ConfigError` |
| `GitHubApp.layerClient(request, options?)` | `GitHubApp` | an app id, a PEM private key, an installation; `Signature` and `HttpClient` in `R` | `GitHubApp.GitHubAppError` |
| `GitHubApp.layerAppClient(credentials, options?)` | `GitHubApp` | an app id and a PEM private key; speaks as the app (App JWT), so only `/app`, `/app/*` and the `…/installation` lookups; `Signature` and `HttpClient` in `R` | `GitHubApp.GitHubAppError` |
| `GitHubApp.layerCachedClient(request, options?)` | `GitHubApp` | the above plus `installationId`, with `GitHubApp.GitHubApp`, an `InstallationTokenStore.InstallationTokenStore` and `HttpClient` in `R`; reuses a stored token, never revokes | `GitHubApp.GitHubAppError` |

`HttpClient` is core's `HttpClient.HttpClient`: `FetchHttpClient.layer` at the
edge, which `ActionRuntime.layer` already provides inside an action.

`layerFromConfig` reads a token through the ambient `ConfigProvider` rather
than `process.env.GITHUB_TOKEN` directly, so a missing token fails as an
honest `ConfigError` — construction itself can fail, cleanly, rather than
needing a `Layer.orDie` justified by a comment explaining that the wire-shaped
error type didn't really mean "no token configured."

**`GitHubApp.layerClient` lives in `GitHubApp`, not as a third layer in
`GitHubClient`** (and so do `layerAppClient` and `layerCachedClient`). This
follows the general rule for layer variants: a
layer variant belongs to the module that owns the dependency it
needs, not the module that declares the service. `GitHubApp`'s module is the
only one in the package importing the JWT-signing library that mints an app
JWT. Putting `layerClient` in `GitHubClient` would make every token-only
consumer's import graph reach that signer, because a module is the unit that
is imported — a layer declared in `GitHubClient` cannot reach a dependency
that only another file imports. A reachability test enforces the boundary: it
asserts `GitHubApp`'s module *does* reach the JWT signer (the control) and
`GitHubClient`'s module does *not*. Never add an import from
`GitHubClient`'s module to `GitHubApp`'s.

## The bundle diet this buys

`@effected/github` deliberately does not depend on `@octokit/rest` or
`@octokit/auth-app`:

- `@octokit/rest` bundles a generated-types plugin that duplicates what the
  route-typing already carries, for a package that never needed the
  plugin's own generated interface.
- `@octokit/auth-app` re-exports OAuth app/user/device-flow machinery far
  larger than what minting an installation token actually needs — an RS256
  app JWT plus one typed route call. The kit's own `@effected/jwt` covers
  exactly that, over WebCrypto and with no runtime dependency.

Do not reintroduce either dependency; a design change that genuinely needs
one back is worth re-litigating explicitly, not a quiet re-add.

## `GitHubApp`

```ts
// GitHubApp.Shape
export interface Shape {
  readonly token: (request: TokenRequest) => Effect.Effect<InstallationToken, GitHubAppError>;
  readonly scopedToken: (request: TokenRequest) => Effect.Effect<InstallationToken, GitHubAppError, Scope.Scope>;
  readonly revoke: (token: Redacted.Redacted<string>) => Effect.Effect<void, GitHubAppError>;
  readonly identity: (request: Credentials & { installationToken?: Redacted.Redacted<string> }) =>
    Effect.Effect<Identity, GitHubAppError>;
  readonly installations: (credentials: Credentials) => Effect.Effect<ReadonlyArray<Installation>, GitHubAppError>;
}
```

- Minting the app JWT is a leaf call into `@effected/jwt` (WebCrypto RS256),
  never a re-implementation. The private key may be PKCS#1 (what github.com
  hands out) or PKCS#8, on every runtime including Cloudflare workerd, and
  may carry escaped `\n` newlines from a one-line environment variable.
- `token` discovers the installation from `owner` when `installationId` is
  omitted, walking the installations list through the client's real
  paginator rather than a hand-rolled `Link:` header regex.
- **`GitHubApp.TokenRequest` narrows the token** with `permissions`, and with
  `repositories` (names without the owner) or `repositoryIds`:

  ```ts
  GitHubApp.layerClient({
    appId,
    privateKey,
    installationId,
    permissions: { contents: "read", pull_requests: "write" },
    repositories: ["widgets"],
  });
  ```

  An empty map or list, a malformed value, and names together with ids fail with
  `GitHubApp.GitHubAppError` `kind: "token"` before anything is sent. A permission the
  installation lacks, or has at a lower level, fails with `kind: "permission"`:
  tell a person to accept it, do not retry. That kind rests on GitHub's wording,
  so treat `token` as "refused, reason unknown". `status` on the error is
  GitHub's HTTP status, absent when GitHub gave no failure status.
- **`GitHubApp.cachedToken` caches per installation and scope**, and never
  answers with a token that was asked for with another scope. An
  `InstallationTokenStore.InstallationTokenStore` implementation gets a string key, the
  installation id and for a narrowed token `:` and 16 hexadecimal digits. Store
  under the whole key, and encrypt the value: it contains the raw token. To
  delete an installation's tokens, delete the key equal to the id and the keys
  that begin with `<id>:`. Keep the colon: `42` as a prefix also matches
  installation 421.
- **`GitHubApp.layerClient`'s rotation is invisible to the caller**: each
  member resolves the current client first, re-minting when the held token
  is inside a short skew window of expiry; concurrent requests that find it
  spent wait on one rotation rather than each minting. Rotating **revokes the token it
  replaces** before minting the next one, so at most one live token exists
  at a time, and the layer's scope finalizer revokes the last of them on
  release. A mint that fails surfaces as a `GitHubError.GitHubError` carrying the
  underlying `GitHubApp.GitHubAppError` as `cause`, so no method's error channel widens
  for it: `kind: "unauthorized"` when the credentials were refused,
  `"transport"` or `"rateLimited"` (and `retryable`) when the mint hit a
  network failure, a 5xx or a rate limit and its own retries ran out.
- `GitHubApp.scopedToken` ties a token's life to a `Scope` — right for a
  single-process action, wrong for a multi-process one. `GitHubToken` (see
  `references/token-lifecycle.md`) explicitly does not use it.

`GitHubApp.makeTest`/`.layerTest` die naming the member for anything
unstubbed — build a partial double from the shape above, not from a stack
trace. A double built for `GitHubToken.provision` specifically must stub
`token`, `identity` and `revoke` — those three, exactly, per the
member-usage table in `references/token-lifecycle.md`; stubbing fewer dies
partway through a run, stubbing `scopedToken` or `installations` as well
stubs members `provision` never calls.

## `TokenPermissions` — a pure class, not a service

```ts
// the TokenPermissions module
export function fromGitHub(permissions: Readonly<Record<string, string>>): TokenPermissions;

export class TokenPermissions extends Schema.Class<TokenPermissions>("TokenPermissions")({
  granted: Schema.Record(Schema.String, PermissionLevel), // "read" | "write" | "admin"
}) {
  compare(required: Readonly<Record<string, PermissionLevel>>): PermissionResult;
  assertSufficient(required): Effect.Effect<void, TokenPermissionError>; // at least what was asked
  assertExact(required): Effect.Effect<void, TokenPermissionError>;     // exactly what was asked, no more
}
```

No layer is needed to compare permissions — `TokenPermissions.fromGitHub(minted.permissions)`
reads a token's own grant and compares it in place. Wrapping this in a
service would buy nothing but the heaviest kind of test double: one that
reimplements the whole ranking to answer a pure comparison. There is
nothing here to mock, so there is no mock.

`TokenPermissions.TokenPermissionError` reports `kind: "insufficient"` (from
`assertSufficient`, or from a failed `assertExact`) or `"excess"` (from
`assertExact` only, when nothing is missing but something ungranted is
present), plus `result: PermissionResult` — `missing` (each gap carrying
`permission`/`required`/`granted`) and `extra`. `assertSufficient` never
fails on a broader-than-asked grant; only `assertExact` treats a spare
permission as a misconfiguration.

## `BotIdentity` — pure, not a service member

```ts
export class BotIdentity extends Schema.Class<BotIdentity>("BotIdentity")({
  name: Schema.String,
  email: Schema.String,
}) {
  get signoff(): string; // "Signed-off-by: <name> <email>"
}

export function fromApp(source: { appSlug: string; appUserId?: number }): BotIdentity;
export const githubActions: BotIdentity; // "github-actions[bot]"
```

`signoff` renders the DCO 1.1 trailer from the type that owns the data —
commits created through the Git Data API bypass `git commit -s`, so no
porcelain adds the trailer, and a hand-built one that's subtly wrong fails
late as a red DCO check on someone else's pull request. Whether a missing
identity falls back to `BotIdentity.githubActions` stays the caller's
policy.

A pure class, not a member on the `GitHubApp.Shape` service shape — a plain
synchronous method on a service shape is required in every partial double,
degrading every one of them to a full implementation for no service-boundary
benefit. The `botIdentity()` method of `GitHubApp.InstallationToken` is the instance-method form,
falling back to `BotIdentity.githubActions` when the token was never
enriched with an app identity.
