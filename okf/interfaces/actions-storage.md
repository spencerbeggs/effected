---
type: Interface
title: actions-storage
description: The Actions cache and artifact protocols, the blob store envelope, cache-key derivation and the tool/package-manager installers.
status: stable
x-okfit-kind: api
resource: ../../packages/github-actions/src
tags:
  - architecture
  - bundle
generated:
  by: "okfit/claude-code"
  at: 2027-01-01T21:38:08Z
verified:
  - by: human:spencer
    at: 2026-09-24T00:12:32.522Z
  - by: human:spencer
    at: 2026-10-13T21:42:59Z
  - by: human:spencer
    at: 2026-10-23T04:08:52Z
  - by: human:spencer
    at: 2026-10-29T00:43:21Z
  - by: human:spencer
    at: 2026-11-16T16:59:20Z
  - by: human:spencer
    at: 2026-11-24T06:19:30Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-10T07:17:32Z
  - by: human:spencer
    at: 2026-12-10T08:10:30Z
  - by: human:spencer
    at: 2026-12-10T15:37:17Z
  - by: human:spencer
    at: 2026-12-13T19:20:05Z
  - by: human:spencer
    at: 2027-01-01T21:06:26Z
  - by: human:spencer
    at: 2027-01-02T01:24:04Z
x-okfit-integrity:
  generated:
    body: d82e018791b12516
  verified:
    by: human:spencer
    at: 2027-01-02T01:24:04Z
    content: 5fa0f3fd89816bfb
---

# actions-storage

## Contract

