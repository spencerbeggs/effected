# GitHub App tokens: the credential lifecycle

Two packages, one lifecycle: how a GitHub credential comes into existence,
where it lives, and when it dies. `@effected/github` mints and revokes;
`@effected/github-actions` persists a mint across a process boundary and
guarantees it dies exactly once. Load [GitHub API](github-api.md) before you make
requests with the token (`client.request`, `GitHubError.GitHubError`, pagination),
[actions runtime](runtime.md) before you wire `Action.run` and `ActionRunOptions.layer`,
and [action state and secrets](state-and-secrets.md) before you touch the `Secret` seam or
`ActionState`.

## What you have

| Construct | Import | Reach for it when |
| --- | --- | --- |
| `GitHubClient.layerFromToken` | `import { GitHubClient } from "@effected/github"` | You already hold a `Redacted<string>` token |
| `GitHubClient.layerFromConfig` | `@effected/github` | The workflow's own runner-issued token is enough |
| `GitHubApp` (`.token`, `.scopedToken`, `.revoke`, `.identity`, `.botUser`, `.installations`, `.layerClient`, `.layerAppClient`, `.cachedToken`, `.layerCachedClient`) | `@effected/github` | Minting/revoking an installation token directly, outside an Action's process boundary; speaking as the app itself; reusing a token across request scopes through an `InstallationTokenStore` |
| `TokenPermissions` | `@effected/github` | Comparing a token's granted scopes against what a program requires |
| `BotIdentity` | `@effected/github` | Rendering a DCO trailer, or naming the bot identity behind a token |
| `GitHubToken` (`.provision`, `.read`, `.botIdentity`, `.clientLayer`, `.dispose`) | `import { GitHubToken } from "@effected/github-actions"` | Bridging an App-minted token across an Action's `pre`/`main`/`post` process boundary |

## Standards

- **Pick the plain-token path first.** `GitHubClient.layerFromConfig()`
  needs no `ActionState`, no `GitHubApp`, no revoke lifecycle — reach for
  App auth only when the runner's own token can't provide a permission or a
  distinct bot identity your program needs.
- **Ask for the narrowest token that does the work.** `token`, `scopedToken`,
  `cachedToken`, `layerClient` and `layerCachedClient` take `permissions`,
  and `repositories` or `repositoryIds`. See
  [`references/client-construction.md`](github-app-tokens/client-construction.md).
- **`GitHubApp.layerClient` lives in `GitHubApp`, not `GitHubClient`.** A
  layer variant belongs to the module that owns the dependency it
  needs; putting it on `GitHubClient` would drag the JWT signer into every
  token-only consumer's bundle. See
  [`references/client-construction.md`](github-app-tokens/client-construction.md).
- **Use `GitHubToken`, never `GitHubApp`'s `scopedToken` or `layerClient`, inside
  an Action.** Both revoke on their `Scope`'s close, and in an Action the
  scope closes at the end of `pre` — before `main` runs a single request.
  `GitHubToken` persists the mint through `GITHUB_STATE` instead.
- **Build a `layerTest` from the member-usage table, not from a stack
  trace.** Each `GitHubToken` member touches an exact, documented set of
  `ActionState`/`ActionOutputs`/`GitHubApp` members — stub exactly those.
  Before you write a `GitHubToken` test double, load
  [`references/token-lifecycle.md`](github-app-tokens/token-lifecycle.md).
- **Verify required scope at `pre`, not by waiting for a 403 in `main`.**
  Set `GitHubToken.provision`'s `required` option every time — leaving it
  unset skips verification silently.
- **Revoke the mint on any provisioning failure.** `provision` is an
  acquire-use-release: a scope-verification or persistence failure revokes
  the just-minted token rather than leaving an hour of unreferenced access
  live for a retried `pre`.
- **`post` disposes unconditionally, wrapped double-netted.** `dispose()`
  is already a no-op with nothing to revoke, but still wrap the call in
  `catch` + `catchDefect` — a `post` phase must never turn a green run red
  over a token it was only trying to clean up.
- **Never reintroduce `@octokit/rest` or `@octokit/auth-app`.** A small,
  zero-dependency JWT signer plus one typed route call covers what minting
  an installation token actually needs; both larger dependencies were
  deliberately dropped.

## Footguns

- An installation token lives about an hour and **nothing can re-mint one
  after `pre`** — the only credential that could is the App's private key,
  and persisting that through `GITHUB_STATE` (plaintext by GitHub's own
  protocol) would trade an hour-long token for a permanent one. A phase
  expecting to outlive the hour calls `provision` itself.
- The scope-verification field is named `required`, **not** `permissions` —
  `permissions` is the field on the *minted* token, and on
  `@effected/github`'s `GitHubApp.TokenRequest`, where it narrows the token.
  `GitHubToken.provision` does not narrow. A double or migration
  script that writes `permissions` on `ProvisionOptions` compiles clean and
  silently skips verification. See
  [`references/token-lifecycle.md`](github-app-tokens/token-lifecycle.md).
- Masking must happen **before** persistence — the ordering is structural in
  `provision`, not a convention a caller has to remember; get it backwards
  in a hand-rolled variant and a plaintext token reaches `GITHUB_STATE`
  unmasked.
- `dispose` reads with `getOptional`, never `get` — a `post` phase after a
  `pre` that failed before minting anything must be a no-op, not a typed
  failure.

## Additional resources

- [references/token-lifecycle.md](github-app-tokens/token-lifecycle.md) — the
  `GitHubToken` bridge in full: the member-usage table, the one-hour
  contract, `provision`/`clientLayer`/`dispose` mechanics, and the complete
  five-element App-auth recipe including how to add or remove it from an
  action. Load when: wiring App auth into an action's `pre`/`main`/`post`
  phases.
- [references/client-construction.md](github-app-tokens/client-construction.md) —
  the five `GitHubClient` constructors (token, config, installation, app JWT,
  cached token) in detail, why the package skips
  `@octokit/rest`/`@octokit/auth-app`, the `GitHubApp` service shape and its
  rotation/revocation mechanics, and the pure `TokenPermissions`/`BotIdentity`
  classes. Load when: constructing a client directly, or working with
  `GitHubApp` outside the `GitHubToken` bridge.

## Pointers

- The request surface (`client.request`, `GitHubError.GitHubError`'s `kind` taxonomy,
  pagination, GraphQL) — [GitHub API](github-api.md).
- Wiring `Action.run`, `ActionRuntime.layer`, and the `ActionRunOptions.layer`
  type-level constraint `clientLayer()`'s fallible construction runs into —
  [actions runtime](runtime.md).
- The `Secret` declassification seam and `ActionState` persistence —
  [action state and secrets](state-and-secrets.md).
- Testing doubles for any of the above (`layerTest`, the member-usage-table
  pattern, `TestClock` for expiry) — [testing actions](testing.md).
