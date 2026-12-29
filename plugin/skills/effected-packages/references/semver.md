# @effected/semver

Strict SemVer 2.0.0 versions, ranges and comparators as Effect Schema classes — parse, compare, range matching, range algebra, and a version cache service. Peers only on `effect`, one runtime dependency (`@effected/telemetry`, which itself depends only on `effect`), no IO. Six namespaces of plain functions over schema classes: a value carries its methods (`v.gt(that)`, `range.test(v)`), and everything else is a function of the module.

## Import

```ts
import { Comparator, Range, SemVer, VersionCache, VersionDiff, VersionSpecifier } from "@effected/semver";
```

One namespace per module, with the main class under the module's own name. A bare `SemVer` is the namespace, so a type annotation, an `instanceof` or a schema field names both parts: `version: SemVer.SemVer`, `Schema.Struct({ range: Range.Range })`. `Schema.Class` supplies the class's own `make`, `fields` and the rest, so those are `Range.Range.make({ sets })` and `SemVer.SemVer.fields`.

Rolldown drops the members you do not use from a root import. Under esbuild, import the module subpath (`import * as SemVer from "@effected/semver/SemVer"`) to get the same.

## Feature surface

| Reach for | When |
| --- | --- |
| `SemVer.parse` / `.FromString` | turn a version string into a validated `SemVer.SemVer` (or embed one in another schema) |
| `SemVer.parseResult` / `Range.parseResult` / `Comparator.parseResult` | the SAME parse from a synchronous call site — never wrap `parse` in `Effect.runSync` |
| `v.compare(that)` / `.gt` / `.gte` / `.lt` / `.lte` / `.equal` / `.neq` | precedence comparisons (instance methods; the module has no functions of those names) |
| `v.bump.major()` / `.minor()` / `.patch()` / `.prerelease(id?)` / `.release()` | immutable version bumping |
| `SemVer.sort` / `.rsort` / `.max` / `.min` | array-level precedence operations |
| `SemVer.groupBy` / `.latestByMajor` / `.latestByMinor` | bucket a version list by major/minor/patch key |
| `SemVer.Order` / `.OrderWithBuild` | plug into core `Array.sort`/`Order` combinators instead of hand-rolling a comparator |
| `Comparator.parse` / `.test(version)` | one operator + version constraint |
| `Range.parse` / `range.test(version)` / `range.filter(versions)` / `Range.satisfies` | range matching |
| `Range.union` / `.intersect` / `.isSubset` / `.equivalent` / `.simplify` | range algebra |
| `VersionDiff.between(a, b)` | classify the change between two versions with signed deltas |
| `VersionCache.VersionCache` | stateful load/query/resolve/navigate over a version set |

## Core API

