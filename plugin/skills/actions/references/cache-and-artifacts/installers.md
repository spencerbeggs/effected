# `ToolInstaller` and `PackageManagerInstaller`

## The tool cache only ever contains complete tools

`ToolInstaller`'s cache write **stages into a temp directory under the
cache root, then renames into place** — never copies straight to the
destination:

```ts
const swapIntoCache = (staging: string, tool: string, version: string): Effect.Effect<string, ToolInstallerError> =>
  Effect.gen(function* () {
    const destination = cachePath(tool, version);
    yield* fs.makeDirectory(path.dirname(destination), { recursive: true });
    // A previous interrupted install, or a re-install of the same version, whatever modes its directories have.
    yield* removeTree(destination);
    yield* fs.rename(staging, destination);
    return destination;
  }).pipe(Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })));
```

Copying straight to the destination leaves a **partial** tool behind on
failure, and a directory-presence cache-hit check would report that
partial directory as a **hit**. Every later run then uses a broken
toolchain and never re-downloads it — the worst kind of cache failure,
because it is silent and it compounds.

**The staging directory must stay under the cache root:**

```ts
// `directory: root` matters: a rename across filesystems is not atomic
// (and on many platforms not permitted at all), so the staging area has
// to live under the cache root rather than in the system temp directory.
yield* fs.makeDirectory(root, { recursive: true });
const staging = yield* fs.makeTempDirectory({ directory: root, prefix: ".staging-" });
```

The system temp directory is a different filesystem on most CI images, so
a rename from there would silently degrade to a copy — exactly the
naive-and-wrong implementation this discipline exists to rule out.
Staging is removed however the call ends: on a success that renamed the
staging directory itself into the cache nothing is left, and on one that
renamed only an archive's wrapper out of it, the archive's other top-level
entries are.

