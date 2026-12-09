---
"@effected/github-actions": minor
---

## Breaking Changes

### `Checkout` is a service

`Checkout` is now a `Context.Service`. The statics `Checkout.checkout(options)` and `Checkout.cleanup(options?)` are removed with no shim: both are members of the service value, so a program asks for `Checkout` instead of carrying the git, filesystem and runtime requirements itself.

`checkout` now requires only `Scope`. A program that calls it requires `Checkout`, and the entry provides `Checkout.layer`. That layer requires `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`, `SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and `ActionLogger`. It is not part of `ActionRuntime.layer`, so pass it as `Action.run`'s `layer`, with `Git.layer` beneath it. `Checkout.fromInputs`, `Checkout.inputs` and `Checkout.writeOutputs` are unchanged statics.

**Migration:**

```ts
import { Action, Checkout } from "@effected/github-actions";
import { Git } from "@effected/git";
import { Effect, Layer } from "effect";

const layer = Checkout.layer.pipe(Layer.provide(Git.layer));

const main = Effect.scoped(
  Effect.gen(function* () {
    const checkout = yield* Checkout;
    yield* checkout.checkout(yield* Checkout.fromInputs());
  }),
);
Action.run(main, { layer });

// post entry: was `Checkout.cleanup()`
const post = Checkout.use((checkout) => checkout.cleanup());
Action.run(post, { layer });
```

* Replace `Checkout.checkout(options)` with `(yield* Checkout).checkout(options)`
* Replace `Checkout.cleanup()` in the post entry with `Checkout.use((checkout) => checkout.cleanup())`
* Pass `Checkout.layer.pipe(Layer.provide(Git.layer))` as `Action.run`'s `layer`

Closes #1632.

### `Checkout` reads the remote with git, not the GitHub API

A checkout no longer calls the GitHub REST API. The default branch and the repository's object format both come from one `git ls-remote --symref` of the remote, run with the same credential and transport as the fetch. `Checkout` no longer imports `@effected/github`, so an action that only checks out bundles no REST client and no octokit, and `Checkout.layer` no longer requires `HttpClient`.

What a caller can observe:

* A `GitHubClient` provided around a `checkout` call is no longer consulted
* A wiki repository lands on its remote's real `HEAD`; the hard-coded `master` fallback is gone
* A remote with no commits, or whose `HEAD` names a missing branch, fails `CheckoutDefaultBranchError` before the repository is initialised, leaving no `.git` and no credential file behind
* A failed listing fails the checkout with git's own error; it is no longer logged and ignored
* The log line `Retrieving the default branch name` is gone; the listing appears in the prepare step's transcript
* A full pinned commit still decides the object format from its length and lists nothing
* `CheckoutDefaultBranchError` carries `access` (`"authentication"`, `"not-found"` or `"unreachable"`) when git reported one for the failed listing

`CheckoutAuth.Ssh`'s `token` is still read: it is masked and written as the extraheader for HTTPS remotes and submodules on the same server.

A checkout bundle no longer carries the YAML engine either: `ActionManifestInput`, which `Checkout.inputs` builds, moved to a module with no `@effected/yaml` edge. Its export and shape are unchanged. An entry that imports only `Checkout` went from 178 bundled modules to 159.

### `ActionEnvironmentShape` has two more members

`ActionEnvironmentShape` gains `pickGitHub` and `pickRunner`. Code that builds the shape by hand stops compiling until it supplies both. Build a double with `ActionEnvironment.makeTest` or `ActionEnvironment.layerTest`, which supply every member.

### `GitHubMarkdown.code` turns a line ending into a space

A line ending inside `GitHubMarkdown.code` text is now written as a space, which is how Markdown renders one inside a code span. Before, it was kept, and `GitHubMarkdown.table` turned it into a `<br>` that GitHub shows as text inside code.

### `OidcTokenError` splits `requestFailed`

`OidcTokenError`'s `reason` no longer has `"requestFailed"`. It is now `"unreachable"` when no answer came back from the runner's token service (`cause` says why) and `"refused"` when it answered with a non-2xx status, which is on `status` exactly when `reason` is `"refused"`. A caller can retry `"unreachable"` and a `"refused"` 5xx, and stop on a 4xx.

* Replace a comparison with `"requestFailed"` by `"unreachable"`, or by `"refused"` with a `status` check

### `CheckoutDefaultBranchError` and `CheckoutServerUrlError` carry a required field

`CheckoutDefaultBranchError` has a required `reason`: `"noHead"` when the remote answered and names no default branch, `"listingFailed"` when the listing itself failed. `CheckoutServerUrlError` has a required `origin`: `"option"` when the caller passed `serverUrl`, `"runner"` when the value came from the runner's own `GITHUB_SERVER_URL`. Code that constructs either error, in a test double for instance, must supply the field.

### `Action.run` interrupts the program on `SIGINT` and `SIGTERM`

While the program runs, the first `SIGINT` or `SIGTERM` now interrupts it, so every scope it opened closes and its finalizers run before the process exits: a child process spawned through core's `ChildProcessSpawner` is terminated, a credential cleanup held in a scope runs, and the run layer is released. Before, a cancelled job ended the process at once and no finalizer ran.

* A run interrupted by a signal sets `process.exitCode` to `130` for `SIGINT` and `143` for `SIGTERM`, keyed on the first signal received. A failure still sets `1`.
* An interruption and nothing else is logged as one plain line, not an `::error::` annotation, because the runner reports the cancellation itself. A signalled run that also failed for another reason gets the usual `::error::` line and still exits with the signal's code.
* A second signal does not restart or abandon the interruption; it only logs that the finalizers are still running.
* Both listeners are removed when the run ends, on every path.
* A job cancellation gives the process about 7.5 seconds after `SIGINT` before `SIGTERM`, and about 2.5 seconds more before the runner kills the process tree, so keep a finalizer short.

**Migration:** nothing to change unless an action relied on a signal killing the process with no cleanup, or installs its own `SIGINT` or `SIGTERM` handler. To keep Node's default disposition:

```ts
Action.run(main, { layer, interruptOnSignal: false });
```

### `ActionLogger.command` has a wider error and an overloaded signature

The collecting form's error union is now `PlatformError | CommandOutputLimitError` (see below), and `command` is an overloaded method rather than a single arrow function. Code that annotates or narrows the error as `PlatformError` alone no longer compiles; handle `CommandOutputLimitError` or let it propagate.

## Features

### `ActionLogger.command` options

* `collect: false` logs every line and keeps nothing: the result is `{ exitCode }`, and memory stays bounded by the longest single line however much the child writes. The default `collect: true` is unchanged and still resolves `{ exitCode, stdout, stderr }`.
* `drain` sets how long reading continues after the child exits, 10 seconds by default. A background grandchild that inherited the child's stdout or stderr holds the pipe open for as long as it lives, and reading stops once `drain` has passed. `Duration.infinity` reads until both pipes close.
* `CommandOutputLimitError` is raised by the collecting form when one stream grows past the longest string V8 can hold. It was a defect before. Run the command again with `collect: false` to log the output without keeping it.
* New exported types `ActionCommandOptions`, `ActionCommandExit` and `ActionCommandResult`.

```ts
import { ActionLogger } from "@effected/github-actions";
import { ChildProcess } from "effect/process";