- **`SemVer`** — `SemVer.SemVer` is a `Schema.Class` (`major`/`minor`/`patch`/`prerelease`/`build`), validated in-schema so no constructor can produce an invalid version. `SemVer.make(1, 2, 3, prerelease?, build?)` takes components by position; the class's own `SemVer.SemVer.make({ major, minor, patch, prerelease, build })` takes the fields. `SemVer.parse(str)` → `Effect<SemVer.SemVer, SemVer.InvalidVersionError>` (no `v`-prefix coercion, no loose parsing — stricter than node-semver on purpose); **`SemVer.parseResult(str)` → `Result<SemVer.SemVer, SemVer.InvalidVersionError>` is the same parse for synchronous callers** — see the sync-primitive note below; `SemVer.FromString` is the codec for embedding in other schemas. Instance comparisons: `compare`, `gt`, `gte`, `lt`, `lte`, `equal`, `neq` (equality ignores build metadata per spec §10) — the module has no functions of those names; for a data-last comparison use `Order.isGreaterThan(SemVer.Order)(that)` and friends. Dual function `truncate(self, level)` (`"prerelease"` keeps `major.minor.patch`; `"build"` keeps prerelease, drops build). Array helpers `sort`/`rsort`/`max`/`min` (the last two return `Option<SemVer.SemVer>`, `None` on empty input); grouping `groupBy(versions, "major" | "minor" | "patch")` → `Record<string, ReadonlyArray<SemVer.SemVer>>`, plus `latestByMajor`/`latestByMinor`. `SemVer.Order` is a core `Order<SemVer.SemVer>` following spec precedence (build metadata ignored) — hand it to `Array.sort`/`Array.sortBy` instead of wrapping `compare` yourself; `SemVer.OrderWithBuild` adds a lexical build-metadata tiebreak for a total order over distinct version strings (not spec precedence). Instances carry a fluent `bump` namespace (a `SemVer.Bump`): `v.bump.major()`, `.minor()`, `.patch()` each reset the components below them and drop prerelease/build; `.prerelease(id?)` is node-semver compatible (a stable version starts a prerelease of the next patch, switching identifiers resets the counter, and otherwise the right-most numeric identifier increments wherever it sits — `1.0.0-alpha.1` → `1.0.0-alpha.2`, `1.0.0-1.beta` → `1.0.0-2.beta` — with `0` appended only when there is none, matching core `SemVer.bumpPrerelease`); an all-digit `id` is numeric (`1.2.3-1.0` bumped with `"1"` is `1.2.3-1.1`), and a malformed `id` (`""`, `"a.b"`, `"01"`) throws an `Error` naming it; `.release()` strips prerelease and build. Also: `.isPrerelease`/`.isStable` getters, and `Equal`/`Hash` implementations. String checks: `SemVer.isValid`/`isPinnable` and the schemas `SemVer.ExactVersionString`/`PinnableVersionString`, all of which reject surrounding whitespace.
- **`VersionSpecifier`** — exactly one operator (`"" ^ ~ >= > <= < =`, kept as written) + one complete version; refuses compound ranges (`>=1 <2`, `||`, ` - `), partials, wildcards, `v` prefixes, protocols and any padding, so a rewrite can never drop a range's upper limit. `VersionSpecifier.parseResult(input)` → `Result<VersionSpecifier.VersionSpecifier, VersionSpecifier.InvalidVersionSpecifierError>`, `.parse`, `.FromString`, instance `withVersion(next)`. For `workspace:`/`npm:`/`catalog:` protocols use `DependencySpecifier` in `@effected/npm`.
- **`Comparator`** — one operator (`= > >= < <=`, missing prefix means `=`, whitespace may follow it) + version; no wildcards or range sugar; build metadata is dropped on parse and never printed. `Comparator.parse(input)` → `Effect<Comparator.Comparator, Comparator.InvalidComparatorError>`, `.FromString` codec, instance `test(version)`.
- **`Range`** — a union (OR) of comparator sets (AND within a set); parses node-semver syntax (hyphen ranges, X-ranges, `~`, `^`, `||`) and normalizes on parse. `Range.parse(input, options?)` → `Effect<Range.Range, Range.InvalidRangeError>`, where `Range.ParseOptions` is `{ includePrerelease?: boolean }` (default `false`); `.FromString` codec (its string form cannot carry `includePrerelease`, so a decoded range always has the default rule — embed `Range.Range` itself, whose struct form keeps the flag, where that matters). The parsed range records the choice in its `includePrerelease` field, so every matcher honours it; two ranges with the same sets but different `includePrerelease` are not `Equal`, and the one parsed with it is never a subset of the one parsed without (the other direction compares sets as usual). `union`/`intersect`/`simplify` carry `self`'s flag. Matching functions (all dual API): `satisfies`, `maxSatisfying`/`minSatisfying` (→ `Option<SemVer.SemVer>`). Algebra: `union` (comparator-set union), `intersect` (cross-product of sets, keeping satisfiable ones — fails `Range.UnsatisfiableConstraintError` when none remain; `intersectResult` is the synchronous twin), `isSubset`/`equivalent` (conservative — false negatives are a known, safe limitation, not a bug), `simplify` (drops comparator sets that are subsets of another set in the same range, keeping the first of any duplicates, so `^1 || ^1 || ^2` keeps `^1`). Instance `test(version)` and `filter(versions)` (preserves order; enforces node-semver's prerelease restriction — a prerelease only matches when some comparator carries a prerelease on the same `major.minor.patch` — unless the range was parsed with `includePrerelease`, which drops that rule and matches a prerelease wherever the bounds contain one).
- **`VersionDiff`** — `VersionDiff.between(a, b)` is the sole diff entry point (there is no `SemVer.diff`); it returns a `VersionDiff.VersionDiff`, a `Schema.TaggedClass` carrying `type` (`"major" | "minor" | "patch" | "prerelease" | "build" | "none"` — the highest-precedence field that differs), `from`, `to`, and signed numeric deltas `major`/`minor`/`patch` (`to.X - from.X`).
- **`VersionCache`** — `yield* VersionCache.VersionCache` is the `Context.Service`, `VersionCache.Shape` its interface and `VersionCache.layer` its `Ref`-backed live implementation, requiring nothing. Its errors are `VersionCache.EmptyCacheError`, `.UnsatisfiedRangeError` and `.VersionNotFoundError`. Operations: `load(versions)`/`add(version)`/`remove(version)` (never fail); `versions()` (ascending, `[]` if empty) and `filter(range)` (never fail, `[]` when nothing matches); `latest()`/`oldest()` fail `EmptyCacheError` on an empty cache; `resolve(range)` fails `UnsatisfiedRangeError` when nothing satisfies; `resolveString(input, options?)` forwards `Range.ParseOptions` to the parse and additionally fails `InvalidRangeError` when the string itself doesn't parse; `resolve`/`filter` match prereleases the way the range was parsed to; `diff(a, b)`/`next(v)`/`prev(v)` fail `VersionNotFoundError` when a referenced version isn't cached — `next`/`prev` further distinguish "not cached" (typed failure) from "cached but at the boundary" (`Option.none()`).

