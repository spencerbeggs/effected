# The doubles landscape

Load when: writing a new `makeTest`/`layerTest` pair, deciding whether a
service's double should die or answer on an unstubbed member, or looking
for the doubles/recording-wrapper recipe for a specific service.

## The doubles convention

Every service across `@effected/github-actions`, `@effected/github`,
`@effected/sbom` and `@effected/commands` ships `makeTest(overrides?)` +
`layerTest(overrides?)` (`Layer.succeed(Self, Self.makeTest(overrides))`).
**Every unstubbed member dies when run, naming itself** — there is no shared
`./testing` subpath, and no whole-service double survives as a bare
`Layer.succeed` of a hand-built object. A double that must not ride into an
action's bundle is a free-standing root export in a module of its own, as
`TestOidcRunner` is, because a bundler cannot drop a static on a class. Run `grep -rl makeTest
node_modules/@effected` for the current set — dozens of services ship the
pair today, far more than any single whole-service double could stand in
for.

**Writing a new double: the death must be LAZY — it happens when the effect
RUNS.** The unstubbed default is a function that returns `Effect.die(...)`
when the member is *called*; a value member (an `Effect` the shape holds
rather than a function returning one) is that dying effect itself, and a
`Stream` member dies when pulled. Never a bare `throw`, at definition time
or at call time: a throw while the member is being invoked to *describe*
the effect escapes the Effect runtime entirely, so a consumer test's
exit/flip assertions never see it and the failure surfaces as a raw thrown
error in the wrong place. The flip side for the test: run the effect and
inspect the `Exit` (`Cause.hasDies`, `Cause.isDieReason`); `assert.throws`
around the call never fires. The defect message names the double and the
member and ends ``pass a `<member>` override.`` — a called member reads
`<member>() was called but not stubbed`, a value member `<member> was read
but not stubbed`.

The canonical shape stubs the ONE member a test is about and lets the death
of the rest prove the test touches nothing else:

```ts
const recordingOutputs = () => {
  const masked: Array<string> = [];
  const layer = ActionOutputs.layerTest({
    setSecret: (value) =>
      // Effect.suspend: an eager recorder logs calls that were only
      // DESCRIBED, never run.
      Effect.suspend(() => {
        masked.push(value);
        return Effect.void;
      }),
  });
  return { masked, layer };
};
```

Every other member dies naming itself if the test ever reaches one — this
is what a whole-service double hides: reimplementing six members just to
exercise one, instead of stubbing the one that matters and trusting the
rest to die loudly if the test's assumptions are wrong.

## "Dies loudly" is not universal

The admissibility test is "would a real implementation legitimately answer
this?", not "is it convenient."

**Two KINDS of member are exceptions by default — do not re-derive them per
service.** These are rules about the member's nature, not a per-service list,
so a member author inherits them:

1. **Infallible bookkeeping members default to an honest no-op, not death.**
   A `refresh()`-shaped member whose live contract is "drop the memoized
   assembly" is genuinely a no-op on a double: a double holds no memo — its
   stubs answer fresh on every call — so `Effect.void` is the *truthful*
   implementation, and dying would fabricate a failure the real contract
   cannot produce. Live spellings: `WorkspaceDiscovery.makeTest`'s `refresh`
   and `refreshIn`, `WorkspaceCatalogs.makeTest`'s `refresh`,
   `LockfileReader.makeTest`'s `refresh` (all in `@effected/workspaces`).
2. **A pure derivation off a supplied primary stub defaults to the real
   derivation, not death.** When the double is handed the primary read, any
   member that is a *total function of it* answers by running the live
   derivation over that value, so the two cannot disagree by construction.
   `WorkspaceCatalogs.makeTest`'s `resolveSpecifier` runs the supplied
   `CatalogSet`'s own `resolveSpecifier` when a `set` override is present —
   and **dies when it is not**, because with no primary there is nothing to
   derive from. `WorkspaceDiscovery.makeTest` derives `importerMap`,
   `getPackage`, `resolveFile`/`resolveFiles` off `listPackages` the same way.

   The boundary is *derivability*, not convenience: `releaseAgeGate` and
   `importerVersions` sit beside `resolveSpecifier` and always die, because
   neither is recoverable from a `CatalogSet` (the gate comes from release-age
   keys and hook contributions, the importer index from lockfile importer
   blocks). Ask "is this member a function of the stub I was given?" — if the
   answer needs data the override does not carry, it dies.

