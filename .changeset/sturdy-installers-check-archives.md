---
"@effected/github-actions": minor
---

## Breaking Changes

### `OidcTokenError` is a union of two classes

`OidcTokenError` is now `OidcTokenRefusedError | OidcTokenFailedError`. Both members keep `_tag: "OidcTokenError"`, so `Effect.catchTag("OidcTokenError", …)` still catches both, and a `switch` on `reason` tells them apart. `OidcTokenRefusedError` is `reason: "refused"` with a required `status: number`; `OidcTokenFailedError` holds the other five reasons and has no `status`.

The name `OidcTokenError` is also a value: `new OidcTokenError({ … })` builds the member its `reason` names, and `instanceof OidcTokenError` holds for both. What stops compiling or changes:

* `new OidcTokenError({ reason: "refused" })` without `status` no longer compiles, and neither does a `status` on any other reason
* A class that extends `OidcTokenError` no longer compiles: it is not a class any more
* `error.name` is the member class's name, `OidcTokenRefusedError` or `OidcTokenFailedError`

**Migration:** pass the status on every `refused` and drop it elsewhere. Test `_tag`, `reason` or `instanceof OidcTokenError` instead of `error.name`. Wrap the error in your own instead of extending it. Replace a hand-written retry check with `OidcTokenError.isTransient(error)`, which is true for `unreachable` and for `refused` with a 429 or a 5xx. A schema of your own that carries the error can use `OidcTokenError.schema`.

```ts
import type { OidcTokenError } from "@effected/github-actions";

const describe = (error: OidcTokenError): string => {
  switch (error.reason) {
    case "refused":
      return `refused ${error.status}`; // `status` is a number here
    default:
      return error.reason;
  }
};
```

Closes #1642.

### `ToolInstallerError` has three more reasons

`ToolInstallerError.reason` gains `"integrityMismatch"` (a `sha256` the download did not hash to, with `expected` and `actual`), `"integrityUnverifiable"` (a `sha256` that is not 64 hex digits, or a download that could not be read back to hash) and `"layoutUnexpected"` (an archive that does not hold the binary where `subdirectory` says, or a binary that links out of the entry). An exhaustive `switch` on `reason` must add all three cases.

### A checkout fails at once when its credentials are refused

`checkout` no longer retries a refused credential. The remote listing, the fetch and the LFS fetch each fail `CheckoutAuthError` on the first attempt, under the default schedule and under a `retry` of your own. A bare HTTP 403 is still retried, because GitHub also answers one when it is throttling, and fails `CheckoutAuthError` once the retries are spent. A refused credential in the LFS fetch used to fail `GitCommandError`, and so did a fetch refusal git reported without one of its usual phrases; both are `CheckoutAuthError` now.

### An npm pin with an integrity is never answered by the runner's own npm

`PackageManagerInstaller.install` used to answer an npm pin from the npm already on the runner whenever the version matched. A pin that carries an integrity, in its tail or through the `integrity` option, is now downloaded, verified and cached, and answers `source: "tool-cache"` with `verified: true`. A pin with no integrity keeps the runner's npm.

### `PackageManagerInstallerError` tells "could not verify" from "did not match"

`PackageManagerInstallerError.reason` gains `"integrityUnverifiable"`: a malformed `integrity` option, a `nativeIntegrity` entry or registry record with no usable hash, a registry record that cannot be read, or a download that cannot be hashed. These used to arrive as `integrityMismatch`, which now means only that a digest you supplied disagreed. The error also gains an optional `artifact`, `"package"` or `"native"`, naming which download was being checked. An exhaustive `switch` on `reason` must add the new case.

### A tool-cache hit is checked against the pin's integrity

`PackageManagerInstaller.install` used to answer a tool-cache hit without looking at the pin's integrity. An install that verifies a digest now records it in the entry, in `.effected-integrity.json`. A later call that carries an integrity takes the entry only when the record matches, and reinstalls over it otherwise. On a runner with a persistent tool cache, the first such call after upgrading downloads again. A call with no integrity is unchanged. The record is a note of what was verified at install time, not a fresh hash of the entry.

### `ActionCache.restore` and `save` say more about what happened

`restore` answers `Option<ActionCacheHit>`, where it answered the matched key as a string. A hit is `{ matchedKey: Option<string>, exact: boolean }`. `exact` is `true` only when the service named the primary key; a hit the service did not name is `exact: false` with no `matchedKey`, where it used to be reported as the primary key. `save` answers `"written"` or `"exists"`, where it answered nothing, so a caller can tell its own write from an entry another job saved first.

