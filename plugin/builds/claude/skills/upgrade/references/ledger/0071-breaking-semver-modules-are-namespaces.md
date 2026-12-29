---
id: "0071"
title: "semver: one namespace per module, the version class is SemVer.SemVer and SemVer.of is SemVer.make"
kind: breaking
shows: typed
applies:
  "@effected/semver": ">=0.28.0"
detect: ["(import|export)[^;]*[{,][[:space:]]*(type[[:space:]]+)?(SemVerBump|InvalidVersionError|InvalidRangeError|UnsatisfiableConstraintError|InvalidComparatorError|InvalidVersionSpecifierError|EmptyCacheError|VersionNotFoundError|UnsatisfiedRangeError|VersionCacheShape|RangeOptions|ComparatorSet)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*[,}][^;]*from[[:space:]]+[\"']@effected/semver[\"']", "^[[:space:]]*(type[[:space:]]+)?(SemVerBump|InvalidVersionError|InvalidRangeError|UnsatisfiableConstraintError|InvalidComparatorError|InvalidVersionSpecifierError|EmptyCacheError|UnsatisfiedRangeError|VersionCacheShape)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?[[:space:]]*(,|\\}[[:space:]]*from[[:space:]]+[\"']@effected/semver[\"'].*)?$", "(^|[^A-Za-z0-9_.])SemVer[.]of([^A-Za-z0-9_]|$)", "SemVerBump(\\\\?[.]| invariant)"]
exclude: ["*.md"]
---

- `@effected/semver` now exports six namespaces in place of a flat list: `Comparator`, `Range`, `SemVer`, `VersionCache`, `VersionDiff` and `VersionSpecifier`. Each is also a subpath, such as `import * as SemVer from "@effected/semver/SemVer"`. The root exports the same six names. Check them against the installed `.d.ts`.
- A call of a class's own operation keeps its spelling: `SemVer.parse(input)`, `SemVer.FromString`, `SemVer.Order`, `Range.satisfies(version, range)`, `Range.intersect(a, b)`, `VersionDiff.between(a, b)`, `Effect.provide(VersionCache.layer)`. So do the instance methods, `v.gt(that)`, `v.bump.minor()` and `range.test(v)`.
- `SemVer`, `Range`, `Comparator`, `VersionDiff`, `VersionSpecifier` and `VersionCache` are namespaces now, each with a class of its own name. Write both parts wherever the class itself is meant: a type (`version: SemVer.SemVer`), an `instanceof`, a schema (`Schema.Struct({ version: SemVer.SemVer })`, `Schema.decodeUnknownEffect(Range.Range)`) and the service (`yield* VersionCache.VersionCache`). No pattern can find these uses, because the import keeps its spelling. The typecheck reports each one.
- The members every `Schema.Class` supplies stay on the class: `Range.Range.make({ sets })`, `SemVer.SemVer.pipe(...)`, `SemVer.SemVer.fields`.
- `SemVer.of(1, 2, 3)` is `SemVer.make(1, 2, 3)`. The old `SemVer.make({ major, minor, patch, prerelease, build })` is `SemVer.SemVer.make({ ... })`. Change the second before the first, or the two look alike.
- Each error's fields, message and `_tag` are unchanged, so `Effect.catchTag("InvalidVersionError", ...)` stays as it is.
- The compiler does not find this one: the errors a bump throws begin with `SemVer.bump` in place of `SemVerBump`, and the rest of the text is the same. `SemVerBump.prerelease: malformed prerelease identifier ...` is `SemVer.bump.prerelease: ...`, and `SemVerBump invariant violated: ...` is `SemVer.bump invariant violated: ...`. Change the prefix wherever a test, a log filter or a `catch` matches that text.
- No pattern finds `RangeOptions`, `ComparatorSet` or `VersionNotFoundError` alone on a line of an import of several lines, because other packages use those names too. Nor does one find a flat name read through a namespace import of the root or a dynamic `import("@effected/semver")`. After `import * as S from "@effected/semver"`, the old `S.InvalidVersionError` is `S.SemVer.InvalidVersionError`, and `S.SemVer.of(1, 2, 3)` is `S.SemVer.make(1, 2, 3)`. Nor does one find a line of an import of several lines that holds several names, such as `InvalidVersionError, InvalidRangeError,` or `Range, SemVerBump } from "@effected/semver";`. The typecheck reports them all.
- In a file that also uses the DOM's own `Range`, import the namespace under another name.
- Where another entry names one of the old types or errors, write the new name.
- Under esbuild, import the module subpath to drop the members you do not use.
- Rename:

| Was | Is |
| --- | --- |
| `SemVer` (the class) | `SemVer.SemVer` |
| `SemVer.of` | `SemVer.make` |
| `SemVerBump` | `SemVer.Bump` |
| `InvalidVersionError` | `SemVer.InvalidVersionError` |
| `Range` (the class) | `Range.Range` |
| `RangeOptions` | `Range.ParseOptions` |
| `ComparatorSet` | `Range.ComparatorSet` |
| `InvalidRangeError` | `Range.InvalidRangeError` |
| `UnsatisfiableConstraintError` | `Range.UnsatisfiableConstraintError` |
| `Comparator` (the class) | `Comparator.Comparator` |
| `InvalidComparatorError` | `Comparator.InvalidComparatorError` |
| `VersionDiff` (the class) | `VersionDiff.VersionDiff` |
| `VersionSpecifier` (the class) | `VersionSpecifier.VersionSpecifier` |
| `InvalidVersionSpecifierError` | `VersionSpecifier.InvalidVersionSpecifierError` |
| `VersionCache` (the service) | `VersionCache.VersionCache` |
| `VersionCacheShape` | `VersionCache.Shape` |
| `EmptyCacheError` | `VersionCache.EmptyCacheError` |
| `VersionNotFoundError` | `VersionCache.VersionNotFoundError` |
| `UnsatisfiedRangeError` | `VersionCache.UnsatisfiedRangeError` |
