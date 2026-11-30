# Checking a repository out: the `Checkout` service

`Checkout` rebuilds the stock `actions/checkout` on `@effected/git`, so an action
can encapsulate the standard checkout (no separate workflow step) or rebuild it
from the kit's parts. It is exported from the `@effected/github-actions` root
beside `ActionLogger`, and it requires `@effected/git`'s `Git` service.

Five static members:

- **`Checkout.checkout(options)`** — does the checkout and resolves a
  `CheckoutResult` (`ref`, `commit`, `path`, `repository`). It sets no action
  outputs itself.
- **`Checkout.cleanup({ stateKey? })`** — the `post` entry's one call. It reads
  what a `"job"` checkout recorded and removes everything it wrote.
- **`Checkout.fromInputs({ prefix? })`** — reads the stock checkout's exact input
  names through `ActionInput`, with the stock defaults, into `CheckoutOptions`.
- **`Checkout.inputs({ prefix? })`** — the matching input declarations (names,
  descriptions, defaults) to merge into `action.yml`; `effected action init` does
  not scaffold them. **`Checkout.writeOutputs(result, { prefix? })`** publishes
  `ref` and `commit` as step outputs.

## The options

`auth` is the only required option: a JavaScript action cannot see `github.token`
unless its `action.yml` declares an input defaulting to `${{ github.token }}`, and
there is no ambient token to fall back on. Pass `CheckoutAuth.Token` with a
`Redacted` token read from an input, or the App token from `GitHubToken.read`;
`CheckoutAuth.Ssh` carries a key, optional known hosts, `strict` (default true),
`user` (default `git`) and an optional token for the API calls.

`ref` is a `CheckoutRef`: `Event` (the workflow's own ref, the default for its own
repository), `Default` (the repository's default branch, the default for any other),
`Branch`, `Tag`, `Commit`, `PullRequest` (`merge` or `head`) or `Ref` (a raw ref
classified as the stock action classifies it). Each member that names something
movable may pin it with `commit` (lowercased before any comparison); a mismatch
fails `CheckoutCommitMismatchError`. A `Ref` pinned with `commit` must be a full
`refs/...` name, or it fails `CheckoutUnqualifiedRefPinError`: pin a branch or tag
with `Branch` or `Tag`.

The rest mirrors the stock inputs: `path`, `clean` (default true), `depth` (default
1, or `"full"`), `fetchTags`, `filter`, `sparse` (`patterns`, `cone` default true),
`lfs`, `submodules` (`false`, `true` or `"recursive"`), `safeDirectory` (default
true), `serverUrl` for GHES (with its scheme: `https://ghe.example.com`), `remoteUrl` (a remote to fetch instead of the derived
GitHub URL; with it set the default branch is the remote's own `HEAD`), and
`allowUnsafePrCheckout` (default false: a fork pull request checkout under
`pull_request_target` or `workflow_run` is refused with
`CheckoutUnsafePullRequestError`, a deleted fork's included).

## The three credential lifetimes

`credentials` decides how long the token (or SSH key) stays on disk. The on-disk
layout matches the stock action's, so a later `git push` or `git fetch` cannot tell
them apart.

| Lifetime | What a later step sees | Removed |
| --- | --- | --- |
| `"job"` (default, as `persist-credentials: true`) | the credentials, usable | by `Checkout.cleanup` in the `post` entry |
| `"action"` | the credentials while the scope is open, then nothing | by a scope finalizer: on success, failure and interruption |
| `"none"` | nothing | before `checkout` returns |

Under `"job"` and `"action"` both the token (through `includeIf`) and an SSH key's
`core.sshCommand` are persisted in the repository and its submodules, so a later
`git push` or `git fetch` in the action authenticates the same way over either.

`checkout` requires a `Scope` under every lifetime (the finalizer is a no-op under
`"job"` and `"none"`), so call it inside `Effect.scoped` or the entry's scope. **An
action that uses `"job"` must call `Checkout.cleanup()` in its `post` entry**; without
one the credentials stay on the runner for the rest of the job. A `"job"` checkout
saves its record under `stateKey` before any fetch, so cleanup works after a failed
or cancelled run. The runner keeps one value per key, so give each `"job"` checkout
of a different path its own `stateKey` and call `Checkout.cleanup({ stateKey })` for
each; a second one under a key already in use fails `CheckoutStateKeyInUseError`
before it writes anything. `cleanup` never fails (every failure becomes a warning) and is
uninterruptible.

```ts
// main.ts program
const checkedOut = yield* Effect.scoped(
  Checkout.checkout({
    auth: { _tag: "Token", token: Redacted.make(token) },
    credentials: "job",
    ref: { _tag: "Branch", name: "main" },
  }),
);

// post.ts program
const post = Checkout.cleanup();
```

An action that exposes a checkout-compatible interface instead reads
`Checkout.fromInputs()` and merges `Checkout.inputs()` into its `action.yml`;
`persist-credentials: true` is `"job"` and `false` is `"none"`. Every boolean input
reads as the stock action reads it: true only for a case-insensitive `true`, false
for anything else, and an empty value takes the stock in-code default, which for
`persist-credentials` is false (an unsupplied input arrives as the manifest's
`true`).

## Requirements and failures

`checkout` requires `Scope`, `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`,
`SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and
`ActionLogger`. `Action.run` already provides all but `Git`: add `Git.layer` as the
extra layer. `Git.layer` itself needs `ChildProcessSpawner`, `FileSystem` and `Path`,
which `Action.run`'s platform layer supplies; never provide them to a `Git` call. The repository's object format and default branch come from a client the
checkout builds from its own token against its own server (a GHES `serverUrl` derives
the API base from it), as the stock action does; a `GitHubClient` provided in the
program is used only when the checkout has no token (an `Ssh` auth without one).

It requires a modern git and checks the version once up front, failing
`CheckoutGitTooOldError` before any other git runs. The other typed failures are one
class per reason: `CheckoutRefNotFoundError`, `CheckoutCommitMismatchError`,
`CheckoutAuthError`, `CheckoutPathError` (a `path` that leaves the workspace) and
`CheckoutDefaultBranchError` (its `detail` the API's or `ls-remote`'s reason),
`CheckoutUnqualifiedRefPinError`, `CheckoutStateKeyInUseError` and
`CheckoutServerUrlError` (a `serverUrl`, `github-server-url` or
`GITHUB_SERVER_URL` that is not an absolute `http` or `https` URL; a bare host
such as `ghe.example.com` is refused, not given `https://`, so write the scheme), plus
the git errors `@effected/git` already classifies. On a `Default` checkout, a
`CheckoutRefNotFoundError` or `CheckoutCommitMismatchError` names the branch the
default resolved to (`refs/heads/main`), and so does the red fetch step.
Recover from one with `Effect.catchTag`.

## The log

A checkout is one phase, `Checkout <owner>/<name> @ <ref>`, with one step per piece
of work: version, fetch, checkout, credentials. A green run is a few result lines; a
red one shows the failing git command and its output without a click. The detail of
each step is the `@effected/git` Debug transcript, so a checkout you rebuild from
`Git` members under your own `ActionLogger.step` gets the same one (see
[action reporting](../reporting.md)). The token is masked before any git runs and never reaches an
argv or `.git/config`.
