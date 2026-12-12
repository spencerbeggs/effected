# Checking a repository out: the `Checkout` service

`Checkout` rebuilds the stock `actions/checkout` on `@effected/git`, so an action
can encapsulate the standard checkout (no separate workflow step) or rebuild it
from the kit's parts. It is exported from the `@effected/github-actions` root
beside `ActionLogger`. It is a service: a program asks for it with
`yield* Checkout`, the entry provides `Checkout.layer`, and a test provides a
double.

Two service members:

- **`checkout.checkout(options)`** — does the checkout and resolves a
  `CheckoutResult` (`ref`, `commit`, `path`, `repository`). It sets no action
  outputs itself, and it requires only a `Scope`.
- **`checkout.cleanup({ stateKey? })`** — the `post` entry's one call. It reads
  what a `"job"` checkout recorded and removes everything it wrote.

`Checkout.checkout(...)` and `Checkout.cleanup(...)` do not exist: both are
members of the service value, so write `const checkout = yield* Checkout` first,
or `Checkout.use((checkout) => checkout.cleanup())` for a one-call program.

Three statics on the class, which need no layer:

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
`user` (default `git`) and an optional token, configured beside the key so that an
`https` remote of the same server (a submodule, say) authenticates too.

`CheckoutAuth` and `CheckoutRef` are tagged unions, and a value is a plain object
carrying its `_tag`: `{ _tag: "Token", token }`, `{ _tag: "Branch", name: "main" }`.
Neither has a `CheckoutRef.Ref(...)` constructor; `CheckoutRef.cases.Ref.make({ ref })`
builds the same object when you want a function.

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

`retry` is a `Schedule` for the network steps: the remote listing, the fetch and
the LFS fetch. The default is the stock action's, three attempts with a random 10
to 20 second delay between them. A refused call, a missing ref and refused
credentials are never retried, whatever the schedule: a credential the remote
refused fails `CheckoutAuthError` on the first attempt of any of the three
steps. A bare HTTP 403 is the exception: GitHub also answers one when it is
throttling, so it is retried, and fails `CheckoutAuthError` only once the
retries are spent. A test of a failing remote passes
`retry: Schedule.recurs(0)`, so it ends at the first failure instead of waiting
out the delays. A bundle test runs the built action as a child process, which
nothing outside the action can reach with an option, so an action that wants
such a test reads the schedule from one of its own inputs and passes it here.

The runner variables `checkout` reads, through `ActionEnvironment`:
`GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`,
`GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`, each required;
`GITHUB_EVENT_PATH`, required under `pull_request_target` and `workflow_run`;
and, where present, `GITHUB_SERVER_URL` (else `https://github.com`), `RUNNER_OS`,
`HOME` (or `USERPROFILE`), and for an SSH key `PATH` and, on Windows,
`USERDOMAIN` and `USERNAME`. A local run outside a runner seeds those and no
more.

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
action that uses `"job"` must call the service's `cleanup()` in its `post` entry**; without
one the credentials stay on the runner for the rest of the job. A `"job"` checkout
saves its record under `stateKey` before any fetch, so cleanup works after a failed
or cancelled run. The runner keeps one value per key, so give each `"job"` checkout
of a different path its own `stateKey` and call `cleanup({ stateKey })` for
each; a second one under a key already in use fails `CheckoutStateKeyInUseError`
before it writes anything. `cleanup` never fails (every failure becomes a warning) and is
uninterruptible.

```ts
// The layer both entries pass to Action.run
const CheckoutLive = Checkout.layer.pipe(Layer.provide(Git.layer));

// main.ts program
const checkout = yield* Checkout;
const checkedOut = yield* Effect.scoped(
  checkout.checkout({
    auth: { _tag: "Token", token: Redacted.make(token) },
    credentials: "job",
    ref: { _tag: "Branch", name: "main" },
  }),
);

// post.ts program
const post = Checkout.use((checkout) => checkout.cleanup());

// each entry
await Action.run(program, { layer: CheckoutLive });
```