// Logs every line; keeps none of the output.
const build = ActionLogger.command(ChildProcess.make("npm", ["run", "build"]), { collect: false });
```

### Checkout test doubles

* `Checkout.recording(answer?)` returns `{ layer, checkouts(), cleanups() }`. It journals the `CheckoutOptions` of each call and answers with the `CheckoutResult` you supply, fails with the error you supply, or succeeds with a placeholder result. Nothing touches git or the filesystem.
* `Checkout.makeTest(overrides?)` and `Checkout.layerTest(overrides?)` build a double whose unstubbed members die rather than pretend a checkout happened.
* New exported types `CheckoutShape` and `RecordingCheckout`.

### `Checkout.classify`

`Checkout.classify(error)` sorts any failure of `checkout` into one of six kinds, so a caller switches on a closed union instead of `_tag` strings across several packages' error classes:

```ts
type CheckoutFailureKind = "notFound" | "commitMismatch" | "auth" | "options" | "runner" | "git";
```

`CheckoutFailure` is the exported union `checkout` fails with, and `Checkout.recording` accepts any member of it as its answer.

A `GitCommandError` or `CheckoutDefaultBranchError` that carries `access` is sorted by it: `"authentication"` is `"auth"`, `"not-found"` is `"notFound"` and `"unreachable"` is `"git"`. With no `access`, a `CheckoutDefaultBranchError` is `"notFound"` when the remote names no `HEAD` and `"git"` when the listing failed. A `CheckoutServerUrlError` is `"options"` when the caller supplied the URL and `"runner"` when the runner did.

### `ActionEnvironment.pickGitHub` and `pickRunner`

`pickGitHub(...keys)` and `pickRunner(...keys)` read only the named fields of the GitHub and runner contexts, and fail only for a variable the caller asked for. `github` and `runner` still read every field.

```ts
const { workspace } = yield* environment.pickGitHub("workspace");
const { temp, os } = yield* environment.pickRunner("temp", "os");
```

A test makes a read fail through the double's overrides: `ActionEnvironment.layerTest({ GITHUB_WORKSPACE: "" })` unsets the variable, and a value the context cannot decode makes it malformed. Every member then fails with the real `ActionEnvironmentError`.

### `ActionInput.trimmed` and `trimmedRedacted`

`ActionInput.trimmed(name)` reads a string input with surrounding whitespace removed and treats a blank value as absent, so `Config.withDefault` and `Config.option` apply to a whitespace-only input. `ActionInput.trimmedRedacted(name)` does the same for a secret: the value is trimmed before it is wrapped, so a whitespace-only token is absent, not a present secret. `ActionInput.string` and `ActionInput.redacted` are unchanged.

### `TestOidcRunner`

`TestOidcRunner.make(options?)` is an in-memory runner token endpoint for tests that run the live `OidcTokenIssuer.layer` end to end. It returns the two environment values the issuer reads, an `HttpClient` layer answering the token-request route (bearer check, audience, a distinct token per mint) and the `TestIssuer` that signs, created under `ActionsOidc.issuer` so `ActionsOidc.verify` accepts the result. An entry that does not import it bundles none of it.

`handle(request)` answers a web-standard `Request` with a `Response`, matching on the path alone, so a suite that runs a built bundle as a child process mounts it on a loopback server of its own. `httpClient` is built over the same handler.

Signing is real asynchronous work. A test that advances `TestClock` across a token request needs real time between adjustments, or runs under `it.live`.

### `OidcTokenIssuer.layerUnmasked`

`OidcTokenIssuer.layer` registers each token with the runner by writing an `::add-mask::` line to stdout. That line prints the token in clear once the runner has stopped parsing the step's commands, which a child process sharing the action's stdout can cause by printing `::stop-commands::` and never resuming. `OidcTokenIssuer.layerUnmasked` is the same issuer without the mask line, for an action that lets other processes write to its stdout. It does not require `ActionOutputs`.

The token stays `Redacted`. What is given up: the runner no longer redacts the token if anything else in the step prints it.

### `GitHubMarkdown.text`

`GitHubMarkdown.text(value)` escapes arbitrary text so it renders as exactly the characters given, in a paragraph, a heading, a list item, a table cell or link text. Use it for text you did not write. It cannot stop GitHub linking an email address, an `@mention`, `#123` or `:emoji:`; put text that must not link through `GitHubMarkdown.code`.