**Every removal of a tool tree survives read-only directories.** A tree can
hold directories its owner cannot write (a build's Go module cache is
`0555`, and a tar archive keeps the modes it recorded), and nothing in one
can be unlinked. So each removal the installer makes (the old entry under
the swap, a staging directory, a source a cross-filesystem `cacheDir`
copied, `remove`'s evicted tree, `place`'s old target and leftovers, and
`provisionBuild`'s rollback) gives owner write back on every directory in
the tree, links not followed, and tries once more. The old entry under the
swap still fails the call `cacheFailed` if it cannot go; every other
removal is past the point where the call can fail, so one that still fails
is logged at warning naming what it left (a `.staging-*` directory in the
tool cache, which `find` never reads and nothing reclaims, or a `.place-*`
entry the next successful `place` sweeps). The download's temporary
directory alone is removed silently: it sits under `RUNNER_TEMP`, which the
runner empties. To test such a path, seed the modes and pass
`faults: MemoryFileSystem.directoryWritePermission` from `@effected/memfs`.

`ToolInstaller.cachePath` is the layout contract with the runner —
`<root>/<tool>/<version>/<arch>`, using Node's own architecture spelling
(`x64`), not the runner's differently-cased one — and it is pure,
exported, and tested on its own, because a tool cached at any other path
is invisible to every other step in the workflow.

## Provision a tool in one call; do not compose the chain

A consumer installs a tool with one of the two packaged calls, never with
its own `find` → `download` → extract → `cacheDir` chain:

- **`provisionFile({ tool, version, url, binary, sha256?, reinstall?, verify? })`**
  for a tool that ships as one bare binary (Biome).
- **`provisionArchive({ tool, version, url, format, binary?, requires?, subdirectory?, sha256?, reinstall?, verify? })`**
  for a tool that ships as an archive (Node, Bun, Deno). `format: "tar"`
  is a tarball under any compression `tar xf` detects (gzip, xz as Zig ships,
  bzip2, none); `"zip"` a zip. A call names a `binary`, a non-empty
  `requires`, or both.

Both answer `ProvisionedFile` (`{ directory, binDir, binary, hit, verified, replaced }`),
and `binDir` is what to hand `ActionOutputs.addPath`. `binary` is the
binary's full path, `hit` says whether the cache answered without an
install, `verified` whether the answer was checked against the call's
`sha256`, and `replaced` whether a cached entry failed `verify` and was
installed again. Both close the traps a hand-composed chain reopens:

- **A hit must hold the binary.** A cached entry without `binDir/binary`
  (left by another writer, or by an interrupted run of an older installer)
  is treated as a miss and reinstalled over. A hand-rolled chain decides
  for itself what "installed" means, and usually decides "the directory
  exists".
- **The archive is checked before it is cached.** It is extracted into a
  `.staging-*` directory under the cache root, the binary's presence is
  checked there (`layoutUnexpected` when it is missing), it is made
  executable, and only then renamed into `<tool>/<version>/<arch>`.

**An archive with no executable names what it must hold in `requires`.**
Each entry is a `/`-separated path relative to the entry after the wrapper
is stripped (`"load.bash"`, `"lib/bats-support/output.bash"`). It is checked
as the binary is: a hit is answered only when every one is a regular file
resolving inside the entry, an archive that lacks one fails
`layoutUnexpected` with the missing path in `required`, and nothing is
cached. Unlike `binary`, none is made executable. Naming neither a `binary`
nor a `requires` is a type error, and from JavaScript fails
`layoutUnexpected` before anything downloads, since an entry with nothing to
look for would make every directory a hit. With only `requires`, the answer's
`binary` is `string | undefined`; with a `binary` it is a `string`.

`subdirectory` names where the binary directory sits inside the archive,
and its **first segment is the archive's wrapper directory**, whose
contents become the cached entry. Node's tarball gives
`node-v22.11.0-linux-x64/bin`: the entry is that wrapper's contents and
`binDir` is its `bin`. Bun's zip gives `bun-linux-x64`, so `binDir` is the
entry itself. Deno's zip is flat, so `subdirectory` is absent. Stripping
the wrapper gives the entry the layout the runner image and every
`setup-*` action use, so an entry they wrote is a hit here and the reverse.
An absolute `subdirectory` or one with a `..` segment fails
`layoutUnexpected` before anything downloads.

Do not hand-write the URL and layout table either:
`@effected/runtimes/RuntimeDistribution` answers it and its result spreads in.

```ts
import { ToolInstaller } from "@effected/github-actions";
import * as RuntimeDistribution from "@effected/runtimes/RuntimeDistribution";
import { Effect, Option } from "effect";

const installNode = (version: string) =>
  Effect.gen(function* () {
    const host = Option.getOrThrow(RuntimeDistribution.hostFromProcess(process.platform, process.arch));
    const distribution = yield* RuntimeDistribution.resolve("node", { version, ...host });
    const installer = yield* ToolInstaller;
    const { binDir } = yield* installer.provisionArchive({ tool: "node", version, ...distribution });
    return binDir;
  });
```

**Pass `sha256` when the vendor publishes one.** It is 64 hex digits, the
spelling `SHASUMS256.txt` and a release's `.sha256` asset use, and is
checked by streaming the downloaded file back through the hash before
anything is extracted or cached. For Node.js, Bun and Deno,
`RuntimeChecksum.sha256(distribution)` from `@effected/runtimes/RuntimeChecksum`
fetches it from the file the distribution's `checksum` names. It answers
`Option.none()` with no request when the publisher ships none (Deno before
`2.0.1`), and a typed `ChecksumFetchError` when the file could not be fetched. A mismatch removes the download and
fails `integrityMismatch` with `expected` and `actual`, and is not retried:
the server answered, and the bytes are wrong. A value that is not 64 hex
digits fails `integrityUnverifiable` before any request, and so does a
download that cannot be read back to hash.

**A hit under a `sha256` counts only when the entry's record holds it.** An
install that verified a digest writes `.effected-integrity.json` into the
staged entry (`{ "package": "sha256.<hex>" }`, the file
`PackageManagerInstaller` writes, named by `ToolInstaller.integrityRecordName`
and written at mode `0644` whatever the umask), so the record lands with the
entry. A
later call with a `sha256` answers a hit only when that record holds the same
digest. Any other entry, one installed with no digest or another one
included, is downloaded again, checked and installed over, and a mismatch
leaves the old entry in place. Report the answer's `verified`, never your own
echo of the digest: it is `true` when the call gave a `sha256` (a fresh
install hashed against it, or a hit whose record holds it) and `false`
without one. So never fold the digest into the tool name to keep plans apart:
the installer already does. `place` does not copy the record, and a `binary`
or `requires` path naming it fails `layoutUnexpected`. The doubles model the
same rule: a seeded `cached` entry's `sha256` is the digest its record holds,
an entry with none hits only a call without a digest (`verified: false`) and
is reinstalled through the double's `download` under one, an install records
the call's digest, and an override that leaves `verified` out answers
`false`, even for a call that gave a `sha256`: an override standing in for a
verified install answers `verified: true` itself.

**Symlinks may not escape the entry.** In-tree links are kept (Node's
`bin/npm` links into its own `lib/`), but the binary must resolve inside the
entry and the wrapper must be a real directory: a binary that links out, or a
symlinked wrapper, fails `layoutUnexpected` before any chmod, so a link never
has its target's mode changed. A cache hit whose binary links out of its entry
is foreign and reinstalled over. Every cache entry directory is `0o755` off
Windows.

**Temporary files go under `RUNNER_TEMP`**, which the runner empties after each
job, else under the OS temp directory: a download's `effected-download-*`
directory and a default extract destination. A bare `download` removes its file
on every ending but success (a failed or timed-out attempt, a digest mismatch,
an interruption), and on success the file is the caller's to remove. Both
`provision*` calls remove their download however the call ends, interruption
included. A default extract destination is the caller's, and nothing removes
it.

Compose the primitives yourself only for an install that needs more than
stripping one wrapper: shims, an overlay, a layout fixup.

**A hit your own check rejects is replaced, not worked around.** When a
cached binary's `--version` names another version, put the check in `verify`
(below) so the call replaces the entry itself, or call the same `provision*`
with `reinstall: true`: the hit check is skipped and the install runs as for
a miss, through the same stage-and-swap, and the old entry stays where it is
until the new one is staged and checked, so a failed reinstall leaves it in
place. To evict without installing, `remove(tool, version)` answers
`Effect<boolean, ToolInstallerError>`: `true` when there was an entry. It
renames the entry out to a `.staging-*` directory before deleting it, so a
removal that fails part-way never leaves a partial entry for `find` to answer,
and an entry that is a symbolic link is removed as a link. Once the rename
succeeded the answer is `true`: a renamed tree that cannot be deleted is
logged at warning naming its `.staging-*` path rather than failing the call. The tool cache is
shared: a removal reaches every later step on the runner, an entry the runner
image or another `setup-*` action wrote included.

**Pass `verify` when your own check decides whether an entry is good.** The
call is `verify(entry)`, where `entry` is `{ directory, binDir, binary, hit, verified }`
(a `ToolEntry`), returning an `Effect<void, E, R>` that fails when the entry
is wrong, such as a binary whose `--version` names another version. It runs
on a hit and on a fresh install, and `entry.hit` says which:

- **A hit that fails it** is evicted as `remove` evicts one, installed once
  more, and checked again. The answer says `replaced: true`.
- **A fresh install that fails it** is evicted best-effort and the call fails
  with the error `verify` failed with, typed: the call's error is
  `ToolInstallerError | E` and `verify`'s requirements are the call's. There
  is no second install.
- **With `reinstall: true`** it runs once, on the fresh install.
- **A defect or an interruption** inside `verify` ends the call as it is and
  evicts nothing.

**The kit never logs, shows or records in a span what `verify` failed with**,
so print it only where you know it is safe. `PackageManagerInstaller.install`
takes the same `verify`, with `entry` as `{ installed, hit }`, and a call
carrying it is never answered by the runner's own npm.

**A probe through `Run` keeps its captured output off the kit's spans.** A
`verify` that runs the binary with `Run.collect` reads the output from the
success value, and from a failure's `stdout` and `stderr` fields; no
`effected.commands.*` span receives it. Once you hold it, your own spans and
logs are yours to keep it out of ([running commands](../../../effected-packages/references/commands/run-combinators.md)).

**`place(entry, target)` puts a copy of a cached entry where it must live
instead**, such as a shell library under the user's data directory. It
stages the copy beside `target` and swaps it in, keeping every file's mode
and copying a link inside the entry as a link, so the copy never merges with
what was there, a link at `target` is replaced as a link, and a failed place
leaves the old target in place. A failure is `ToolInstallerError` of reason
`placeFailed`, whose `subject` is the target and which `show` prints, so an
exhaustive `switch` on `reason` has a `placeFailed` arm.
`PackageManagerInstaller` never raises it.

- **Only the copy can be interrupted.** Once the old target is moved aside,
  the swap runs to its end, so an interruption never leaves `target` empty. A
  process killed between the two renames (a cancelled job whose step outlived
  the runner's grace, not an interruption, which cannot land there) leaves no
  `target` and the old copy under its `.place-` name. The next successful
  `place` of that target puts its copy in and sweeps the old one, with any
  staging the killed call left.
- **What `place` makes beside the target is named**
  `.place-<the target's name>-<letters and digits>`. A later successful
  `place` of the same target removes every such name, so a staging directory
  or an old target that an earlier failed cleanup left goes on the next run. A
  failed `place` removes nothing, and a name for another target is left alone.
- **Never run two `place` calls to one target at once**: one can sweep the
  other's staging directory.

**Log an installer failure with `ToolInstaller.show(error)`** (and
`PackageManagerInstaller.show(error)` for the package-manager one), never
`error.stderr` or `error.cause`. The line is the `reason`, the `subject`
quoted so a line break, a `::` or a `##[` in it is spelled as an escape, a
url subject with its userinfo, query and fragment removed, the HTTP status,
the expected and measured digests where there are any, and, for a
`layoutUnexpected` from `provisionArchive`, the `binary` and `subdirectory`
that were looked for (the error carries both, and its message names them). An extraction tool's
`stderr` and the `cause` are never in it. The subjects the package-manager
installer builds from a `registry` option pass through url redaction too.

**The extraction tool's output is never in `ToolInstallerError.message` or a
span.** It stays on `stderr`, and `error.messageWithOutput()` renders the
message with the last 2000 characters of it for a report of your own. The
spans over an extraction (`extractTar`, `extractZip`, `provisionArchive`,
`PackageManagerInstaller.install`) end with an empty token for the value and a
stand-in error without `stderr`, and your caller receives the real ones. The
same holds for `ActionCacheError` (`tar`) and `ArtifactError` (`zip`, `unzip`
or PowerShell) on the `ActionCache` and `Artifact` spans. Write the tail
through `Console`, never through `Effect.log*`, whose line becomes an event of
the span it runs in.

**No failure from `provisionFile`, `provisionArchive` or
`PackageManagerInstaller.install` names a temporary path.** A download,
integrity, extraction or layout failure names the url, redacted. A chmod
`cacheFailed` from a `provision*` call names the tool, and a package-manager
`cacheFailed` while writing into the staged entry names the file at its
tool-cache path. A direct `extractTar` or `extractZip` call names the archive
path you passed.

## `PackageManagerInstaller`: exact-version npm/pnpm/bun over `ToolInstaller`

`PackageManagerInstaller.install(pin, options?)` answers an
`InstalledPackageManager` — a `Schema.Union` discriminated on `source`:
`AmbientPackageManager` (the runner's own toolchain already had the exact
pinned version — nothing downloaded, nothing cached, `bins` are bare
command names resolved through `PATH`, and there is **no `binDir`**) or
`CachedPackageManager` (found in or installed into the runner's tool
cache — carries an `addPath`-able `binDir`, with shims written into the
staged entry for the npm-registry managers, bun's own directory for bun).

**A consumer that always reads `binDir` breaks on the ambient answer** —
branch on `source` first. `options.allowAmbient` (default `true`)
suppresses the ambient probe entirely when the run is about to replace the
runner's Node with a pinned one, so a stale ambient npm never shadows it.
An integrity suppresses it too, whatever `allowAmbient` says: an npm pin
carrying one (the pin's tail or `options.integrity`) is never answered by
the runner's own npm, the probe is not spawned, and the pin is installed and
verified instead. Only a pin with no integrity can come back ambient.

**The manager's own artifact takes its expected integrity from the pin's
`+<integrity>` tail or from `options.integrity`** — a corepack-form hash
(`<algo>.<hex>`, the same brand as the pin's), for a caller whose digest
comes from a lockfile or the registry's `dist.integrity` and whose pin is
bare. The option counts exactly as a pin integrity: it is verified, it
satisfies `requireIntegrity`, and it keeps an npm pin off the ambient
answer. A pin with neither is the ordinary case (pnpm writes no integrity by
default): it installs unverified, logged at debug and never warned, and the
answer's `verified: false` is how you learn it. Set `requireIntegrity` to
make it a typed `integrityMissing` instead. If the pin
carries one too and the two differ, the install fails `integrityMismatch`
(`expected` only, no `actual`) before any cache lookup or download — neither
side is picked silently. An option that is not a corepack hash fails
`integrityUnverifiable`. Convert an SRI string with
`CorepackIntegrityHash.fromSri`.

**A cache hit is checked against the integrity, not re-hashed.** An install
that verifies a digest writes `.effected-integrity.json` into the staged
entry, so it lands with the entry in one swap; an artifact's own file at that
path is removed first. A later call carrying an integrity (or, for pnpm,
`nativeIntegrity`) is answered from the cache only when that record holds the
same digest; otherwise the entry is reinstalled over through the same
stage-and-swap. A call carrying none is answered from any entry with a valid
layout. Report `CachedPackageManager.verified`, never your own echo of the
pin: it is `true` only when the integrity the caller supplied was checked for
this answer, `false` with no integrity, and always `false` on the ambient
answer, whose npm is never hashed and which an integrity-carrying pin never
gets. pnpm's native binary checked against the
registry alone does not make it `true`.

**`PackageManagerInstallerError` is a union of two classes with one `_tag`.**
`PackageManagerIntegrityError` carries the three integrity reasons and
always an `artifact`; `PackageManagerInstallFailedError` carries
`downloadFailed`, `extractFailed`, `unsupportedPlatform`, `layoutUnexpected`
and `cacheFailed` and no `artifact`. The name is a type plus a constructor
value, not a class: `Effect.catchTag("PackageManagerInstallerError", …)`
catches both, and a `switch` on `reason` with no `default` is exhaustive and
narrows `artifact`. A `default` that ends `error.reason satisfies never` does
not compile, because the union narrows `error` itself to `never` there: write
`error satisfies never`.

**Match an integrity failure on `reason`, then `artifact`.**
`integrityMismatch` is a digest that disagreed, `integrityUnverifiable` is one
that could not be settled or computed (a malformed option, a packument or
`nativeIntegrity` entry with no usable SRI), and `integrityMissing` is one that
was required and absent. `artifact` says which: `"package"` for the manager's
own artifact, `"native"` for pnpm's native binary. Do not infer it by comparing
`expected` with the pin. A failure about a downloaded artifact's bytes names
the address it was fetched from as its `subject`, redacted, for both artifacts
alike, never the temporary file it was saved to.

pnpm provisioning supports pnpm 12 only: the real `pnpm` ships as a second artifact — the host's
`@pnpm/exe.<target>` native-binary package — which the installer overlays
and verifies fail-closed. By default the registry packument's
`dist.integrity` vouches for it. **Pass `options.nativeIntegrity` to make
the lockfile the authority instead**: a map from bare package name
(`"@pnpm/exe.linux-x64"`, no version) to its SRI, read straight from
`pnpm-lock.yaml`. With it the packument is never requested, so a
tarball-only mirror works. A map with no entry for the host's package fails
`integrityMissing` with `subject` naming that package — a lockfile records
every platform, so a gap means the map is wrong, never "skip the check".
An entry with no usable SRI fails `integrityUnverifiable`, and a tarball
that hashes to anything else fails `integrityMismatch`, both with
`artifact: "native"`. A cache hit is matched against the map too, and the
map's own failures fail a hit as they fail an install. Pins with no native overlay (npm, bun) ignore the option. A pnpm
artifact whose wrapper declares no `@pnpm/exe.*` optional dependency fails
`layoutUnexpected`. The wrapper tarball itself is
verified against the pin's `integrity` or the `integrity` option, never
against `nativeIntegrity`; convert a lockfile SRI with
`CorepackIntegrityHash.fromSri`.

A prerelease of a supported major (`pnpm@12.1.0-rc.2`, `npm@12.1.0-pre.0`)
installs exactly like a release when its artifact has the required layout:
the installer picks a path by what the artifact declares, never by major or
prerelease, so pin one and verify it as you would a release.

The layer reads `RUNNER_OS`, `RUNNER_ARCH` and the host libc on the first
`install`, never when it is built, so a program that composes it and installs
nothing reads none of them. The ambient `npm --version` probe runs with
`ChildEnv.actionAndStepPrivate` withheld.

**Test a cache hit with the double's cache model, not a seeded real tool
cache.** `PackageManagerInstaller.layerTest(overrides, { cached: [{ name,
version, files, verified? }] })` answers a hit through the live layer's own
checks over the seeded `files` (path to contents: the manifest, its bins,
pnpm's placeholder, bun's binary) and the `verified` record. An entry the live
layer would reinstall over, or no entry, takes the `install` override, and
dies naming it when there is none. A layout the live layer refuses fails
typed. `runnerOs`, `arch` and `root` set the double's host and cache path.
For a test that runs what it was handed, `PackageManagerInstaller.layerTestOnDisk(overrides, { root, cached })`
writes each seeded entry's `files` under a required scratch `root` (mode
`0o755`) and the `.bin` shims an accepted hit answers, so the answer's
`binDir` and `bins` exist; it needs `FileSystem` and `Path`, and never writes
the runner's own tool cache. `installs` on either `makeTest` or
`layerTestOnDisk` says what a missed call leaves, in the shape of a `cached`
entry; see [testing doubles](../testing/doubles-catalog.md).

`install`'s `pin` argument is `@effected/npm`'s package-manager-pin type —
a plain `Schema.Class`, not a service, so it costs nothing in `R`. The
dependency this module takes on that package is confined to importing that
one type, on the same confinement terms as the blob transport — not
reachable from `ActionRuntime.layer` or any light module — so taking
`PackageManagerInstaller` costs a consumer one explicit layer line, same
as `ActionCache`.

`ToolInstaller` answers "is this tool cached, and can I install it" for an
arbitrary toolchain; `PackageManagerInstaller` answers the narrower,
sharper question "give me an exact npm/pnpm/bun" and is what you
reach for when a workflow needs a specific package-manager version rather
than a generic download.

## `node:` imports, and no `@actions/*`

`node:crypto` is sanctioned throughout this tier — hash-based version
derivation for `ActionCache` and `GitHubCacheBlobStore`, a streamed digest
over a stored artifact zip rather than buffering it, and an S3 signer's
HMAC chain — because core's cryptography contract at this Effect version
exposes digests but no HMAC. `node:zlib` and `node:stream` back the cache
and artifact codecs for the same reason. This is the one package in the
kit licensed for a direct `node:` import; see [services and layers](../../../effect/references/services-layers.md)'s
platform-capabilities section for why every other package requires-in-`R`
instead.

**No `@actions/*` dependency anywhere in this tier.** `@actions/cache` and
`@actions/artifact` are each implemented directly against their HTTP
protocols; `@actions/tool-cache` is reproduced as a directory layout
contract (`ToolInstaller.cachePath`) rather than imported. Reaching for
one of these packages to "save time" is the wrong instinct here — the
point of this tier is that the protocol is small enough to own directly,
and owning it is what makes every trap above testable.

**Sanctioned is not unlimited — everything that can go through a core
contract does.** `ToolInstaller.download` runs over core `HttpClient`,
streaming the response body to disk rather than buffering it, retried up
to twice with exponential backoff, gated on a retryable classification
(`5xx`/`408`/`429`, never a `404`, which is the server saying "never"
rather than "later"). Extraction and every archive step in `ActionCache`
and `Artifact` run over core `ChildProcessSpawner` in `R`, never a
hand-rolled process spawn — the same subprocess discipline
[running commands and tools](../../../effected-packages/references/commands/running-commands.md) documents for the rest of the kit applies to
this tier exactly as it does everywhere else. `CacheKey` reads file
contents over core `FileSystem`. The `node:` license here covers what core
genuinely cannot do — HMAC, gzip framing — not a blanket exemption from
requiring platform capabilities in `R`.