The trap this replaces: the blanket line reads as absolute ("every unstubbed
member dies naming itself"), and the exceptions were only discoverable by
reading *another service's* doc comment, so an author adding a `refresh` to a
third service nearly wired die-on-unstubbed against the house convention
(spencerbeggs/effected#453). The blanket is the default, not the whole rule.

Beyond the two kinds, recorded per-service exceptions, each with its own
reason:

| Service | Default | Why |
| --- | --- | --- |
| `ActionEnvironment.layerTest` | seeds the runner's `GITHUB_*`/`RUNNER_*` variables; fail a read by overriding its variable with `""` (missing) or an undecodable value (malformed), never by stubbing a member | one obviously-correct shape, otherwise duplicated across every consumer |
| `ActionLogger.layerTest` | defaults to silent | so a suite doesn't have to stub every log call to avoid a death |
| `DryRun.makeTest` | defaults to rehearsing (`true`) | the safe direction; the members are the real `make(true)`, so the double cannot drift from production logic |
| `ActionCache.makeTest` | `restore` answers a miss (`Option.none()`); `save` still dies | a cold cache is what the live service answers for any key it never saved, and a caller must already handle it; an unstubbed write would report a save that did not happen |
| `LocalExec.makeTest` (`@effected/commands`) | answers `Option.none()` | *is* the honest global-only wiring, not a fabrication |
| `IdentityToken.makeTest` (`@effected/jwt/IdentityToken`) | answers a real token | a fabricated OIDC token is a real answer to "give me a token" |
| `SigstoreSigner.makeTest().sign` (`@effected/sbom`) | **dies** | the opposite judgement on the same test: a fabricated bundle is a signature-shaped lie |

`IdentityToken` and `SigstoreSigner` sit on either side of the same line on
purpose — decide new exceptions the same way, by asking whether the
default is a real answer or a fabrication wearing a real answer's shape.

## Some doubles run the real engine on purpose

- **`BlobStore.layerMemory`** is not a stub: it runs the real
  `BlobEnvelope` framing on `put`/`get`, so a round trip through it proves
  metadata survives storage rather than asserting the double's own echo.
  Reach for `layerTest` only when the test is about the service boundary
  itself, not the framing.
- **`OidcTokenIssuer.layerFor(claims)`** returns a **real, decodable**
  unsigned JWT built from the same claims the double reports — the token
  and claims accessors cannot disagree. A synthetic non-JWT double would
  make every consumer's decode step yield nothing and silently skip the
  path under test. The doubles mask nothing; only the live
  `OidcTokenIssuer.layer` masks each issued token at issuance, which is why
  the live layer requires `ActionOutputs`.
- **`TestOidcRunner.make(options?)`** replaces the runner under the **live**
  `OidcTokenIssuer.layer`, so a test runs the real request, bearer, envelope,
  masking and decode. Merge its `env` into `ActionEnvironment.layerTest`, give
  the issuer its `httpClient` and an `ActionOutputs.recording().layer`, and
  verify the token the issuer returns with `ActionsOidc.verify` under
  `runner.issuer.resolverLayer`. Its route checks the bearer (401 otherwise),
  mints for the request's `audience` (the repository owner's URL when none is
  named) and gives every token its own `jti`; its issuer is made under
  `ActionsOidc.issuer`, the one issuer `ActionsOidc.verify` accepts. Making it
  and verifying both need core's `Signature`. Leave `ACTIONS_ID_TOKEN_REQUEST_URL`
  out of the environment to test the issuer's `unavailable` failure. It is a
  free-standing export, so an action that imports the issuer bundles none of it.
  For an action under test running as a separate process, mount
  `runner.handle` (`(request: Request) => Effect<Response>`, matching the
  route's path whatever the host) on a server of your own and point
  `ACTIONS_ID_TOKEN_REQUEST_URL` at it with `runner.envFor(origin)`, the two
  variables for your server's origin. `runner.tokens()` returns each token
  minted, as plain strings in mint order beside `audiences()`, so a test
  searches the action's output for them without wrapping `handle`. **Signing
  is real async WebCrypto**, so under `it.effect`'s `TestClock` a token signed
  per request does not exist yet when a `TestClock.adjust` after the fork
  runs, and a sleep registered after it waits forever. Pass
  `presign: [...audiences]` (one entry per token, `undefined` for a request
  naming none) and the route answers from tokens `make` signed up front, so a
  retry test stays on `TestClock`; a request whose audience has no token left
  dies naming it. Presigned tokens expire ten minutes after `make`'s clock
  time, so a test that advances past that gets tokens `ActionsOidc.verify`
  rejects. See the `effect-testing` skill's
  [TestClock page](../../../effect-testing/references/testclock.md) for the
  general rule.
- **`TestActionCacheService.make()`** is the runner's cache service in memory,
  for the **live** `ActionCache.layer`: the real RPC sequence, signed blob
  urls, archive upload and `tar` run against it. Merge `service.env`
  (`ACTIONS_RESULTS_URL`, `ACTIONS_RUNTIME_TOKEN`) into
  `ActionEnvironment.layerTest` and provide `service.httpClient`. Set
  `GITHUB_WORKSPACE` to a directory that exists: the double's default,
  `/workspace`, does not, and `tar` runs with `-C` on it. `tmpdir()` will
  do, a link on macOS included. A lookup finds only a finalized entry, and the primary key counts as a prefix as on
  the real service. `entries()` and `calls()` snapshot what the double holds
  and was asked; `missNextLookups(count)` answers the next lookups
  that would have hit as a miss. A save makes one lookup before it packs. A
  restore makes one and, after a miss, may make a second for a gzip entry. With
  one entry held for the key, the second finds nothing and spends nothing: `1`
  before a restore is another job saving the key between the two, so the save
  answers `"exists"` without packing, and `2` is a job still writing at the
  save's lookup, so the save packs and answers `"exists"` at the reservation.
  With a gzip entry held beside a zstd one, `1` makes the restore a non-exact
  hit on the gzip entry, and the restore spends all of `2`, so the save never
  packs. Call `missNextLookups(1)` right before the save to miss its lookup
  whatever the restore did; each call replaces the count. For an action running as
  a separate process, mount `service.handle` on a server of your own and point
  the variables at it with `service.envFor(origin)`. **The archive depends on
  the machine**: the live cache runs `zstd --quiet --version` and takes gzip
  when nothing answers. Under a scripted spawner, answer `zstd` explicitly: any
  output, an "unknown command" line included, means zstd.
- **`PackageManagerInstaller.layerTestOnDisk(overrides, { root, cached })`**
  is `layerTest`'s cache model with the seeded entries written to disk under a
  required scratch `root` (mode `0o755`) and the `.bin` shims an accepted hit
  answers, for a test that runs what it was handed. It needs `FileSystem` and
  `Path`; give it a scratch directory, or `@effected/memfs` for a test that only
  reads the files back. `installs` on its options, or on `makeTest`'s, says
  what an install leaves, in the shape of a `cached` entry, and a missed call
  installs it; the on-disk double writes its files and shims. The double runs
  `verify` as the live layer does: a failing hit is evicted from the model and
  installed again.
- **`ToolInstaller.makeTest(overrides, { cached })`** models the tool cache
  under the live hit rule. An entry's `directory` moves it for `cachePath`,
  `find` and the `provision*` answers at once, `reinstall: true` takes the
  install path whatever the entry holds, and `remove` evicts a seeded entry from
  the model. An entry's `files` is a list of paths or a record of path to
  contents; `makeTest` reads only the paths. **A call that misses installs what
  it checks:** `installs` (a list of entries in the shape of `cached`) says what
  an install leaves for a tool and version, and with none declared the double
  records an empty file at each path the call checks (the binary and each
  `requires` path), so the next call for that version is a hit. A declared
  install that lacks a path the call checks fails `layoutUnexpected` and
  records nothing. A test that relied on every call missing must seed a fresh
  double per call, or call `remove` between calls. The double models `requires`
  and `verify` as the live layer does (a failing hit is evicted through
  `remove` and installed again), and its `place` succeeds for an entry the model
  holds and fails `placeFailed` otherwise, writing nothing. **It models the
  integrity record too:** a seeded entry's `sha256` is the digest its record
  holds; a call that gives a `sha256` hits only an entry whose record holds
  that digest, and otherwise reinstalls and records the call's digest; a seeded
  entry with no `sha256` still hits a call without one. Every answer carries
  `verified` (`true` exactly when the call gave a `sha256`); a plain override
  may leave `verified` out, and the double answers `false`.
- **`ToolInstaller.layerTestOnDisk(overrides, { root, cached })`** is that cache
  model with each seeded entry's files written to disk under a required
  scratch `root` (mode `0o755`, a record's contents as written, empty for a
  listed path), so a test can run the binary it was handed. `find` and a
  `provision*` hit answer as in `makeTest`; `remove` also deletes the entry's
  directory, and so does a `verify` that evicts a hit; a `provision*` call that
  takes the install path replaces the entry's directory with the files
  `installs` declares for it, or an empty file at each path the call checks, so
  "cached without its binary, installed again, then run" needs no hand-staged
  directory: declare the binary's contents in `installs`. `place` copies on
  disk exactly as the live layer does. It needs `FileSystem` and `Path`, and an
  explicit `remove` override still wins.
- **`ToolInstaller.recording(overrides?, options?)`** is the `makeTest` double
  with its cache model on (`cached` defaults to none) that records its `place`
  calls. It answers `{ layer, calls(), placements() }`. `calls()` is every
  `place` call in call order, a `ToolInstallerPlaceCall` (`entry`, `target`,
  `exit`), with no model check: a refused call, an interrupted one, and one a
  `place` override answered are all there, so a suite that stages a library as
  a directory outside any model passes `place: () => Effect.void` and still
  reads its calls. `placements()` is each successful `place` of an entry the
  model holds, a `ToolInstallerPlacement` (`tool`, `version`, `entry`,
  `target`); a `place` override adds none there. It writes no file: to read the
  copied files back, place over `layerTestOnDisk`, below.
- **An override of `provisionFile`, `provisionArchive` or `install` is a plain
  function with no type parameters.** `ToolInstaller.makeTest`, `layerTest`,
  `layerTestOnDisk` and `recording` take `ToolInstallerTestOverrides`, and the
  `PackageManagerInstaller` doubles take `PackageManagerInstallerTestOverrides`.
  The function is handed the call's options without `verify` and answers a
  `ToolEntry` (`directory`, `binDir`, `binary`, `hit`), or a whole
  `ProvisionedFile`, whose `replaced` the double sets. The double runs the
  call's `verify` over the answer as the live layer does, and a failing hit is
  evicted through `remove` and the function is called again with
  `reinstall: true`. A helper that returns one types it by name:
  `ToolInstallerTestProvisionFile`, `ToolInstallerTestProvisionArchive` or
  `PackageManagerInstallerTestInstall`.
- **A `Partial<ToolInstallerShape>` goes to every `ToolInstaller` double as it
  is**, by a second signature: a stub written against the service's overloads,
  or a live installer's own member, needs no wrapper. It is handed the options
  without `verify` too, so it runs none, and the double runs `verify` once over
  its answer. One object that mixes a plain `provisionFile` with a
  service-typed `provisionArchive` matches neither signature: write both one
  way.
- **`@effected/github`'s fixture double shares the live pagination
  engine** — a narrow, recorded exception to "never reimplement a double":
  the live client, the fixture double, and the one custom page source in
  the package all build a page source and hand it to the same walk.

### A `provisionArchive` stub that records its calls

```ts
import type { ProvisionArchiveOptions } from "@effected/github-actions";
import { ToolInstaller } from "@effected/github-actions";
import { Effect } from "effect";

const calls: Array<ProvisionArchiveOptions> = [];
const layer = ToolInstaller.layerTest({
  provisionArchive: (options) =>
    Effect.sync(() => {
      calls.push(options);
      return { directory: "/d", binDir: "/d/bin", binary: "/d/bin/node", hit: false };
    }),
});
// A program under `layer` that provisions an archive leaves its options in `calls`.
```

### Placing a seeded library on disk

Place over `layerTestOnDisk` with `@effected/memfs` to read the copy back, as
the live `place` makes it:

```ts
import { ToolInstaller } from "@effected/github-actions";
import { MemoryFileSystem } from "@effected/memfs";
import { Effect, Layer } from "effect";

const handle = MemoryFileSystem.makeSync({});
const layer = ToolInstaller.layerTestOnDisk(
  {},
  { root: "/cache", arch: "x64", cached: [{ tool: "bats-support", version: "0.3.0", files: { "load.bash": "# loader" } }] },
).pipe(Layer.provide(handle.layer));

const program = Effect.gen(function* () {
  const installer = yield* ToolInstaller;
  yield* installer.place(installer.cachePath("bats-support", "0.3.0"), "/home/runner/.local/share/bats-support");
}).pipe(Effect.provide(layer));
// After `program` runs: handle.volume.text("/home/runner/.local/share/bats-support/load.bash") === "# loader"
```

## `ActionInput` injection without touching `process.env`

`ActionInput.layer(env?)` installs a record-backed `ConfigProvider`
reference — never write to `process.env` in a test to fake an input. Point
at [action inputs and outputs](../inputs-outputs.md) for the full `INPUT_` mangling contract this
protects.

Feed it `ActionManifest.runnerInputs(manifest, supplied?)` rather than a
hand-built record: every declared input present under its runner variable,
with the supplied value, else the manifest default, else `""` — the
environment a real runner builds. Supplied names match by runner variable,
and one the manifest does not declare passes through as an extra `INPUT_`
variable, as on a runner; `ActionManifest.diff` is what reports undeclared
names. In a test use `ActionManifest.runnerInputsStrict(manifest, supplied)`
instead: the same record as a `Result`, failing
`ActionManifestUndeclaredInputsError` on an undeclared name, so a typo fails
the test rather than leaving the input on its manifest default. Composite actions get no `INPUT_` environment from the runner.