An action that exposes a checkout-compatible interface instead reads
`Checkout.fromInputs()` and merges `Checkout.inputs()` into its `action.yml`;
`persist-credentials: true` is `"job"` and `false` is `"none"`. Every boolean input
reads as the stock action reads it: true only for a case-insensitive `true`, false
for anything else, and an empty value takes the stock in-code default, which for
`persist-credentials` is false (an unsupplied input arrives as the manifest's
`true`).

## Requirements and failures

A program that checks out requires `Checkout`, and `checkout` itself adds `Scope`.
`Checkout.layer` requires `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`,
`SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and
`ActionLogger`, and no HTTP or GitHub API client. `Action.run` already provides
all but `Git`, and
`ActionRuntime.layer` does not include `Checkout`, so pass
`Checkout.layer.pipe(Layer.provide(Git.layer))` as `Action.run`'s `layer`. Use
`Layer.provideMerge(Git.layer)` instead when the program also calls `Git`
itself. `Git.layer` needs `ChildProcessSpawner`, `FileSystem` and `Path`, which
`Action.run`'s platform layer supplies; never provide them to a `Git` call.

The layer resolves those nine services once, when it is built. Everything else is
read at each call: an enclosing `ActionEnvironment` `withEnv`, `Git.withRunOptions`,
and the current span and log level. To swap one of the nine for a single call,
build a second `Checkout.layer` over the replacement; `Effect.provideService`
around the call does not reach it.

The checkout reads the remote with git, never the GitHub API, so checking out
bundles no API client. The default branch is the remote's `HEAD`, and a new
repository's object format (SHA-1 or SHA-256) is a pinned full commit's length,
else that of an object id the remote lists. Both come from at most one
`git ls-remote --symref`, run with the checkout's own credentials; a checkout
pinned to a full commit lists nothing. Unlike the stock action, a wiki gets its
remote's real `HEAD` rather than `master`, and a remote with no commits fails
`CheckoutDefaultBranchError` before anything is written.

It requires a modern git and checks the version once up front, failing
`CheckoutGitTooOldError` before any other git runs. The other typed failures are one
class per reason: `CheckoutRefNotFoundError`, `CheckoutCommitMismatchError`,
`CheckoutAuthError`, `CheckoutPathError` (a `path` that leaves the workspace) and
`CheckoutDefaultBranchError` (its `reason` `"noHead"` with the `detail` `the
remote names no HEAD`, or `"listingFailed"` with what git said),
`CheckoutUnqualifiedRefPinError`, `CheckoutStateKeyInUseError` and
`CheckoutServerUrlError` (a `serverUrl`, `github-server-url` or
`GITHUB_SERVER_URL` that is not an absolute `http` or `https` URL, its
`origin` `"option"` for the caller's value and `"runner"` for the runner's; a bare host
such as `ghe.example.com` is refused, not given `https://`, so write the scheme), plus
the git errors `@effected/git` already classifies. On a `Default` checkout, a
`CheckoutRefNotFoundError` or `CheckoutCommitMismatchError` names the branch the
default resolved to (`refs/heads/main`), and so does the red fetch step.
Recover from one with `Effect.catchTag`.

The whole error channel is `CheckoutFailure`. When a step only needs to know what
kind of failure it was (to word a message, or choose an exit), coarsen it with
`Checkout.classify` instead of matching `_tag` strings: it maps every member to
one `CheckoutFailureKind`, `"notFound"`, `"commitMismatch"`, `"auth"`,
`"options"`, `"runner"` or `"git"`, and reads a `GitCommandError`'s `access`
(refused credentials are `"auth"`, a missing repository `"notFound"`, an
unreachable host `"git"`). A `CheckoutDefaultBranchError` carries the same
`access` when listing the remote failed, and is read the same way: a host it
could not reach is `"git"`, not `"notFound"`. Without an `access` reading its
`reason` decides: `"noHead"`, a remote that answered and names no `HEAD`, is
`"notFound"`, and `"listingFailed"`, a listing that failed for a reason git's
stderr does not name (a TLS error, a timeout, a spawn failure), is `"git"`,
since nothing says the repository is missing. Refused credentials on that
listing, the fetch or the LFS fetch fail `CheckoutAuthError`. A `CheckoutServerUrlError` reads its
`origin`: a `serverUrl` the caller passed is `"options"`, and the runner's
own `GITHUB_SERVER_URL`, used when the caller passed none, is `"runner"`.