Storage and provisioning owns the **protocol**, never the transport: the
RPC sequence, conflict handling, version derivation, retry policy and
envelope framing all sit on this side of a pre-signed URL, and the upload
itself is taken as an argument. None of it is in the layer `Action.run`
composes (see [actions-runtime](actions-runtime.md)) — a consumer that
wants a cache passes it in and writes one explicit layer line. This is
also where the package's heavy edges concentrate: the three modules that move
bytes against a signed url (`ActionCache.ts`, `Artifact.ts`,
`BlobStore.githubCache.ts`) are the only ones reaching the blob transport, and `@effected/npm` is reachable only from
`PackageManagerInstaller.ts` — see
[bundle reachability](../modules/github-actions.md#bundle-reachability).

### `BlobEnvelope` — the metadata channel

A pure, schema-versioned module owning the wire format for a raw get/put/has
byte-array store, with no IO and no service. A magic prefix identifies the
envelope **family**; a separate byte identifies the **revision**, so a
legacy blob decodes as a typed "not an envelope" instead of garbage
metadata, and a raw payload gives a migrating consumer a clean miss rather
than a corrupt read. The version lives in the blob, not in the key, so
keys stay stable across format revisions and old entries age out
naturally. Metadata is the caller's own schema — the package owns framing,
the consumer owns meaning — and the primitives are `Result`-returning,
because framing is pure computation. There is no list and no delete:
eviction belongs to the backend.

The stored value's type is `StoredBlob<A>`, never `Blob<A>` — that name
collides with the DOM global and the published docs model disambiguates it
to `Blob_2`, a name no consumer can search for. `BlobEnvelopeError` is a
per-reason tagged union (see
[errors](../modules/github-actions.md#errors)): "not an envelope" and
"unsupported version" are ordinary cache misses on a migrating consumer,
while a truncated frame or a metadata decode failure is a corrupt entry
worth reporting.

Two backends, both requiring core's HTTP client in their layer: the
Actions cache protocol, and an S3-compatible backend with request signing
(`@effected/crypto`'s `SigV4`), path-style addressing and a custom endpoint.
The S3 backend sends the target exactly as `SigV4.sign` returned it, and a
key with a `.` or `..` path segment fails as `BlobStoreError` `invalidKey`
with nothing sent, since no URL can carry it as signed. Each
backend's layer lives on its own module's class (`GitHubCacheBlobStore.layer`
in `BlobStore.githubCache.ts`, `S3BlobStore.layer` in `BlobStore.s3.ts`),
never as a static on the shared `BlobStore` service class. A bundler keeps a
class's static members with the class, so a static there ships its protocol
in every bundle that names the tag. The S3 backend was once
`BlobStore.layerS3`, and an action that used only the GitHub cache still
carried SigV4 in its bundle. Measured with rolldown on the built package:
a bundle naming only the tag fell from 672 KB to 347 KB when the static
moved out. `__test__/reachability.test.ts` pins that `SigV4` is imported by
`BlobStore.s3.ts` alone and that `BlobStore.ts` reaches `effect` alone.

### The transport seam

The three transfer modules take their transport as an argument (a
file transport for the cache and artifacts, a buffer transport for the
blob store), with a parameterized layer beside each real one — which is
what lets the cache suite archive real files, delete them and restore
them as a claim about the filesystem no in-memory double could make. The
default transport is `internal/blobTransport.ts`, the package's own Azure
Blob REST client over `HttpClient` and `FileSystem` (no Azure SDK): one
`PUT` up to 128 MiB (256 MiB for buffers), then 64 MiB blocks at
concurrency 8 and a block list, a streamed `GET` for downloads, and a
bounded retry of transport faults, `408`, `429` and `5xx` — see
[the blob transport decision](../decisions/blob-transport-is-internal-httpclient.md).

No transfer request is bounded by total duration, because one download is
one streamed `GET` of up to several gigabytes. Each request is bounded by
**stall** instead, one minute by default: a `GET` must answer within it and
then deliver a body chunk at least that often, and a `PUT`, whose progress
the HTTP client cannot report, must answer within it plus its own body at
256 KiB/s. A `PUT` carries at most one 64 MiB block or the single-shot
payload, so the floor bounds a request, never an upload. A stalled request
is a transport fault and retries like one. The cache, artifact and blob
store transfers all get these bounds; `ActionCache` alone lets a call set
the stall bound.

**An archiving tool's output is never in a message or a span.**
`ActionCacheError` (`tar`), `ArtifactError` (`zip`, `unzip` or PowerShell)
and `ToolInstallerError` (the extraction tool) keep what the tool printed,
stdout and stderr interleaved, on `stderr`, and their `message` names the
reason, the key, artifact or subject, and the status or detail where the
reason carries one. An `ActionCacheError` `archiveFailed` renders its
`detail`, which is the kit's own sentence about resolving the paths (none
matched, a `~` with no home directory, an unusable pattern, a directory that
could not be read), never `tar`'s text. Each has `messageWithOutput()`: the
message, then `:\n` and the last 2000 characters of `stderr`, for a caller
that writes the failure to its own log. The spans over a tool
(`ActionCache.save` and `restore`, `Artifact.upload` and `download`,
`ToolInstaller.extractTar`, `extractZip` and `provisionArchive`,
`PackageManagerInstaller.install`) end with a withheld success value and a
stand-in error without `stderr`, and the caller receives the real ones (see
[github-actions observability](../modules/github-actions.md#observability)).

### Protocol details

The RPC client decides retryability structurally: one module owns the
call, the conflict sentinel and the retry policy, and applies the retry
itself so no protocol can ship without it. It also bounds each attempt, 30
seconds by default: the backend answers in well under a second, and an
accepted connection that never answers otherwise fails only at the HTTP
client's own headers timeout (five minutes on `FetchHttpClient`), multiplied
by the retries. A timed-out attempt retries like a transport fault and,
last, reports `unreachable` naming the bound. Both camelCase and snake_case
field spellings are read from the backend, because the two halves of the
internal protocol disagree, and a non-retryable failure never sleeps. The
results backend is reachable only from a `uses:` step — its environment
variables are injected into action execution contexts, not shell steps —
and all three services report that as a misconfiguration naming the
absent variable. The runtime token from that backend is never
declassified: it is wrapped immediately at the read and leaves only
through the HTTP client's bearer-token helper, which accepts a `Redacted`
directly (see
[the declassification invariant](../invariants/redacted-value-only-in-secret.md)).
Artifact backend ids come from that token's own `scp` claim, decoded
from the plaintext before it is wrapped.

Artifact facts worth not re-deriving: the create call's protocol version
is unrelated to the marketplace action's version; finalization hashes the
stored archive streamed, not read, because an artifact has no upper bound
on size; entries are stored relative to the root directory; and a
conflict on create is a failure, unlike the cache, because a run may hold
one artifact per name. The cross-run artifact lookup is deliberately not
implemented — see
[no cross-run artifact lookup](../limitations/actions-storage-no-cross-run-artifact-lookup.md).

### Cache keys and file hashing

The key ladder is its own concept module: every rung ends in the
separator (GitHub matches restore keys as bare prefixes, so a rung
without one also matches an unrelated cache), a one-segment key gets no
rung at all (an empty prefix matches every cache in the repository), and
branch-aware derivation orders segments so the first fallback stays on the
branch. `CacheKey.withNamespace` puts its segment **first** and drops the
ladder entirely: restore keys are prefix matches, so folding a bust token
in later would leave an ordinary run's rung prefix-matching busted
entries. A caller who wants an in-namespace ladder follows with
`withRestoreDepths`. `CacheKeyError` is a per-reason union whose members
each carry their own required field. Building a key is checked apart from
it: `of`, `forBranch` and `withNamespace` throw a `CacheKeyInvalidError`
(`CacheKeySegmentError` naming the segment's `index` and whether it is
`empty` or holds a `reservedCharacter`, or `CacheKeyTooLongError` with the
`length` past `CacheKey.maxLength`, 512), and `fromSegments` answers the
same error as a `Result`, so a key built from data becomes a warning and an
uncached run instead of a defect. The schema still refuses the same values
for a direct `CacheKey.make`; the typed check runs first so its message says
which rule broke. `rung(depth)` answers one rung as text, the same string
`withRestoreDepths([depth])` emits. Segments join with `-`, so a `-`
inside a segment lets one key's rung prefix-match another key
(`pnpm@12.10.1-` prefixes `pnpm@12.10.1-beta.1-…`); `CacheKey.encodeSegment`
percent-encodes `%`, `-`, `,` and line breaks, one to one, so an encoded
segment holds no separator and always satisfies the segment grammar when
non-empty.

The restore policy is a three-point space carried on the typed key, and
`ActionCache.restore` picks it up through that key alone. Absence means
the default every-prefix ladder. `withRestoreDepths([4, 3])` carries an
explicit ladder — each depth is the number of leading segments a rung
keeps, emitted in the order given — because the default ladder drops
digest segments a five-segment key must never lose; a depth outside
`1..segments.length - 1` is refused at construction. `withoutRestoreKeys()`
is the same field carrying **zero** rungs: an exact-match-only restore
sends an empty `restore_keys` and never falls back. `CacheKey.digest(input,
length = 8)` is the segment-safe short digest for **non-file** segments (a
version list, a branch name): sha256, lowercase hex, truncated to satisfy
the segment grammar so it drops into `CacheKey.of` unchecked; a length
outside `1..64` is wiring, not data, and throws a `RangeError`. An object
input is digested as its `@effected/crypto` `StableJson` text, so two
objects that differ only in key order share a digest; one with no stable
text throws its `StableJsonError`, and a caller holding unvouched data calls
`StableJson.encodeResult` itself and digests the text. The service compares keys
without regard to case and `encodeSegment` keeps case, so a segment whose
case matters goes through `digest`, whose lowercase hex no comparison can
fold; an encoding that marks upper case was rejected as a second
escape scheme to keep one-to-one for a need `digest` already meets. File
content stays with `hashFiles`.

`ActionCache.save` resolves its `paths` as glob **patterns** before `tar`
sees them, with `actions/cache` parity: a matched directory archives
recursively, a pattern matching nothing (including an absent literal)
drops silently, and a list resolving to nothing fails typed rather than
reserving an entry no archive backs. The entry **version** is a digest of
the *literal* pattern list and the compression method on both sides —
resolution feeds `tar`, never the version — so `restore`, which resolves nothing, derives the same
version for free and `paths` must be the same literal list the save used.
The engine is
[`glob`](../modules/glob.md), never `@actions/glob`. An absolute path is a
pattern like any other, so a path holding a glob character matches
something else or nothing. `ActionCache.literalPath(path, sep)` escapes the
path with `GlobPattern.escape`, turning `\` into `/` first unless `sep` is
`"/"`, and a caller passes the escaped text on both sides.

**Version, compression and archive layout are `actions/cache`'s own**, so a
sibling `actions/cache` step and this package restore each other's entries.
`internal/cacheArchive.ts` spells them, from `@actions/cache` 6.3.0
(`actions/toolkit` commit `01538f29`, `packages/cache/src/internal/`):

- **Method.** `zstd --quiet --version` is run once per layer, on first use.
  Any output means zstd and none, a failed spawn included, means gzip. The
  hashed spelling is `zstd-without-long`; no `--long` is passed.
- **Version.** `sha256([...paths, method, "windows-only"?, "1.0"].join("|"))`,
  the marker on a Windows runner only and dropped by `crossOsArchive: true`
  (upstream's `enableCrossOsArchive`), which both calls must agree on.
- **Layout.** Every match is named relative to `GITHUB_WORKSPACE` (the working
  directory without it), `../..` included, and packed and extracted with
  `-P -C <workspace>`. The restore creates the workspace. A name either `tar`
  would read as an option gets a `./` in front, which names the same file; the
  toolkit has no such guard and fails or misreads it.
- **`tar`.** Linux `tar`; macOS `gtar` when it can be run, else BSD `tar`;
  Windows Git's GNU `tar.exe`, else a GNU `tar` on `PATH`, else the system BSD
  one, which packs and compresses in two processes. The steps run in the
  scratch directory with `MSYS=winsymlinks:nativestrict`, and any exit but 0
  fails; a bridged entry on Windows, below, is the exception.

The Windows command lines, `tar` selection and version marker are **built from
the upstream source, not run on a Windows runner**, and neither is GNU `tar` on
macOS: tests pin their text. The same lines were run by hand
through GNU `tar` 1.35 on Linux, and the integration test runs whatever `tar` its
machine has, both ways against upstream's own command lines.

**A workspace reached through a symbolic link is read through its real path**,
which is this package's one departure from upstream's names. `tar -C` follows a
link, so on a self-hosted runner whose work directory links to another disk the
`..` steps of a path outside the workspace must start at the link's target; from
the lexical path `tar` finds nothing there. `save` pairs the workspace, and each
directory above it whose real path is another one, with that real path, and
rewrites the literal part of a pattern that falls under one of them. Matching
and naming then both happen in real paths, so:

| Path, with the workspace a link | Entry name |
| --- | --- |
| Inside the workspace, relative, by the link or by its real path | `store/…`, and an exclusion matches in any spelling |
| Outside, sharing no linked directory with the workspace | `..` steps from the link's target |
| Outside, beside the workspace under a linked parent (`_work`) | `../store`, as upstream names it |
| A relative pattern with `..` | Climbs from the link's target, as a shell in the workspace does |

The rewrite is textual, so an exclusion that reaches the link's own name through
a wildcard (`!**/linked/store/secret`) does not match. A workspace that is a real path,
as on the hosted runners, or that does not exist, is used as given, and the names
are upstream's. `tar -C` and the directory a restore creates are always the
workspace as given, so a restore follows the link wherever it points then. One
case remains, as upstream: an outside path saved under a real workspace and
restored under a linked one lands beside the link's target, and still reports its
hit.

**The second lookup is the kit's own bridge, absent upstream.** Before it
followed upstream, `ActionCache` filed every entry as gzip with absolute names
under `[...paths, "gzip", "1.0"]`. A restore that misses looks that version up
too whenever it is not the version it just asked for (a runner with zstd, or
Windows), in one best-effort attempt, and extracts it as it was written: the
`tar` on `PATH`, `xzPf`, on Windows `xzPkf` with exit 1 accepted. `-C
<workspace>` is added, because a runner without zstd now files
workspace-relative archives under the same version off Windows. Such a hit is
never `exact`, so a caller that saves on every non-exact hit replaces the entry
and the bridge serves it once. Without zstd and off Windows the two versions are
one: the first lookup finds the old entry, which can be `exact`, and no second is
made. The bridge also lets a runner with zstd read a gzip entry a runner without
it saves today, off Windows, though not the other way round. A save neither looks for that version nor
writes it. The bridge may be deleted at any time, for one miss per entry not
yet replaced.

**Keys are held to GitHub's limits before anything is sent**: at most ten
together, each at most 512 characters and without a comma, or the call fails
`invalidKey` naming the key at fault. A `CacheKey` cannot break the last two,
but its default ladder passes ten keys at eleven segments.

`save` answers `"written"` when the call uploaded and finalized the entry
and `"exists"` when the key was taken, which is a success that is not this
call's archive. It looks the key up, with the key's own ladder or the
`restoreKeys` option in its place, before it runs `tar`: an exact hit answers `"exists"` with nothing packed, and any
other answer, a failed lookup included, packs and then reserves, where a
conflict answers `"exists"` too. The lookup is one attempt, and only
`misconfigured` fails the save from it. It reserves after packing because an
abandoned reservation holds its key for 24 hours
([decision](../decisions/cache-save-looks-up-before-packing.md)). `restore` answers `Option.none()` for a miss or
a hit `{ matchedKey, exact }`. `matchedKey` is `Option.none()` when the
service named no key: the service prefix-matches the primary key as well as
the restore keys, so an unnamed hit is never read as the primary. `exact`
compares a named key with the primary as `actions/cache`'s `isExactKeyMatch`
does (`localeCompare` with `sensitivity: "accent"`, so case is ignored), and is
`false` for every bridged entry.

Both members take `ActionCacheOptions`, `crossOsArchive` and the time bounds,
as their last argument. `restore`'s is `ActionCacheRestoreOptions` and `save`'s is
`ActionCacheSaveOptions`; each adds `restoreKeys`, which replaces the key's
own ladder whole (`[]` sends none), so a timeout never needs a
placeholder restore-key list. `timeout` bounds the whole call,
has no default and fails `timedOut`; `requestTimeout` replaces the RPC
attempt bound and `stallTimeout` the transfer stall bound, the latter only
for the built-in transport. A bound that is not a positive duration (`NaN`
included, which `Duration` would read as zero) dies with a `RangeError`.
Every `tar` the cache spawns carries `forceKillAfter`, five seconds: the
spawner's scoped release sends `SIGTERM` and otherwise waits on the child
without limit, so a `tar` that traps the signal would hold a timed-out call
open. The archiver commands `Artifact` and `ToolInstaller` share, the
ambient `npm --version` probe and the checkout's `icacls` carry the same
grace.

The doubles are `ActionCache.makeTest` / `layerTest`, whose unstubbed
`restore` answers a miss and whose unstubbed `save` dies, and
`TestActionCacheService.make({ defaultBranch? })`, an in-memory cache service (the Twirp RPCs and
signed blob urls, with `env`, `envAt`, `envFor`, `httpClient`, `handle`, `entries`, `calls` and
`missNextLookups`) for a test of the live `ActionCache.layer` end to end.
It scopes entries by ref as the real service scopes them by runtime token:
`envAt(ref)` mints a token for a job on that ref, a save belongs to its ref
(two refs may each hold one key), and a restore runs the whole lookup over
its own ref's entries and then the default branch's, never a sibling's. The
live `ActionCache` reads no ref; scoping is the service's alone, which is
why the double models it on the token.

File hashing is byte-compatible with the official glob action: sorted,
de-duplicated, each file's digest fed into the accumulator as binary, not
hex. Discovery and matching are two deliberate halves — `glob` is a
matcher, not a walker — and `CacheKey.matchingFiles` walks through
[`walker`](../modules/walker.md)'s `Descend.descend` (files only, one root per
include, `prune: []` so nothing is skipped implicitly, because the
runner's own `hashFiles()` prunes nothing either). An include pattern with no slash matches at the workspace root only, so `pnpm-lock.yaml` and `*.yaml` never reach a nested file and `**/pnpm-lock.yaml` is the spelling for any depth. Symlinked directories
are followed (`followSymlinks: true`) for parity with `@actions/glob`'s
default, `Descend.descend`'s real-path cycle guard keeping link loops finite;
note the walk is therefore **not** workspace-bounded under links — a
symlinked directory targeting outside the workspace is descended and its
files enter the key, as `@actions/glob` does. `ActionCache`'s own path
resolution stays hand-rolled, because cache paths are usually directories,
which `Descend.descend` never matches.

### Tool and package-manager installation

`ToolInstallerError.subject` is required, not optional. For a download it
is the URL through `@effected/crypto`'s `HttpRedaction.url` (userinfo and
credential query values such as a SAS `sig` read `REDACTED`), and a kept
HTTP cause goes through `HttpRedaction.cause`, because a signed download URL
carries its credential and core's `HttpClientError` keeps the live request
as a readable field. The same scrub applies to every HTTP cause the
package keeps: `OidcTokenIssuer`, the Twirp results client behind
`ActionCache`, `Artifact` and `GitHubCacheBlobStore`, and the S3
`BlobStore`. The blob transport keeps its failure as
`BlobTransferError.cause` in the shape of a `BlobRequestError`: `name`,
`message`, `statusCode`, the service's `code` and `requestId`, the method and
the URL with userinfo and the SAS `sig`, `se`, `st`, `sp`, `sip`, `skoid`,
`sktid`, `skt`, `ske`, `saoid`, `suoid` and `scid` values `REDACTED` (through
`internal/blobCause.ts`). The request, its headers and `set-cookie` are never
kept. Downloads go through core's HTTP client and stream to disk; extraction requires core's
subprocess contract in `R`. Installs stage then swap: extract into a temp
directory under the cache root and rename into place, so a failed install
leaves nothing at the cache path (a lookup reports an empty directory as a
hit) and a re-install replaces rather than merges. The staging directory
lives under the cache root because a rename across filesystems is not
atomic. Temporary files, a `download`'s and an extract given no
`destination`, go in a fresh directory under `RUNNER_TEMP`, which the runner
empties after each job, or under the OS temp directory off a runner. A bare
`download`'s file is the caller's only on success: on any other ending (a
failed or timed-out attempt, a digest mismatch, an interruption mid-body)
its directory is removed, so a retried or cancelled download leaves no
partial file. A destination-less extract's directory is the caller's, and
nothing removes it. Tool installation takes no edge to [`runtimes`](../modules/runtimes.md):
that package's `RuntimeDistribution` module answers where a Node.js, Bun or Deno
release downloads from and how its archive is laid out (`url`, `format`,
`subdirectory`, `binary`), and this one takes those fields and installs
files. The descriptor spreads straight into `provisionArchive` beside `tool`
and `version`; the action, not this package, imports both.

Two packaged workflows cover the compositions with no per-tool variation,
and both answer `ProvisionedFile`, `{ directory, binDir, binary, hit,
verified, replaced }`, with `binDir` the directory to `addPath`, `binary` the
binary's full path, `hit` whether the cache answered without an install,
`verified` whether the answer was checked against the call's `sha256` and
`replaced` whether a cached entry failed `verify` and was installed again. They share one
hit rule: **a cache hit is answered only when `binDir/binary` and every
`requires` path resolve, through any symlink, to a file inside the entry**; a
hit missing one, or whose file links out of the entry, is a foreign or
partial entry and is reinstalled over, not answered. Both remove their download however the call ends,
interruption included, and every cache entry is mode `0o755` off Windows,
the entry directory as well as the binary.

- `ToolInstaller.provisionFile` is a single bare binary (biome, and every
  Rust or Go tool shipped as one executable): `find` → `download` → chmod
  `0o755` (skipped on Windows, and done **before** caching, so the cache
  never holds a non-executable tool) → `cacheFile`, where `binDir` *is* the
  cached directory.
- `ToolInstaller.provisionArchive` is an archive whose binary sits at a
  known path inside it (Node, Bun, Deno): `find` → `download` → extract
  (`format: "tar"` is a tarball under any compression `tar` detects with `tar xf` — gzip, xz, bzip2 or none — and `"zip"` a zip) into a `.staging-*`
  directory under the tool-cache root → check the binary is there
  (`layoutUnexpected` when it is not) → chmod → rename into
  `<tool>/<version>/<arch>`. `subdirectory`'s **first segment is the
  archive's wrapper directory**, stripped so the wrapper's contents are the
  cached entry, and the remaining segments are `binDir` inside it (Node's
  `node-v<v>-<os>-<arch>/bin` caches the wrapper's contents with `binDir`
  its `bin`). That gives the canonical layout every other tool-cache writer
  uses, so a `setup-*` action's entry is recognised as a hit. An absolute
  `subdirectory` or a `..` segment fails `layoutUnexpected` before anything
  downloads. **Symlinks may not escape:** links inside the tree are kept
  (Node's `bin/npm` links into its own `lib/`), but the binary must resolve
  inside the entry, checked before any chmod, and a link out of it is
  `layoutUnexpected`, as is a wrapper directory that is itself a symlink. A
  failed or interrupted run leaves at most a `.staging-*` directory, which
  `find` never reads as a hit. **`requires`** names files that must be in the
  entry, each relative to it and checked as the binary is (inside the entry,
  through no link that escapes it) but never made executable, for an archive
  that ships no executable (a shell library); `binary` is then optional. A
  call names a `binary`, a non-empty `requires`, or both: the types reject
  a call naming neither, and from JavaScript it fails `layoutUnexpected` before anything
  downloads, since with nothing to look for every directory would be a hit.
  A missing required file fails `layoutUnexpected` with `required` naming it.
  The overloads type the answer's `binary` as `string` when the call named
  one and `string | undefined` when it named only `requires`.

All three of `download`, `provisionFile` and `provisionArchive` take an
optional `sha256` (64 hex digits, either case), checked by streaming the
file on disk back through the hash before anything is extracted or cached.
A file that hashed to something else is removed and fails
`integrityMismatch`, always carrying both `expected` and `actual`; a
mismatch is not retried. A digest that is not 64 hex digits fails
`integrityUnverifiable` before any request, `expected` holding it as given,
and a downloaded file that cannot be read back to hash is removed and fails
`integrityUnverifiable` with no `actual`.

A hit is not re-hashed; it is checked against a record. An install by
`provisionFile` or `provisionArchive` that verified a `sha256` writes
`.effected-integrity.json` at the entry's root, holding `{ "package":
"sha256.<lowercase hex>" }`: the same file and the same `{ package?, native?
}` shape `PackageManagerInstaller` writes (below), one module
(`internal/integrityRecord.ts`) owning both, so an entry has one record
whichever installer wrote it and a record an earlier release wrote reads
unchanged. `ToolInstaller.integrityRecordName` names the file;
`ToolInstaller.integrityRecord(sha256)` (pure, over `@effected/crypto`'s
branded `Sha256Hex.Sha256Hex`) answers its text and
`ToolInstaller.writeIntegrityRecord(directory, sha256)` (a plain string,
decoded, `integrityUnverifiable` when malformed) writes it at `0644`, for a
harness seeding a real tool cache. `provisionBuild` runs the caller's build at
the entry's final path (a baked install prefix would not survive a rename),
after moving any old entry aside to a `.staging-*` name; it writes the record
`{}` last, as the entry's completion mark, and its hit needs any well-formed
record plus the binary and `requires` files. Unlike `provisionFile` and
`provisionArchive`, it also takes a call that names neither (a third overload,
for a tool the caller builds from its own commands and proves with its own
check): the record alone is then the hit and the build is checked only for the
record write, `binDir` is the entry or the caller's (still `layoutUnexpected`
outside it), and the answer's `binary` is `undefined`. A record already in the
prefix when `build` returns (a cache restore inside `build` brings one back) is
removed and written again, so it never vouches for the build. Until that write,
though, a restored record makes the tree look complete to a process killed
mid-build; a caller without `verify` closes that window by removing the
restored record right after its restore. A symbolic link at the entry's path is
never a `provisionBuild` hit, on any overload, whatever it points at: the
installer never writes one there, so it is evicted as a link (as `remove`
evicts one, its target left alone), `verify` never sees it, and the call
builds as on a miss. `find`, `provisionFile` and `provisionArchive` still
follow a link there, and answer a hit through it when its target holds what
the call checks. A failed, dying or interrupted
build removes its tree and renames the old entry back, best-effort: a tree
whose removal fails (a build can leave owner-read-only directories, as Go's
module cache does) has owner `rwx` restored on every directory in it, links
not followed, and is removed once more. A rollback step that still fails, or
a failed delete of the old entry after a successful build, is logged at
warning naming the paths and never replaces the build's own failure; the old
entry is then stranded under its `.staging-*` name, which `find` never reads
and nothing sweeps (a sweep would race the other installers' live staging
directories in the same root), and a partial tree left at the entry's path
has no record, so the next call builds over it. Two concurrent builds of one
tool, version and arch are unsupported: nothing serialises them.
The same removal, the module-level `treeRemover` (owner `rwx` restored on
every directory, links not followed, then one retry), serves every removal of
a tool tree, not only the build's (effected#1717): the old entry
`swapIntoCache` removes (still `cacheFailed` when it cannot go), `staged`'s
staging directory (removed however the call ends, so `provisionArchive` no
longer removes it itself), the source a cross-filesystem `cacheDir` copied,
`remove`'s renamed tree, `place`'s old target and swept leftovers, a record
path an artifact filled, and `layerTestOnDisk`'s erase. A removal past the
point where the call can fail logs at warning naming what it left, except the
download's temporary directory, removed silently because it sits under
`RUNNER_TEMP`, which the runner empties. The tests seed the modes and refuse
an unlink under a read-only directory through `@effected/memfs`'
`MemoryFileSystem.directoryWritePermission`
(`__test__/ToolInstaller.removal.test.ts`, `ToolInstaller.build.test.ts`). Both installers
write it at mode `0644` whatever the process umask (the write's mode, then a
`chmod`, since a mode given to the write is masked): a long-lived self-hosted
tool cache can be read by another user, and a record an umask of `077` hid
would turn every later hit into a reinstall. The record is written into the **staged** entry, before the swap,
so an entry never exists without it; whatever the download put at that path
is removed first even when there is no digest to record, so an archive cannot
vouch for itself. A call with a `sha256` answers a hit only when the record (a
regular file resolving inside the entry) holds that digest; any other entry
(no record, one installed without a digest or under another, a
`PackageManagerInstaller` record of another algorithm, one the runner image
or a `setup-*` action wrote) is downloaded again, checked and installed over
through the same stage-then-swap, logged at info, and a download that fails
its check leaves the old entry in place. A call without a `sha256` answers a
hit as before and reads no record. `verified` is therefore `true` exactly
when the call gave a `sha256` and succeeded, as `CachedPackageManager.verified`
is for a package integrity, and `false` without one. A tool cache written by
a release before this rule holds no records, so its first digest-carrying
call per entry reinstalls once. A `binary` or `requires` path naming the
record at the entry's root (compared case-insensitively) fails
`layoutUnexpected` before anything downloads, since the record would answer
for a file the artifact never shipped. `place` leaves the record in the tool
cache: it is removed from the copy before the swap, because it describes the
install of that entry and nothing outside the tool cache reads it.
`ToolInstallerError`'s `reason` is therefore `downloadFailed`,
`extractFailed`, `cacheFailed`, `integrityMismatch`,
`integrityUnverifiable`, `layoutUnexpected` or `placeFailed`, and it must stay
a subset of `PackageManagerInstallerError`'s, `placeFailed` alone excepted:
`PackageManagerInstaller` maps every `ToolInstallerError` onto its own error
reason for reason, so a reason added here and missing there stops that mapping
compiling, and it never calls `place`, so it never raises that one. The mapping keeps a
mismatch's digests, respelled `sha256.<hex>` in that surface's
`<algo>.<hex>` form, and carries no digest on an `integrityUnverifiable`,
as that surface's never does.
Both take `reinstall: true` to skip the hit check and install over the entry,
for a caller whose own check of a hit failed (a binary whose `--version`
names another version). The entry stays until the new one is staged and
checked, through the same stage-then-swap, so a failed reinstall leaves the
old entry in place. `ToolInstaller.remove(tool, version)` evicts an entry
without installing and answers whether there was one: the entry is renamed to
a `.staging-*` directory (which `find` never reads as a hit) and then deleted
best-effort, so a removal that fails or is interrupted part-way never leaves a
partial entry; a link at the entry's path is removed as a link, its target
left alone; the `<arch>.complete` marker beside it goes too; an absent entry is
`false`, not an error, and a rename the filesystem refuses fails `cacheFailed`
naming the entry; once the rename succeeded the call answers `true`, and a
renamed tree that cannot be deleted is logged at warning naming its
`.staging-*` path (silent before effected#1717). The tool cache is shared: the entry may have been written by
the runner image or another `setup-*` action, and its removal reaches every
later step on the runner.

`verify` on `provisionFile`, `provisionArchive`, `provisionBuild` and
`PackageManagerInstaller.install` is the caller's own check of the entry the
call is about to answer (running the binary for its version, say), applied on
a cache hit and on a fresh install alike; the entry it receives carries `hit`
to say which.

- **A hit that fails it** is evicted, as `remove` evicts one, and installed
  once more; the fresh entry is checked again, and the answer says
  `replaced: true`.
- **A fresh install that fails it** is evicted best-effort, so the next run
  does not find a tool that already failed, and the call fails with the error
  `verify` failed with: the call's error is the installer's own or the
  caller's, typed, and its requirements are `verify`'s. There is no second
  install.
- **On `provisionBuild`, a hit that fails it is removed before the rebuild**,
  so a rebuild that then fails leaves nothing at the entry and fails with the
  build's error: an entry the caller proved bad is never renamed back. Only
  `reinstall: true` without `verify` keeps the rollback above. `verify`'s error
  and requirements are their own type parameters, apart from `build`'s.
- **`VerifyInconclusive`** is the check that could not run (no scratch
  directory, no shell): a `verify` that fails with it, wrapping its own error in
  `cause`, fails the call with that wrapper unchanged, on a hit or a fresh
  install, and nothing is evicted or installed, so the next call checks the
  entry again. Its `message` is fixed text, never the cause's. The caller
  unwraps it with `Effect.catchTag("VerifyInconclusive", (e) =>
  Effect.fail(e.cause))`.
- **`reinstall: true`** skips the hit check, so `verify` runs once, on the
  fresh install, and a failure fails the call as above.
- **A defect or an interruption** inside `verify` is not a failed check: it
  ends the call as it is, and nothing is evicted.
- **It runs outside the kit's spans**, so what it failed with is in no span
  exit the kit records, no log line and no `show`. The eviction and the second
  install are the installer's own work, spanned as `remove` and the
  `provision*` call are. Only the caller, who gets the error, decides whether
  it is safe to print.
- **`PackageManagerInstaller.install` with `verify` is never answered by the
  runner's own npm**, whatever `allowAmbient` says: that npm is not an entry
  the installer can evict and install again, so the checked entry is always a
  tool-cache one, and `CachedPackageManager` carries `replaced` as the
  provisioning answers do.

`ToolInstaller.place(entry, target)` copies a cached entry to a directory the
caller chooses, for a tool that must live outside the tool cache (a shell
library under the user's data directory). It makes `target`'s parent, copies
`entry` into a `.place-<target name>-<suffix>` directory beside `target` and
drops the entry's integrity record from the copy,
renames whatever is at `target` aside to another such name (a link there moves
as a link and what it points at is left alone), renames the copy into place,
then deletes what was moved aside, best-effort. So the copy never merges with
what was there. Only the copy into staging can be interrupted: the swap
(moving the old target aside, renaming the copy in) is uninterruptible, so an
interruption never leaves `target` empty. A process killed between the two
renames (not an interruption, which cannot land there) leaves no `target` and
the old copy under its staging name; the next successful `place` of that target
puts its copy in and sweeps the old one with any staging the killed call left
(pinned on a real disk). A copy that fails or is interrupted
leaves `target` as it was; a copy that the filesystem refuses to rename in has
the old target renamed back, best-effort; either way its own staging directory
is removed. A delete or a rename back that fails can leave a staging name
beside `target`, and a later successful `place` of that target, once its copy
is in, removes every name of exactly that kind (the prefix followed only by
letters and digits, so a sibling `<name>-x`'s names are never touched; a link
is removed as a link). A failed `place` sweeps nothing, because a failed rename
back can leave the one old target at a staging name. Two concurrent `place`
calls to one target can sweep each other's staging, so serialize them. The
staging name is longer than the target's, so a target name near the 255-byte
limit can fail `placeFailed` where the copy itself would have fit. Modes are
kept, a link inside the entry is copied as a link, and a link at `entry`
itself is resolved first so `target` is never a link back into the tool cache.
Any failure is `placeFailed`, its `subject` the target and the filesystem's
failure its `cause`, which `show` prints with the target.
`ToolInstaller.show(error)` and `PackageManagerInstaller.show(error)` print an
installer error as one log-safe line and never the extraction tool's `stderr`
(which `ToolInstallerError.message` never carries either; `messageWithOutput()`
renders its tail on request) or the `cause`; a url subject, a `registry` option's included, loses its
userinfo, query and fragment first. A `layoutUnexpected` from
`provisionArchive` carries the caller's `binary` and, when given, its
`subdirectory`, both optional on `ToolInstallerError`; its message and
`ToolInstaller.show` name them (`layoutUnexpected: "<url>": binary "node" in
subdirectory "node-v22/bin"`), so the failure says what was looked for.
`PackageManagerInstaller`'s mapping leaves them on the `cause`, since that
installer never calls `provisionArchive`.
An integrity failure's `subject` is the redacted address the artifact was
fetched from, for both of `PackageManagerInstaller`'s artifacts alike, never
the temporary file it was saved to. No failure from a composite names a
temporary path: an `extractFailed` from `provisionArchive` or
`PackageManagerInstaller.install` names the redacted address too, a chmod
`cacheFailed` from `provisionFile` or `provisionArchive` names the tool, and a
`PackageManagerInstaller` `cacheFailed` while writing a shim, the integrity
record or the native binary into the staged entry names the file at the path
it was to have in the tool cache. A direct `extractTar` or `extractZip` call
names the archive path the caller passed, its own value.
A tool whose install needs more than either workflow (shims, an overlay, a
layout fixup beyond stripping one wrapper) still composes `find` →
`download` → `extractTar` → `cacheDir` itself.

`ToolInstaller.makeTest(overrides?, options?)` and `layerTest` take a
second argument, `{ cached: [{ tool, version, files?, sha256?, directory? }],
installs? }`, that seeds a
tool cache: the double's `find`, `provisionFile` and `provisionArchive`
then answer from it under the live hit rule instead of dying, so a test
says "cached but without its binary" with `files: []` and pins the
reinstall by stubbing `download`. An explicit override still wins over the
model, and an entry's `directory` names where that entry is when a test made
the directory itself: `cachePath`, `find` and the `provision*` answers then all
name it, never one path for one call and another for the next. An entry's
`files` is a list of `/`-separated paths or a record mapping each path to its
contents; `makeTest` reads only the paths. `ToolInstaller.layerTestOnDisk(overrides,
{ root })` is the same model with the files on disk, for a test that runs the
binary it was handed: it writes each seeded entry's files (mode `0o755`, the
listed contents, or empty for a listed path) at the entry's `cachePath` under
the **required** `root`, so the double never writes into the runner's own tool
cache, and needs `FileSystem` and `Path`. A `provision*` call that takes the
install path replaces the entry's directory with the files the install
leaves, and `remove`, and a `verify` that evicts, delete it, as the live layer
does; `place` copies on disk as the live layer does. Its `provisionBuild` runs
for real with no override: the caller's `build` runs at the entry's path under
`root`, emptied first, the record `{}` is written beside what it wrote, and
`verify` runs on the fresh build and on a hit, a failed hit evicted before the
rebuild, so a consumer needs no helper lifting the live member into a double
(`layerTestOnDisk({}, { root: scratch, arch: "x64" })` over
`NodeServices.layer`). It differs from the live layer only where the model
decides: a hit is a seeded or built model entry, never a tree read off the
disk; the `binary` and `requires` check reads the declared `installs` entry,
and without one an empty file is written at each checked path the build did
not leave; and no link at the entry's path is looked for.
An entry's `sha256` is the digest its integrity record holds: the doubles
apply the live record rule, so a call with a `sha256` hits a seeded entry only
when it declares the same digest (either case), and otherwise takes the
install path, which records the call's own digest (an `installs` entry's
`sha256` is ignored). A seeded entry with none is an entry with no record: a
call without a digest hits it with `verified: false`, a call with one
reinstalls through the double's `download` and then hits it, as a tool cache
an earlier release wrote does live. A malformed `sha256` fails
`integrityUnverifiable` before the double's `download`, as the live download
refuses it before any request. `layerTestOnDisk` writes the record file the
live install would, and `place` leaves it behind. An override's answer may
leave `verified` out, and it is then `false`.
`installs: [{ tool, version, files?, directory? }]`, beside `cached` and in
its shape, says what a tool's install leaves: a missed call runs the double's
`download`, installs that entry, and records it in the model so the next call
is a hit. A tool and version with no `installs` entry installs an empty file
at each path the call checks (the binary and each `requires` path). A declared
install that lacks a checked file fails `layoutUnexpected`, as the live check
does, and records nothing. Without `layerTestOnDisk`, `place` succeeds for an
entry the model holds and fails `placeFailed` otherwise, and writes nothing.
A `verify` runs as in the live layer, evicting through the double's `remove`.
`ToolInstaller.recording(overrides?, options?)` is `makeTest` with the cache
model always on and its `place` calls recorded: it answers `{ layer, calls(),
placements() }`. `calls()` is every `place` call in call order, a
`ToolInstallerPlaceCall` `{ entry, target, exit }`, with no model check: a
refused call, one a `place` override answered (for an entry staged as a
directory outside any model) and an interrupted one are all recorded.
`placements()` is the narrower reading, a `{ tool, version, entry, target }`
per successful `place` of an entry the model holds; a `place` override
replaces the model's member, so it adds none there. Nothing is written (use
`layerTestOnDisk` to see files).
`provisionFile` and `provisionArchive` overrides (on `makeTest`, `layerTest`,
`recording` and `layerTestOnDisk`) are plain, non-generic functions from the
call's options to a `ToolEntry` (`ToolInstallerTestOverrides`), handed the
options without `verify`, typed `Omit<…, "verify">`. The service's own members
are generic in `verify`'s error and requirements and `provisionArchive` is
overloaded, so a signature taken from them makes every stub restate it; the
`Omit` keeps a function declared over the whole options type, with or without
type arguments, assignable too. The double runs the call's `verify` over the
override's answer, and when a hit fails it, evicts the entry (through the
model's `remove`, the `remove` override, or nothing when the double has
neither) and calls the override again with `reinstall: true`, checking that
answer once more. The plain shapes have names for a helper that returns one:
`ToolInstallerTestProvisionFile`, `ToolInstallerTestProvisionArchive` and
`PackageManagerInstallerTestInstall`. Each `ToolInstaller` double also takes a
`Partial<ToolInstallerShape>` by a second signature, so members typed as the
service's own (a stub against its overloads, a live installer's member) go
through as they are; a single union-typed property would have cost the plain
spelling its contextual typing, so the alternative is a whole-object
signature, and one object mixing a plain member with a service-typed one
matches neither. Such a member is handed the options without `verify` like
any override, so it runs none and its answer carries no `verify` error, and
the double runs `verify` once, over its answer.
`ToolInstaller.cachePath(tool, version)` is the location
contract — the same closure `cacheDir` lands at — so a caller that must
write the final path *into* a staged tree before the swap (a shim naming
its target) asks the installer rather than re-deriving root and arch.

`PackageManagerInstaller` provisions the majors
[the support policy](../conventions/package-manager-support-policy.md)
names, answering a union discriminated on `source`
(`AmbientPackageManager` | `CachedPackageManager`), every tool-cache
answer carrying an `addPath`-able `binDir`. Shims for the npm-registry
managers are written into the **staged** entry, never as a post-swap
mutation, naming their target through `cachePath`; bun's own directory is
its `binDir`, cached whole with `cacheDir` from the zip's `bun-<target>/`
directory, and the bun path deliberately does not route through
`provisionFile` because integrity verification and zip extraction sit
between its download and chmod. The installer decides how to provision by
**artifact layout**, never by major. pnpm 12's
registry package is a wrapper whose `pnpm` bin is a shebang-less
placeholder that pnpm's own install script would overwrite with a native
binary shipped as an `@pnpm/exe.<os>-<arch>[-musl]` optional dependency;
since the installer runs no lifecycle scripts, it performs that overlay
itself when the wrapper manifest's `optionalDependencies` names an
`@pnpm/exe.*` package. The host's `@pnpm/exe.<target>` tarball comes from
the same registry as the wrapper and is verified **fail-closed** — it is a
second artifact the pin never named, so there is no integrity-less posture
to honor — and its executable is copied over the placeholder in the
**staged** entry, where the wrapper's `dist/` sits beside it as the binary
expects. The manifest's `@pnpm/exe.*` version must equal the pin's;
anything else is `layoutUnexpected`.

The native tarball's expected integrity has two sources, settled before the
tarball is fetched. When the caller passes `nativeIntegrity`, a record of
SRI strings keyed by bare package name (`"@pnpm/exe.linux-x64"`), usually
[lockfiles](../modules/lockfiles.md#the-env-preamble-the-pinned-package-manager)'
`PackageManagerLock.nativeIntegrity`, the host's entry is the authority and
the packument is never requested, so a tarball-only mirror suffices.
Otherwise the registry packument's `dist.integrity` for the exact version
is. Either way the strongest listed algorithm is used, and the map is read
with own-property semantics. The supplied map fails closed at every step:

- No entry for the host's package is `integrityMissing`, `subject` naming
  the package. A lockfile records every platform, so a gap means the map is
  inconsistent.
- An entry with no usable SRI is `integrityUnverifiable`, `subject` naming
  the package.
- A tarball hashing to anything else is `integrityMismatch`, `subject`
  naming the tarball url.

Each carries `artifact: "native"`. Without the map, a packument that cannot
be read or lists no usable SRI is `integrityUnverifiable` too. Pins with no
native overlay ignore the option.

The manager's own artifact takes its expected integrity from the pin's
`+<integrity>` tail or from the `integrity` option, an
`IntegrityHashBrand` in corepack `<algo>.<hex>` form (convert a lockfile or
registry SRI with `CorepackIntegrityHash.fromSri`). The option counts
exactly as a pin integrity does: it verifies the same artifact (the
registry tarball for npm, pnpm and yarn 1.x, `yarn.js` for yarn 2+, the
platform zip for bun), satisfies `requireIntegrity`, keeps an npm pin off
the ambient answer, and makes a tool-cache hit match it against the entry's
record. A malformed option is `integrityUnverifiable`. When both are
present and differ, the install fails with `integrityMismatch` before any
cache lookup or download — `expected` is the option, `subject` names the
pin's value, and neither is chosen silently. It governs the wrapper only;
the native binary is `nativeIntegrity`'s, or the registry's.

`integrityMismatch` means only that a supplied digest disagreed: a measured
mismatch carrying `expected` and `actual`, or a pin and option that differ,
carrying `expected` alone. A digest the install needed but could not check
— a malformed option, an entry or packument with no usable SRI, an
unreadable packument, a download that cannot be hashed — is
`integrityUnverifiable`. All three integrity reasons (`integrityMismatch`,
`integrityUnverifiable`, `integrityMissing`) carry a **required** `artifact`,
`"package"` for the manager's own artifact or `"native"` for pnpm's native
binary, and no other reason carries one: the error is a same-tag union of
`PackageManagerIntegrityError` and `PackageManagerInstallFailedError`
([the decision](../decisions/github-actions-per-reason-tagged-errors.md#the-same-tag-union-variant)).

What a tool-cache install checked is recorded in the entry:
`.effected-integrity.json` at its root, beside `.bin`, holding
`{ "package"?, "native"? }` in `<algo>.<hex>` form. It is the record
`ToolInstaller`'s `provision*` calls write (above), one shape for both. `package` is written
only when the manager's own artifact was hashed against a pin or option
integrity; `native` on every pnpm install, since the native binary is
always checked. Nothing to record writes no file. Whatever the artifact
shipped at that path is removed first, so a tarball cannot vouch for
itself, and the record is written into the staged tree, landing in the same
stage-and-rename as the entry. It is a record, not a re-hash: anything that
can write the tool cache can forge it. When the call carries an integrity
(pin tail or option), a hit is answered only if the record's `package`
equals it; with `nativeIntegrity`, the record's `native` must also equal
the host entry's strongest SRI, and a map with no usable entry for the host
fails the hit as it fails an install (`integrityMissing`,
`integrityUnverifiable`). Any other entry, one with no record included, is
not a hit: it is reinstalled over, logged at info. A call with no integrity
answers a hit without any hash.

Both result variants carry `verified: boolean`. It is `true` only on a
tool-cache answer whose caller supplied a package integrity that was
checked for this answer — a fresh download hashed against it, or a hit
whose record matched. pnpm's native binary never moves it (the registry's
record is not the caller's, and `nativeIntegrity` alone leaves it
`false`), and an ambient answer is always `false`.

A pin with no integrity, from neither the tail nor the option, is the
ordinary case: pnpm writes none by default, and in-the-wild `devEngines`
pins routinely carry none. Its download is installed unverified and logged
at debug, never as a warning, and `verified: false` is how the caller
learns it; `requireIntegrity` turns it into `integrityMissing` before the
cache is consulted.

The runner's own npm answers only a pin with no integrity. An npm pin
carrying one is never answered ambient, whatever `allowAmbient` says: the
`npm --version` probe is not spawned, and the pin is installed and verified
like any other, since the runner's npm is not an artifact the installer
hashed.

The layer reads its host lazily: `RUNNER_OS`, `RUNNER_ARCH` and musl
detection (`process.report.getReport()`) are read on the first `install`,
once per layer, never when the layer is built. The ambient
`npm --version` probe runs under
`ChildEnv.withhold(env, ChildEnv.actionAndStepPrivate)`, so it sees no
inputs, state, runtime tokens or runner command files.

`PackageManagerInstaller.makeTest(overrides?, options?)` and `layerTest`
take `{ cached?, runnerOs?, arch?, root? }`; a `cached` entry is
`{ name, version, files?, verified?: { package?, native? } }`, its
`verified` standing for the integrity record. Seeded entries run the live
hit check (record, bun binary, manifest and bins, placeholder) at the
locations `ToolInstaller.makeTest`'s model gives: a hit answers a
`CachedPackageManager`, and anything the live layer would reinstall goes to
the `install` override, dying with its name when there is none. The override is
a plain, non-generic function, handed the pin and the call's options without
`verify` (`Omit<PackageManagerInstallOptions, "verify">`; see
`PackageManagerInstallerTestOverrides`). `makeTest` writes
nothing, so the `directory` and `binDir` it answers name paths that do not
exist; without `cached` it answers from the overrides alone.
`PackageManagerInstaller.layerTestOnDisk(overrides, { root, … })` is the
same model with its entries on disk, for a test that runs what it was
handed: it writes each seeded entry's `files` (mode `0o755`) under `root`,
which is required so the double never writes into the runner's own tool cache,
and writes the `.bin` shims the live cache-hit path writes. It needs
`FileSystem` and `Path`, and does not write the integrity record (`verified` is
judged from the seed). `installs: [{ name, version, files?, verified? }]` on
either double is a seeded entry's shape and says what an install leaves: the
install path then records it in the model (the on-disk double writes its files
and shims), where it took the `install` override alone before. A call with a
`verify` runs as in the live layer, evicting a failing hit through the model
and installing it again, never probing an ambient npm. Without `cached`, the
`install` override answers every call and the call's `verify` runs over its
answer as over a fresh install: one that fails it fails the call, and nothing
is evicted.

Shims follow their target, not their manager: a `.js`/`.mjs`/`.cjs` target
runs under `node`, anything else is exec'd directly. For pnpm 12 that
makes `bins.pnpm` the native executable and `pn`/`pnpx`/`pnx` its
`#!/bin/sh` aliases. A cache hit whose entry still holds the placeholder —
written by a kit at or below 0.13.1, or by a foreign writer that ran no
lifecycle scripts — is not trusted: it is reinstalled over through the
same remove-then-rename swap, because a stale `exec node` shim beside it
would otherwise survive. The error union has eight reasons
(`downloadFailed`, `extractFailed`, `integrityMismatch`,
`integrityUnverifiable`, `integrityMissing`, `unsupportedPlatform`,
`layoutUnexpected`, `cacheFailed`); `unsupportedPlatform` also names a host
pnpm publishes no `@pnpm/exe.*` build for. A pnpm artifact whose manifest declares no `@pnpm/exe.*`
optional dependency is refused as `layoutUnexpected`; it is never shimmed as a
Node entry point. Corepack's `bin/pnpm.mjs` route is deliberately not used: it
downloads the binary on first invocation, mutating the cached entry after
the swap. See
[the placeholder gotcha](../gotchas/pnpm-12-placeholder-bin-runs-under-node.md)
for what the un-overlaid layout looks like from a runner.

## Stability

The protocol surfaces (`ActionCache`, `Artifact`, `BlobStore` and its
backends, `BlobEnvelope`, `CacheKey`, `ToolInstaller`,
`PackageManagerInstaller`) are the contract; `internal/` (the request
signer, the Twirp client, the results-backend reader) is not.