### `ActionEnvironment.all`

`ActionEnvironment` gains `all`: every variable as a child process would inherit it, verbatim and empty values included, with any enclosing `withEnv` merged over the snapshot. It is the starting point for building a child's environment by removal.

### `ChildEnv.withhold`

`ChildEnv.withhold(base, { names?, prefixes?, set?, platform })` builds a child's whole environment by removal and returns `{ env, extendEnv: false }`, so spread the pair into the command options. Removal is the only way to unset a variable for a child: overriding it to an empty string still leaves the name set. On `win32` names and prefixes match whatever their casing.

`set` adds, replaces or removes variables on the environment after the withheld ones are taken out. A string value sets the variable and may re-grant a withheld name; an `undefined` value removes it. On `win32` a name matches whatever its casing and is written under the spelling the environment already holds, so the child never receives two variables that differ only in case.

`ChildEnv.actionPrivate` is the ready-made set of what the runner sets for an action alone: `ACTIONS_RUNTIME_TOKEN`, `ACTIONS_RUNTIME_URL`, `ACTIONS_CACHE_URL`, `ACTIONS_RESULTS_URL`, `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, `ACTIONS_ID_TOKEN_REQUEST_URL`, and the prefixes `INPUT_` and `STATE_`.

`ChildEnv.runnerFiles` names the runner's seven file-command variables (`GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`, `GITHUB_ARTIFACTS` and `GITHUB_ARTIFACTS_LIST`). They are not in `actionPrivate`, because a child is often meant to write them; add them to `names` for a child that has no business in the step's outputs.

```ts
import { ActionEnvironment, ChildEnv } from "@effected/github-actions";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

const command = Effect.gen(function* () {
  const environment = yield* ActionEnvironment;
  const child = ChildEnv.withhold(yield* environment.all, {
    ...ChildEnv.actionPrivate,
    names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
    platform: process.platform,
    set: { CI: "true" },
  });
  return ChildProcess.make("npm", ["test"], child);
});
```

New exported types `WithheldEnv`, `WithheldVariables` and `WithholdOptions`.