## Kit or core `SemVer`

Core ships `effect/SemVer` and `effect/SemVerRange` (both `@stability unstable`). Reach for core only for a throwaway compare or bump in code with no kit edge. Reach for this package when the value crosses a kit API (`package-json`, `npm`, `workspaces`, `runtimes`, `lockfiles`, `schemastore`), or you need a `FromString` codec, range algebra, a version cache, or an error carrying `input` and `position`. Never put kit and core values in one `HashSet` or `HashMap`: kit `Equal` ignores build metadata (precedence), while core `Equivalence` includes it.

The two agree on every version parse, ordering, range match (under both prerelease rules) and prerelease bump except four named divergences, pinned by a differential test: the kit trims padded version input, the kit accepts and drops build metadata in a range or comparator (core rejects it), the equality difference above, and release bumps of a prerelease — kit `bump.major()`/`.minor()`/`.patch()` always increment the named component (`2.0.0-beta.1` → `3.0.0`), while core and node-semver read a prerelease as an in-progress release of the version it names and finish it (`2.0.0`). `bump.prerelease()` agrees with core on every input.

## Parsing from a synchronous call site

**Every parse here ships a `Result`-returning twin, and it is the primitive — the `Effect` form is derived from it and adds only a tracing span.** Reach for `SemVer.parseResult`, `Range.parseResult` or `Comparator.parseResult` whenever there is no Effect runtime at the call site: a CLI whose house idiom is synchronous `node:fs`, a config file evaluated before any runtime exists, a lint-staged handler.

```ts
import { SemVer } from "@effected/semver";
import { Result } from "effect";

const parsed = SemVer.parseResult(raw);
if (Result.isFailure(parsed)) return null; // parsed.failure is the typed InvalidVersionError
const version = parsed.success;
```

**Never wrap `SemVer.parse` in `Effect.runSync` inside a `try`/`catch`.** It spins up a runtime for a pure string parse and flattens the typed `InvalidVersionError` into a thrown fiber failure that you then re-catch untyped — losing exactly the type information the schema exists to give you.

The same policy holds across the kit's parsing packages (`jsonc`, `yaml`, `toml`, `glob`, `markdown`, `spdx`, `templates`): grep for `parseResult` before concluding a boundary is Effect-only.

## Usage

