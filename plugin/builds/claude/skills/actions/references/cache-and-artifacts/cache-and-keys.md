# `ActionCache` paths, and `CacheKey`

## `ActionCache`'s `paths` are glob patterns on save, hashed literally on both sides

`save` resolves `paths` with `actions/cache` parity before archiving:
`**/node_modules` matches directories and archives them recursively;
non-matching patterns — including an absent literal — are dropped
silently; a fully-empty resolution fails typed with zero backend calls;
`~` and `!` work; relative patterns root at `GITHUB_WORKSPACE`.

`restore`'s tar is pure extract and consumes no paths — its `paths`
argument exists only to derive the cache **version**, which hashes the
**literal** pattern list on both save and restore, never the resolved
paths (this matches the upstream toolkit's own version derivation). Pass
the same literal list to both calls, or the entry is invisible on
restore — a glob resolving to different files between save and restore
doesn't matter to the version; only the literal strings do.

An absolute path is a pattern too. A path holding a glob character (a
`HOME` with a `[` in it) matches something else or nothing, and a save
that matches nothing fails `archiveFailed`. Pass such a path through
`ActionCache.literalPath(path, sep)`, `sep` being `Path.sep`, which escapes
it with `@effected/glob`'s `GlobPattern.escape`, and pass the same escaped
text to `restore`. Never hand-roll the escaping. Under `"/"` a backslash is
part of the name and is kept; under `"\\"`, or with `sep` omitted, every `\`
becomes `/` first.

Treat `tar: **/…: Cannot stat` as the signature of a resolution step being
skipped — patterns handed to `tar` verbatim rather than resolved first.
Resolved paths reach `tar` via a manifest file (`--files-from`), never argv — a
workspace-rooted `**` resolution can be tens of thousands of paths, well
past the OS argv length limit.

## An `actions/cache` step shares these entries

The version, the compression and the archive layout are `actions/cache`'s, so
a step using it and `ActionCache` restore each other's entries for the same
key and the same literal path list.

- **zstd when the runner has it, gzip when it does not.** The method is part of
  the version, so a container job without `zstd` does not see an entry a hosted
  runner saved. The other way round, off Windows, the hosted runner finds the
  container's gzip entry on its second lookup, never as `exact`. Install `zstd`
  in both or in neither.
- **Entry names are relative to `GITHUB_WORKSPACE`**, `../..` included. A
  restore on a runner whose workspace is elsewhere puts files beside its own
  workspace, not at the saved absolute path. When `GITHUB_WORKSPACE` is a
  symbolic link, a pattern built from it and a relative one still match the same
  files, and `..` steps climb from the link's target.
- **A Windows runner's entries are its own** unless both calls pass
  `crossOsArchive: true` (`enableCrossOsArchive` upstream).
- **At most ten keys, 512 characters each, no commas.** `save` and `restore`
  fail `ActionCacheError` reason `invalidKey` before sending anything. A
  `CacheKey` of eleven segments or more needs `withRestoreDepths`.

After a miss, `restore` asks once more for a gzip entry stored without a
Windows marker, which `actions/cache` does not do. It asks only when the first
lookup was for another version: on a runner with `zstd`, or on Windows. Off
Windows without `zstd` the first lookup already asked for that version, so a
test that scripts the cache service sees one request there. A hit on the second
lookup is never `exact`: save on it and the next restore finds the entry
directly. On Windows its extraction keeps files that already exist and accepts
`tar` exit code 1; every other extraction overwrites, and any non-zero exit
fails.

## What `restore` and `save` answer

`restore` answers `Option<ActionCacheHit>`: `Option.none()` is a miss, and
a hit is `{ matchedKey, exact }`. `matchedKey` is `Option.none()` when the
cache service did not name the key it matched; never fill it in with the
primary key, because the service prefix-matches the primary key as well as
the restore keys. `exact` is `true` only when the named key is the primary
key, compared without case as `actions/cache` compares them. Save again on
a miss and on every hit that is not `exact`.

`save` answers `"written"` when this call uploaded and finalized the entry
and `"exists"` when the key was already taken. Both are successes; only
`"written"` means this call's archive is in the cache.

`save` looks the key up before it runs `tar`, so a taken key costs one
request and no packing; never add a lookup of your own in front of it. A
failed lookup is not an error: the save packs and reserves. Two jobs that
finish together both pack, because the lookup cannot see an entry another
job is still writing, and the loser answers `"exists"` at the reservation.

Give `save` the ladder the restore used. The lookup asks what a restore
would find, and a ref's own entries are searched, ladder included, before
the default branch's. A `string` alone carries no ladder, so a branch that
holds an older entry of its own is told `"exists"` for the default branch's
entry and keeps restoring the older one. Two ways to give it:

- Pass the same `CacheKey`. It is a schema, so it survives `ActionState` from
  the main phase to the post phase.
- Pass `restoreKeys` beside a `string` key:
  `cache.save(paths, primaryKey, { restoreKeys })`. The rule is `restore`'s:
  the option replaces a `CacheKey`'s own ladder whole, and `[]` means none.

The ladder only steers the lookup. The entry is stored under the key itself,
and only an exact hit on that key answers `"exists"`.

**A job that dies between the reservation and the end of the upload blocks
its key for about 24 hours.** Saves of that key answer `"exists"` and
restores miss. Change the key, for example with `withNamespace`, to get past
it.

## Time bounds and child processes

Both members take an optional last argument. Beside `restoreKeys` it holds
`ActionCacheOptions`: `crossOsArchive` and the time bounds:

- `timeout` bounds the whole call and has no default. Past it the call
  fails `ActionCacheError` reason `timedOut`.
- `requestTimeout` (30 s) bounds one cache-service RPC attempt. A
  timed-out attempt is retried like a transport fault, and the last
  failure is `unreachable`.
- `stallTimeout` (one minute) bounds how long one archive transfer request
  may make no progress: a download must answer within it and then deliver
  a chunk at least that often, and an upload request must answer within it
  plus its size at 256 KiB/s. A slow multi-gigabyte download that keeps
  moving is never cut off. The last stalled retry fails `transferFailed`.
  It applies to the built-in transport, not to one given to `layerWith`.

A bound that is not a positive duration dies with a `RangeError`. Every
`tar` the cache spawns carries `forceKillAfter: "5 seconds"`, so an
interrupted call returns shortly after its deadline even when `tar` ignores
`SIGTERM`.

## `CacheKey`: pure, no service, no layer

`CacheKey` is a `Schema.Class` over validated, comma/newline-refusing
segments, with a restore-key ladder that is **policy-carrying, not only
derived**:

- Absent an explicit policy, every prefix becomes a rung, most-specific
  first.
- `withRestoreDepths([4, 3])` makes the key carry an explicit ladder — each
  depth is the count of leading segments kept, rungs emitted in the given
  order. Order *is* the policy: GitHub tries rungs in the order given.
- `withoutRestoreKeys()` is the exact-match-only spelling — zero rungs.
- `withNamespace(segment)` is the **cache-bust** spelling: it prepends
  `segment` AND drops the ladder. Both halves are one intent — a restore
  key is a prefix match, so folding a bust token in *after* the retained
  prefix leaves an ordinary run's rung prefix-matching busted entries.
  Segment-first means a namespaced key shares no prefix with an
  unnamespaced one; the dropped ladder means no rung can reach outside the
  namespace even when the segment equals an ordinary leading segment.
  Follow it with `withRestoreDepths` to get an in-namespace ladder back
  deliberately.

All four ride the same schema field, survive an `ActionState` round trip,
and pass through `ActionCache.restore(paths, cacheKey)` untouched — never
hand-build a ladder beside a typed key.

Segments are joined with `-`, so a `-` inside a segment breaks the rung
boundary: `CacheKey.of("Linux", "pnpm@12.10.1", hash)`'s rung
`Linux-pnpm@12.10.1-` prefix-matches `Linux-pnpm@12.10.1-beta.1-…`. Pass a
segment that can hold a `-` (a version, a branch) through
`CacheKey.encodeSegment`, which percent-encodes `%`, `-`, `,` and line
breaks one to one, or through `CacheKey.digest` when it need not stay
readable. The service ignores case, so a segment whose case matters (`Foo`
and `foo` as two tools) goes through `digest` too. `digest` also takes a
plain object and sorts its keys, so never hand-sort one into a string.

`CacheKey.of` throws on a bad segment or a key past `CacheKey.maxLength`
(512). Build a key from data (a tool name, `ImageOS`, an input) with
`CacheKey.fromSegments([...])`, which answers the same typed error as a
`Result`: log it as a warning and run uncached. `key.rung(depth)` is one
rung as text; never build a throwaway key to read one.

Two properties every hand-rolled restore-key ladder gets wrong:

- **Every rung ends in the separator.** GitHub matches a restore key as a
  bare prefix, so a rung like `Linux-pnpm` with no trailing separator
  would also match `Linux-pnpmx-…` from an unrelated cache.
- **A one-segment key produces no rung at all.** An empty prefix would
  match every cache in the repository.

`CacheKey.forBranch` orders segments `os → scope → branch → hash`
deliberately: reversed, a feature branch's first fallback would jump
straight to `main` before ever trying its own branch.

### `hashFiles`: byte-compatible with `@actions/glob`'s `hashFiles`

Every detail that makes this true is easy to get wrong: paths are sorted
and de-duplicated before hashing, each file is digested on its own, and
the per-file digest feeds the accumulator as **binary**, not hex:

```ts
accumulator.update(createHash("sha256").update(bytes).digest());
```

A hex-fed accumulator produces a perfectly plausible-looking digest that
simply never matches a cache entry written by any other action in the same
workflow — the failure is silent, not an error. `hashFiles` returns
`Option.none()` for an empty file set: "nothing matched" is not a digest,
it's the signal that a pattern is wrong, and folding it into a key would
cache silently against a constant.

### `matchingFiles`: discovery kept separate from matching

The walk is core `FileSystem.readDirectory(workspace, { recursive: true })`;
the matching is `@effected/glob`'s glob-set engine — the same minimatch
dialect `@actions/glob` uses, so a workflow author's exclusion pattern
behaves identically to every other cache step in the same workflow.
`node:fs.globSync` is rejected here on a correctness argument, not a
weight one: it welds discovery and matching into one non-stubbable call,
and Node's own glob dialect isn't minimatch — a dialect divergence would
be a silent cache-key difference from every sibling action, the worst
failure mode a cache key can have.

Candidates are matched by their path **relative to the workspace**, making
"never hash a file outside the workspace" structural. **A pattern without a
slash matches at the workspace root only**: `pnpm-lock.yaml` and `*.yaml`
never reach a nested file, so write `**/pnpm-lock.yaml` to match one at any
depth; directories are
excluded by an explicit file-type check, because a directory named
`notes.txt` matches a `**/*.txt` pattern and is not a file.
`CacheKey.hashMatching` is `matchingFiles` fed straight into `hashFiles` —
the pairing every consumer would otherwise write by hand, whose two halves
have to agree about ordering.

### Where `hashFiles` is homed, and why

`hashFiles` lives here honestly, not permanently. It cannot live in a
pure-tier glob package — pure tier, forbidden the filesystem dependency —
and it cannot live in a boundary-tier walker package today, because core's
cryptography contract at this Effect version is digest-and-RNG only, no
HMAC, and this package alone is licensed for a direct `node:crypto`
import. If a second, non-Actions consumer ever wants `hashFiles`, that's
the trigger to move it — into a small dedicated package, or back into a
boundary-tier package once core grows an HMAC contract — not a reason to
duplicate it in place.