```typescript
// CheckoutStepError is the action's own error class, with a `kind: CheckoutFailureKind` field.
const checkedOut = checkout.checkout(options).pipe(
  Effect.mapError((cause) => new CheckoutStepError({ kind: Checkout.classify(cause), cause })),
);
```

It is total over the union, so a new failure the checkout can raise lands in a
kind without a change on your side.

To print a failure, use **`Checkout.show(error)`**: one line for any member,
neutralized with `CommandNeutralizer.text`, so no runner parser reads it as a
workflow command and you may write it to the log or an error annotation
yourself. In a job summary it is still live Markdown (an `@mention`, a `#123`
or emphasis renders), so put it in `GitHubMarkdown.code` or
`GitHubMarkdown.text` there. Do not pick between a
`GitCommandError`'s `display` and every other member's `message` yourself;
`show` already does, and a `NotARepositoryError` or `UnknownRefError` becomes a
line naming no directory. The checkout scrubs the token and its base64
`x-access-token` basic credential from the git text of every member before it
fails, and masks both (and an SSH key) before the phase heading and before any
git runs, so no printed line can precede its mask.

```typescript
const checkedOut = checkout.checkout(options).pipe(
  Effect.tapError((cause) => Effect.logError(`Checkout failed: ${Checkout.show(cause)}`)),
);
```

## Testing a program that checks out

Provide a double, never real `git`. A program's test asserts which checkout it
asked for and what it did with the answer; the checkout itself is the kit's to
test.

- **`Checkout.recording(answer?)`** returns `{ layer, checkouts(), cleanups() }`.
  It journals the `CheckoutOptions` of every `checkout` call and the options of
  every `cleanup` call, in order. Pass a `CheckoutResult` and every checkout
  succeeds with it; pass one of the errors and every checkout fails with it;
  pass nothing and it succeeds with a placeholder (`acme/example`, a commit of
  forty zeros, the requested `path`, `ref` `""`). Bind the result to a `const`
  and provide its `layer` once: each call makes a fresh journal.
- **`Checkout.layerTest(overrides?)`** is the override-and-die double: an
  unstubbed member dies naming itself. Use it when the answer depends on the
  call, such as two checkouts that resolve differently.

```ts
const recorder = Checkout.recording(new CheckoutRefNotFoundError({ ref: "refs/heads/gone" }));
const exit = yield* Effect.exit(Effect.provide(program, recorder.layer));
assert.strictEqual(recorder.checkouts()[0]?.credentials, "action");
```

The token in a recorded `auth` is still `Redacted`. `Checkout.fromInputs` needs no
double of its own: it reads through `ActionEnvironment`, so
`ActionEnvironment.layerTest` with `INPUT_*` overrides drives it.

## The log

A checkout is one phase, `Checkout <owner>/<name> @ <ref>`, with one step per piece
of work: version, fetch, checkout, credentials. A green run is a few result lines; a
red one shows the failing git command and its output without a click. The detail of
each step is the `@effected/git` Debug transcript: each git command's argv, exit code,
duration and stream sizes, never what git printed. git's text reaches the log only
from the checkout itself: a step that fails with a git error writes the output's last
2000 characters (`messageWithOutput()`), scrubbed and neutralized, beneath its red
line through `Console`, and a recovered failure writes it beneath its warning. An
error that carries no output, such as `UnknownRefError` for a ref the remote lacks,
writes nothing there, so git's `couldn't find remote ref` line does not appear. A
checkout you rebuild from `Git` members under your own `ActionLogger.step` gets the
same transcript but not the tail: write `error.messageWithOutput()` through
`Console` yourself, never through `Effect.log*`, whose line becomes an event of the
span it runs in (see [action reporting](../reporting.md)). The token is masked before any git runs and never reaches an
argv or `.git/config`.
