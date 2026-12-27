# @effected/semver

Strict SemVer 2.0.0 versions, ranges and comparators as Effect schemas. First
migrated package and the repo's **DX north star** — when in doubt about API
shape elsewhere, copy what this package does.

**Pure tier:** peer-depends on `effect` only, one runtime dep (`@effected/telemetry`, which depends only on `effect`), no IO,
`"sideEffects": false`. Never add a filesystem, network or clock dependency
here; a boundary-tier consumer owns that.

**Design doc:** `@./okf/modules/semver.md` — load when
changing the public API, the error set, or the grammar pipeline.

## Public surface

`src/index.ts` is the only re-exporting module. Its full export list:

- `src/SemVer.ts` — `SemVer`, `SemVerBump`, `InvalidVersionError`
- `src/Comparator.ts` — `Comparator`, `InvalidComparatorError`
- `src/Range.ts` — `Range`, `ComparatorSet` (type), `InvalidRangeError`,
  `UnsatisfiableConstraintError`
- `src/VersionDiff.ts` — `VersionDiff`
- `src/VersionSpecifier.ts` — `VersionSpecifier`, `InvalidVersionSpecifierError`
- `src/VersionCache.ts` — `VersionCache`, `VersionCacheShape` (type),
  `EmptyCacheError`, `VersionNotFoundError`, `UnsatisfiedRangeError`

Layout is module-per-concept, not the kind-based `errors/` + `schemas/` folders
the v3 source repo used; each concept owns its tagged errors. `src/internal/`
holds `grammar.ts` (recursive-descent parser), `desugar.ts`
(caret/tilde/x-range/hyphen), `normalize.ts` and `order.ts` (compare
primitives). Outside `index.ts`, modules import explicitly — no barrels.

## Conventions

- **The class is the schema.** `SemVer`, `Comparator`, `Range` are
  `Schema.Class`; `VersionDiff` is a `Schema.TaggedClass`. Each string form is
  a `static readonly FromString` transformation.
- **No floating functions.** Instance methods are canonical; ops with no
  instance counterpart are `Fn.dual` statics on the owning class
  (`Range.satisfies`, `SemVer.truncate`, ...).
- **Never give a static the same name as an instance member.** API Extractor
  cannot resolve a `{@link}` to either declaration of such a pair: it reports
  the reference ambiguous and asks for a member reference selector, then
  rejects both `:static` and `:instance` as unsupported, so that advice is a
  dead end. The house answer is to avoid the collision (the comparison
  statics and `Range.filter` were dropped for exactly this reason; derive a
  data-last comparison from `SemVer.Order` with core
  `Order.isGreaterThan` and friends), and to write the name in backticks
  where a collision cannot be avoided.
- **Construct with `.make()`**, never `new` — `make` runs validation.
  `SemVer.of(1, 2, 3)` is the positional convenience form.
- **Errors** are `Schema.TaggedError` with a `message` getter derived from
  structured fields; never store a preformatted message.
- **`Effect.fn("effected.semver.Name.op")` spans on fallible public boundaries only** — `parse`
  statics, `Range.intersect`, every fallible `VersionCache` method.
- **String-level validity lives on the class too**: `SemVer.isValid` /
  `SemVer.isPinnable` (booleans) and `SemVer.ExactVersionString` /
  `SemVer.PinnableVersionString` (`Schema.String` checks — the type stays
  `string`). All four **reject surrounding whitespace**, deliberately diverging
  from `parseResult`, which trims (matching node-semver): padded input is the
  caller's bug to surface, not this package's to hide, and the padded-input
  tests are the recorded discriminating mutant for a bare-`parseResult`
  rewrite. "Pinnable" additionally excludes build metadata (the corepack pin
  notion). `PinnableVersionString` is consumed **by identity** in
  `@effected/package-json`'s `PackageManager` — do not re-derive it downstream.