**Migration:** read `hit.matchedKey` and `hit.exact` where you compared the string to your key, and save again when `exact` is `false`.

```ts
import { ActionCache } from "@effected/github-actions";
import { Effect, Option } from "effect";

const restoreStore = (paths: ReadonlyArray<string>, key: string, restoreKeys: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const cache = yield* ActionCache;
    const hit = yield* cache.restore(paths, key, restoreKeys);
    return Option.isSome(hit) && hit.value.exact ? "exact" : "save-after";
  });
```

### Cache calls are bounded in time

`ActionCacheError.reason` gains `"timedOut"`, and an exhaustive `switch` must add it. Each attempt of a cache service call now gives up after 30 seconds and is retried, and a blob transfer that stops moving for a minute is retried; a slow transfer that keeps moving is left alone. Before, a connection that was accepted and never answered held one call for minutes per attempt. `restore` and `save` take options: `timeout` bounds the whole call and fails `timedOut`, `requestTimeout` and `stallTimeout` change the two defaults.

### `ToolInstallerShape` has a required `provisionArchive`

Code that builds the shape by hand stops compiling until it supplies `provisionArchive`. Build a double with `ToolInstaller.makeTest` or `ToolInstaller.layerTest` instead.

## Features

### `ToolInstaller.provisionArchive`

Installs a tool that ships as an archive in one call: cache lookup, download, extract and cache, answering `{ directory, binDir }` like `provisionFile`. A cache hit counts only when it holds the binary, the archive is checked before anything is cached, and an interrupted run never leaves a partial entry. `subdirectory`'s first segment is the archive's wrapper directory, whose contents become the cached entry; the rest locates `binDir` inside it. `format` is `"tar"` (gzipped) or `"zip"`. The fields match what `RuntimeDistribution` from `@effected/runtimes/distribution` returns, so its result spreads straight in:

```ts
import { ToolInstaller } from "@effected/github-actions";
import { RuntimeDistribution, RuntimeHost } from "@effected/runtimes/distribution";
import { Effect, Option } from "effect";

const installNode = (version: string) =>
  Effect.gen(function* () {
    const host = Option.getOrThrow(RuntimeHost.fromProcess(process.platform, process.arch));
    const distribution = yield* RuntimeDistribution.resolve("node", { version, ...host });
    const installer = yield* ToolInstaller;
    const { binDir } = yield* installer.provisionArchive({ tool: "node", version, ...distribution });
    return binDir;
  });
```

### SHA-256 verification for downloads

`download`, `provisionFile` and `provisionArchive` take an optional `sha256` (64 hex digits, either case). The file on disk is hashed before it is extracted or cached. A mismatch removes the download and fails `integrityMismatch` with `expected` and `actual`.

### A tool-cache model in the `ToolInstaller` double

`ToolInstaller.makeTest` and `layerTest` take a second argument, `{ cached: [{ tool, version, files? }] }`, which seeds the double's tool cache. A test can then cover a cache hit, or an entry that exists without its binary. New types `ToolInstallerTestEntry` and `ToolInstallerTestOptions`.

### `Checkout.show`

`Checkout.show(error)` turns any checkout failure into one line you can safely log, annotate or put in a summary. It holds no token, nothing in it can be read as a workflow command, and every line break, U+2028, U+2029 and NEL included, is folded to a space. For `NotARepositoryError` and `UnknownRefError` the line does not name the directory; the error's own `message` does. The checkout now also removes the token and its base64 `x-access-token:` credential from the git text in every error it fails with. Closes #1639.

### `CheckoutOptions.retry`

A `retry` schedule overrides the default retry for the remote listing, the fetch and the LFS fetch. `Schedule.recurs(0)` makes a test of a failing remote stop at the first failure. Closes #1643.

### `verified` on an installed package manager

Both results of `PackageManagerInstaller.install` carry `verified`. It is `true` only when you supplied an integrity for the package and this answer was checked against it: a fresh download that hashed to it, or a cache hit whose record matches. The runner's own npm is always `false`. For pnpm the pin's integrity covers the wrapper package; the native binary is checked against `nativeIntegrity` when given, otherwise against the registry's own record, and neither moves `verified`.

### `ChildEnv.withhold` can prepend to `PATH`

`withhold` takes `prependPath: [...]`, applied after `set` to whatever `PATH` the child would otherwise get. Use it in place of `ChildEnv.withhold(ChildEnv.prependPath(...).env, …)`, which gives the child an environment of one variable.