```ts
import { Range, SemVer } from "@effected/semver";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const version = yield* SemVer.parse("1.2.3");
  const next = version.bump.minor();
  const range = yield* Range.parse("^1.0.0");
  return [next.toString(), range.test(version)] as const;
});
// ["1.3.0", true]
```

Range algebra — narrowing two independently-sourced constraints to their overlap:

```ts
import { Range } from "@effected/semver";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const engines = yield* Range.parse(">=18.0.0");
  const peer = yield* Range.parse("^18.2.0 || ^20.0.0");
  // Fails typed UnsatisfiableConstraintError if the two ranges share no version.
  const combined = yield* Range.intersect(engines, peer);
  return combined.toString();
});
```

Sorting with `SemVer.Order` instead of a hand-rolled comparator, and classifying the jump between two releases:

```ts
import { SemVer, VersionDiff } from "@effected/semver";
import { Array as Arr, Effect } from "effect";

const program = Effect.gen(function* () {
  const versions = yield* Effect.forEach(["2.0.0", "1.5.0", "1.9.0"], SemVer.parse);
  const sorted = Arr.sort(versions, SemVer.Order);
  const diff = VersionDiff.between(sorted[0] as SemVer.SemVer, sorted[sorted.length - 1] as SemVer.SemVer);
  return diff.type; // "major"
});
```

`VersionCache` — resolving a range against a live set and handling the typed misses:

```ts
import { SemVer, VersionCache } from "@effected/semver";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const cache = yield* VersionCache.VersionCache;
  yield* cache.load(yield* Effect.forEach(["1.0.0", "1.2.0", "2.0.0"], SemVer.parse));
  return yield* cache.resolveString("^1.0.0").pipe(
    Effect.catchTag("UnsatisfiedRangeError", (e) => Effect.succeed(`none of ${e.available.length} versions match`)),
  );
}).pipe(Effect.provide(VersionCache.layer));
```

## Testing machinery

No dedicated test fixtures exported. `VersionCache.layer` is a real, dependency-free layer — provide it directly in tests that exercise cache-driven code.

## Gotchas

- Equality ignores build metadata (spec §10) but includes prerelease identifiers (spec §11); `SemVer.SemVer` implements both `Equal` and `Hash`, and the cache's dedupe inherits this.
- `Range.isSubset` (and `equivalent`/`simplify`) is a conservative approximation — false negatives are expected, not bugs.
- Wildcard edges follow node-semver and core: `^*`, `~*` and `^x` match every release; `>*` and `<*` match **nothing** (they desugar to `<0.0.0-0`, which `intersect` reports unsatisfiable and `simplify` drops when another set remains); `* - 2.0.0` is just `<=2.0.0`; and `1.*.3` or `x.1.2` fail to parse with a position.
- Any whitespace separates comparators and may follow an operator, so `>= 18` and a tab-separated `>=1.0.0\t<2.0.0` parse like their compact spellings. Build metadata in a range is dropped: `1.2.3+build` prints as `1.2.3`.
- `includePrerelease` is a **parse** option, not a match option: `Range.parse(input, { includePrerelease: true })` (also `Range.parseResult` and the cache's `resolveString`) lifts the tuple rule and lowers wildcard floors to their first prerelease (`^1.2` → `>=1.2.0-0 <2.0.0-0`, `*` → `>=0.0.0-0`; a literal full floor like `>=1.2.0` is not lowered). The parsed range records it in `includePrerelease`, so every matcher honours it without being told again; `Range.FromString` cannot carry it.
- `Range.Range.test` enforces node-semver's prerelease restriction unless the range was parsed with `includePrerelease`: a prerelease only matches when some comparator carries a prerelease on the same `major.minor.patch` tuple.
- `SemVer.Order` ignores build metadata, same as `equal`/`compare` — reach for `SemVer.OrderWithBuild` if two versions differing only in build metadata must sort deterministically rather than tie.
- `Package.setVersion` (in `@effected/package-json`) takes a version **string**, not a `SemVer.SemVer` — `pkg.version.bump.patch().toString()`, not the bare instance.