- **The sync `Result` form is the primitive; the `Effect` form derives from it.**
  `SemVer.parseResult`, `Range.parseResult`, `Comparator.parseResult` and
  `Range.intersectResult` hold the engine; each `Effect` twin is
  `Effect.fromResult(...)` behind its existing span, so the two cannot drift.
  Never re-derive the grammar on the `Effect` side. Kit convention —
  `@./okf/conventions/sync-primitive-policy.md` and
  `@./okf/decisions/sync-form-named-result.md`. The
  matching statics (`Range.satisfies`, `Range.maxSatisfying`, ...) are out of
  scope: already plain, total and dual, so a `Result` twin would be dead
  surface.

## Gotchas

- `SemVer.diff` does **not** exist: `VersionDiff` fields reference `SemVer`, so
  a delegating static would cycle (`noImportCycles` is error-level). Use
  `VersionDiff.between(a, b)`.
- `SemVer` overrides **both** `[Equal.symbol]` and `[Hash.symbol]`. Equality
  ignores build metadata (§10), includes prerelease identifiers (§11), and
  `Equal.equals` fast-paths on hash mismatch — the two must agree.
  `VersionCache` dedupe inherits these semantics.
- `prereleaseIdentifier` in `src/SemVer.ts` is **lookahead-free** on purpose:
  the native `Arbitrary` regex compiler rejects lookahead, and
  `Arbitrary.schema(SemVer)` powers the `it.effect.prop` round-trip tests.
- `Range.test` implements node-semver's prerelease restriction — a prerelease
  version matches a set only when some comparator carries a prerelease on the
  same `major.minor.patch` tuple. `includePrerelease` lifts it and is a
  **parse** option (`Range.parse(input, { includePrerelease: true })`,
  `VersionCache.resolveString(input, options)`), recorded on the `Range` in
  its defaulted `includePrerelease` field: it also lowers wildcard floors to
  `-0` while desugaring, which a match-time flag cannot reconstruct from the
  stored comparators. `Range.FromString` cannot carry it; the struct form can.
- **Core `effect/SemVer` and `effect/SemVerRange` are an oracle, not a
  dependency.** `__test__/core-parity.test.ts` diffs every parse, ordering,
  range match (both prerelease rules) and prerelease bump against them; a
  new divergence is a bug unless it joins the named allowlist there and in
  `@./okf/decisions/semver-stays-independent-of-core-semver.md`. Never
  import a core SemVer module from `src/`.
- Range edges follow node-semver and core: any `\s` separates and may follow
  an operator, `>*`/`<*` desugar to the unsatisfiable `<0.0.0-0` (the
  algebra treats such a set as empty), a concrete component may not follow a
  wildcard, build metadata is dropped in ranges and comparators, and an
  empty part beside `||` (`||*`, `^1.0.0 ||`) matches every release as
  node-semver reads it, where core rejects it (EMPTY-OR-PART in the parity
  allowlist).
- A `Range`'s `sets` are normalized (sorted, the `>=0.0.0` floor kept) and
  are **not** node-semver's view. `Range.writtenSetsResult` / `writtenSets`
  give node-semver's `Range#set` (written order, the any-version floor
  dropped, an any-version set empty), and `range.isAny()` is its
  `range === ""`. **node-semver is a devDependency and their oracle**:
  `__test__/Range.written.test.ts` computes every expected value from it
  at test time. It must never reach `dependencies` or `peerDependencies`.
  One divergence is allowlisted there by name, HYPHEN-UPPER: under
  `includePrerelease` a full hyphen upper bound is `<=2.3.4` (core's
  expansion) where node-semver writes `<2.3.5-0`; both match the same
  versions.
- `Range.isSubset` (and thus `equivalent`, `simplify`) is a conservative
  approximation; false negatives are expected and safe. Read the in-source
  remark before "fixing" it.
- The bundler's default config carries a **narrow** api-extractor suppression,
  `{ messageId: "ae-forgotten-export", pattern: "_base" }`, for the heritage
  symbols inline class factories synthesize. Never widen it — four sibling
  packages depend on this precedent staying narrow.

## Test and build

Tests live in `__test__/` (10 files), use `@effect/vitest`, and
assert with `assert.*` — never `expect`. Default to `it.effect`; `VersionCache`
suites use one top-level `layer(VersionCache.layer)(...)` group. Shared cases
live in `__test__/fixtures/`.

```bash
pnpm vitest run packages/semver          # this package's tests
pnpm build --filter @effected/semver   # from the repo root
```