### A tool-cache model in the `PackageManagerInstaller` double

`PackageManagerInstaller.makeTest` and `layerTest` take a second argument, `{ cached: [{ name, version, files?, verified? }] }`. A seeded entry goes through the same hit check as the live layer, so a test can cover a hit, a wrong layout, and an entry with or without a matching integrity record. New types `PackageManagerInstallerTestEntry` and `PackageManagerInstallerTestOptions`.

### Literal cache paths and safe key segments

* `ActionCache.literalPath(path)` escapes a path so its glob characters are read literally. Use it for a directory you were handed, such as a home directory that contains `[`
* `CacheKey.encodeSegment(value)` encodes a value so it cannot make one key a restore-key prefix of another. A `-` inside a segment does: the rung for `pnpm@12.10.1` also matches entries of `pnpm@12.10.1-beta.1`

### Test and wiring helpers

* `ActionManifest.runnerInputsStrict(manifest, supplied)` builds the runner's input variables like `runnerInputs`, but returns a `Result` that fails with `ActionManifestUndeclaredInputsError` (carrying `names`) when `supplied` names an input `action.yml` does not declare
* `Action.layerStepDebug` is the layer `Action.run` provides under `RUNNER_DEBUG=1`, for a test that runs a program as if step debugging were on
* `TestOidcRunner` gains `envFor(origin)` for a test server that mounts `handle`, `tokens()` listing the minted tokens in order, and a `presign` option on `make` that signs tokens up front so a retry test can run under `TestClock`. New types `TestOidcRunnerEnv` and `TestOidcRunnerOptions`
* `ChildEnv.actionAndStepPrivate` is `actionPrivate` plus `runnerFiles`, for a child that must not write the step's outputs, environment, `PATH`, state or summary. `actionPrivate` alone leaves those five files writable
* `OidcTokenError.isTransientStatus(status)` is the status rule inside `isTransient`: 429 or any 5xx
* `ToolInstallerTestOptions` takes `arch` and `root`, so a test can seed the tool-cache path the live layer would use on a given runner. The double defaults to `process.arch`; the live layer reads `RUNNER_ARCH`
* `CommandNeutralizer` is re-exported from `@effected/github-actions`, beside `WorkflowCommand`
* The TSDoc of `Action.run` and `ActionLogger.command` points to `OidcTokenIssuer.layerUnmasked` for an action whose child processes share its stdout

Closes #1652, #1641 and #1640.

## Bug Fixes

### `ActionLogger.command` cuts an over-long line instead of dying

A child line longer than 1 MiB (1,048,576 UTF-16 code units) used to end the run with a defect. It is now logged as several detail lines, each continuation starting with `↪` (U+21AA) and a space, and each piece is neutralized on its own. The collected `stdout` and `stderr` are not cut. With `collect: false`, the memory one stream holds is bounded by the line limit. Closes #1634.

### `ToolInstaller` cleans up after itself

* Downloads and default extract destinations go under `RUNNER_TEMP`, or the OS temp directory when it is unset
* A `download` that fails, times out, fails its digest check or is interrupted removes its file. A successful one leaves the file for the caller
* `provisionFile` and `provisionArchive` remove their download however the call ends
* Every cache entry directory is mode `0o755` off Windows
* A cache hit whose binary is a symlink out of the entry counts as foreign and is reinstalled over. An archive whose binary links out of the entry fails `layoutUnexpected`. Links that stay inside the entry, such as Node's `bin/npm`, are kept

### A child that ignores SIGTERM no longer holds a step open

The `tar`, `zip`, `unzip`, PowerShell, `icacls` and `npm --version` children the kit spawns are killed five seconds after an interrupted or timed-out call asked them to stop. Before, a child that ignored SIGTERM kept a cache restore, an extract or an artifact upload from ever returning.

### `PackageManagerInstaller` reads less and shares less

* A pin with no integrity no longer logs a warning. pnpm writes no integrity by default, so the warning sat on every ordinary run. The line is logged at debug, and `verified: false` on the result says nothing was checked
* `PackageManagerInstaller.layer` reads `RUNNER_OS` and `RUNNER_ARCH` and probes the C library on the first `install`, not when the layer is built
* The `npm --version` probe of the runner's own npm no longer receives the action's inputs, state, runtime tokens or the runner's command files

### `checkout` reads fewer runner variables

`checkout` now reads only the variables it uses. It requires `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`. `GITHUB_SERVER_URL` is optional and defaults to `https://github.com`. The full list is in the TSDoc of `checkout`.
