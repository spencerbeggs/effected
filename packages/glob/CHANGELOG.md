# @effected/glob

## 0.28.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.28.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.28.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.27.2

### Bug Fixes

- Matching now follows minimatch 11.0.21.

- A path portion that is exactly `?()` or `*()` is literal text, like `+()` and `@()`. `*()` no longer matches `abc()`, and `hasMagic` is `false` for it

- `GlobPattern.unescape` removes every bracket escape in a run: `[*][?]` gives `*?`, not `*[?]`. It also unescapes a bracket after an escaped backslash or a line break, and one that holds an emoji or another astral character

- With `optimizationLevel: 2` and `dot`, `{.,*}/a` matches `./a` and `{..,*}/a` matches `../a`

- With `optimizationLevel: 2`, a `..` in the path removes a directory that is named `**`, so `a` matches `a/**/..`

- With `optimizationLevel: 2` on `win32`, a `//./` device path is no longer read as a UNC path, so `//share/*` does not match `//./share/x` [#1787][#1787]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1787]: https://github.com/spencerbeggs/effected/pull/1787

## 0.27.1

### Bug Fixes

- Brace expansion follows brace-expansion 5.1.6, the release minimatch now resolves, so patterns answer as the oracle does again:

- A sequence nested in a group that is neither a comma set nor a sequence now expands, and the group keeps its braces: `{a{1..2}}` expands to `{a1}` and `{a2}`, and `x{a{1..2}b}y` to `x{a1b}y` and `x{a2b}y`. Before, such a pattern stayed literal and matched only its own text. A group whose body has a top-level `..` stays literal, as `{{1..2}..3}` does, and so does a nested sequence after a `$`

- A sequence endpoint or increment may carry a `+`: `{+1..3}` expands to `1`, `2` and `3` instead of staying literal

- The 4,000,000-character expansion bound counts a result's length once unescaped, so a pattern full of escaped braces, commas or periods (each a single output character) no longer fails `ExpansionBudgetExceeded` far below the bound

- A nested sequence more than 256 levels deep fails typed with `NestingDepthExceeded`, as other nesting past that depth already does [#1759][#1759]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.27.0

### Features

- A compiled `GlobPattern` exposes the `options` it was compiled with, as passed to `compile` or `compileResult`; a pattern built with `make`, decoded, or compiled with none answers an empty `GlobPatternOptions`
- `GlobPattern.key` is a stable string naming the pattern's source and its effective options, for a `Map` or a cache of compiled patterns. Two patterns with the same source and effective options share a key whatever order the options were written in and whether a default was spelled out, so `{ dot: false }` keys as no options at all. Treat the format as opaque and compare it whole [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.26.1

### Bug Fixes

#### Brace expansion's sentinels hold no control character

- Brace expansion marks an escaped `\{`, `\}`, `\,`, `\.` or `\\` with a sentinel while it scans, and each sentinel used to open and close with NUL. rolldown 1.5.0, minifying, writes a template's `\0` escape as a raw NUL byte, so an action that bundled `@effected/glob` carried NUL bytes in its committed `dist`. Git then treats the bundle as binary and hides its diff from review, and a text lint refuses the file. The sentinels now open and close with U+E000, a private-use code point that is text whether a bundler writes it raw or escaped. Each still carries its random part, so no input can forge one, and every expansion answers as before. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.26.0

### Bug Fixes

#### Brace expansion follows brace-expansion 5.1.4

- The brace-expansion engine now follows brace-expansion 5.1.4. A group that cannot expand no longer makes the rest of the pattern literal: it is carried as literal text onto the next group, as in Bash. Patterns that matched only their own text before now match what Bash expands them to:

- `src/{a}{1..3}.ts` matches `src/{a}1.ts`, `src/{a}2.ts` and `src/{a}3.ts`. It matched only its own text before.

- `{a}..{1..2}}{x,y}` expands to 2 alternatives, not 4.

- Matching on such patterns changes, and so do the answers built on expansion: `GlobPattern` matching, `hasMagic`, `enumerationRoots`, `alternativeCount` and `GlobSet`'s `literals` and `wildcards` classification. A pattern without a group that cannot expand is unaffected. [#1650][#1650]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.25.0

### Breaking Changes

#### Span names carry the `effected.glob` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.glob.Module.operation`: `GlobPattern.compile` is now `effected.glob.GlobPattern.compile`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.glob.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.24.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.23.2

### Bug Fixes

- Brace expansion follows brace-expansion 5.1.2: a numeric sequence's zero-padding comes from its endpoints alone, as in Bash, so `{1..10..02}` expands to `1 3 5 7 9` where it used to pad every value to two digits

## 0.23.1

### Bug Fixes

- A numeric range of 100 or more values inside a `!(...)`, `*(...)` or `+(...)` extglob is now expanded, as minimatch 11.0.9 expands it, instead of being matched as one portion. Those extglobs repeat or negate each value, so `*({1..100})` no longer matches `510` (read as `5` then `10`), and `x!({1..100})` now matches `x5`. A range inside `@(...)` or `?(...)`, or outside any extglob, is unchanged.
- Because such a range is now expanded, the brace-expansion budget applies to it: `*({0..200000})`, which compiled before, now fails at compile with `ExpansionBudgetExceeded`, where minimatch truncates it at 100,000 values. A range of up to 100,000 values (`+({0..99999})`) still compiles.

## 0.23.0

### Breaking Changes

- `GlobPattern.escape` escapes a leading `!` or `#`, so an escaped literal is never read as a negation or a comment. `escape("!x")` returns `\!x` and `escape("#x")` returns `\#x`; under `windowsPathsNoEscape` they return `@(!)x` and `[#]x`. `GlobPattern.unescape` reverses both. In a `GlobSet`, an escaped `!name` is now an include of that literal name, not an exclusion.

### Bug Fixes

- An escaped backslash before a brace group now stays a literal backslash through brace expansion, as in minimatch 11.0.8. `{a\\,b}{0..199}` matches `a\5`, not `a5`, and `a\\{b,c}` matches `a\b`, not `ab`. In a `GlobSet`, such an include stays one wildcard instead of splitting into alternatives.
- Under `windowsPathsNoEscape`, a `[{]` or `[}]` class stays a literal brace through expansion.

## 0.22.0

### Bug Fixes

- Brace expansion now carries the work budget from brace-expansion 5.0.13, so hostile brace patterns finish quickly and answer as minimatch does.

- A pattern whose expansion would take more than 20,000,000 steps of work keeps the brace set where the budget runs out, and the rest of the pattern, literal, as brace-expansion 5.0.13 does. Such a set then matches only its own text. A pattern can reach this with few results, for example deep nesting padded with long literal text, or a long chain of `{a},b}` rewrites. Running past the work budget is not an error; going over `braceExpandMax` results or 4,000,000 characters still fails typed with `ExpansionBudgetExceeded`, as before.

- Three scans that took quadratic time on hostile input are now linear: an unmatched `{` at the head of every group, a long run of commas before a line break when deciding whether `{a},b}` expands, and a brace set of many empty values following one that is mostly empty.

## 0.21.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.20.0

### Breaking Changes

- `GlobPatternError.reason` gains `CompileBudgetExceeded`. An exhaustive switch on `reason` needs the new case. [#1295][#1295]

#### `maxGlobstarRecursion` is capped at 1000

- `GlobPatternOptions.maxGlobstarRecursion` now accepts an integer from 1 to 1000, and the default stays 200. A higher value throws at `GlobPatternOptions.make`. The option is a plain number at compile time, so only a run finds this.

- To migrate:

- Lower a literal or configured value to 1000 at most. Past the cap a walk is a documented false negative rather than an error, so test the patterns the raised value was for

- Bound a value that comes from user input or a config file before calling `make`, or handle the throw at that boundary

#### Matching follows minimatch 11.0.5

- The engine now answers as minimatch 11.0.5 does, so some patterns match differently:

- An empty path portion matches only an empty pattern portion: `a/b/` no longer matches `a/b/?(x)`, `a/b/*(x)` or `a/b/!(x)`, the same as `a/b/*`

- A `.` or `..` path portion matches only literal dots, with or without `dot`: with `dot: true`, `a/!(x)` and `a/*.` no longer match `a/.` or `a/..`, while `a/!(x).` now matches `a/.`

- Without `dot`, no wildcard takes the leading dot of a dotfile: `[.]*`, `[.]@(a|b)` and `*(a|b)*` no longer match `.a`

- A `!(...)` negates exactly its own sub-pattern: a `!(*)` sub-pattern matches nothing, so `a/!(*)b` no longer matches `a/b`, and `x/a!(b)*` now matches `x/ab`

- An extglob opener that is never closed is literal text: `a*(` no longer matches `ax(`. A portion that is exactly `?()` or `*()` is a `?` or `*` followed by `()`, so `*()` matches `x()` and `hasMagic` is `true` for both; `+(|)` no longer matches the text `+(|)`

- A one-character range such as `[a-a]` is magic, so `hasMagic` is `true` for it

- An escaped `\|` matches a literal `|`: `\|*` no longer matches `b`

- A `[` that never closes is a literal, and extglobs after it still parse: `[+(a)` now matches `[a`, and `hasMagic` is `true` for it

- `[[:punct:]]` matches symbols too (`$`, `^`, `|`), and `[[:print:]]` matches every character but controls

- `maxExtglobRecursion` is still accepted but no longer limits anything: every extglob is matched by minimatch 11's own matcher, and extglob nesting deeper than about 256 levels fails at compile with `NestingDepthExceeded`

- On `win32` with `windowsNoMagicRoot` (on by default with `nocase`), a UNC root with a host and no share, such as `//b`, stays literal, so `hasMagic` is `false` for it

- On `win32`, a `..` cannot remove a drive letter or a UNC host and share, so `C:/a/../../x` no longer matches `x`, and `//host/share/../x` no longer matches `//host/x`. A UNC host and share compare case-insensitively, and `//?/UNC/host/share/...` matches `//host/share/...` and back

- Test the patterns that relied on the old answers, especially extglobs matched against paths with a trailing `/`, and win32 patterns that climb with `..`

- Two differences in match answers remain. minimatch 11 matches a numeric range of 100 or more values, such as `{0..999}`, as a single portion; this package still expands it, so `hasMagic` stays `false`, and a range past `braceExpandMax` fails at compile with `ExpansionBudgetExceeded`. And minimatch 11 joins a pattern's brace alternatives with `|` into one matcher, so a `[` in one alternative and a `]` in another become a class, and `b**{Z..a}` does not match its own text there; this package matches the union of the alternatives. Beside those, some patterns minimatch 11 accepts fail at compile here, always with a typed `GlobPatternError`: an over-budget expansion, nesting past 256 levels, and `InvalidRegExp` (see Bug Fixes).

#### `GlobPatternError.reason` gains `InvalidRegExp`

- Code that switches exhaustively on `GlobPatternError.reason` needs a case for `InvalidRegExp` (see Bug Fixes).

### Features

#### Pattern introspection

- `GlobPattern.matchesByBasename` reports whether `matchBase` makes a pattern match by basename, and the enumeration getters and `literalPrefix` now account for `matchBase`
- `GlobPattern.alternativeCount` counts the brace alternatives a pattern expands to without compiling it, exactly below `braceExpandMax`, and fails typed on hostile input
- `crossesSegments` measures from the shared prefix of the brace alternatives, so `a/{b,c/d}` is judged by what differs

#### Compile budget

- A pattern whose compile would exceed the regexp and matcher-graph work budget fails typed with the new `CompileBudgetExceeded` reason on `GlobPatternError`. A `GlobSet` shares one budget across its members, so a set whose members each compile can still fail as a whole. The budget fits about 2,550 distinct POSIX-class members; options that change a regexp fit about half as many. A portion with more than 256 Unicode properties also fails typed.

#### `Wildcard`

- `Wildcard` is a separate matcher for patterns such as `agent:*` in an allow-list. It is not a glob dialect: `*` matches any run of non-whitespace, `?` matches one non-whitespace character, and every other character is literal, including `/`, `[`, `{` and a leading dot. Matching never backtracks, so a pattern with many stars stays cheap on untrusted input.

```ts
import { Wildcard, WildcardOptions } from "@effected/glob";

const isAgent = Wildcard.compile("agent:*");
console.log(isAgent("agent:okfit/claude-code"), isAgent("agent: x"));
// true false

console.log(Wildcard.matches("HUMAN:*", "human:spencer", WildcardOptions.make({ nocase: true })));
// true
```

### Bug Fixes

- A POSIX class beside `,`, `#`, a space or `-` compiles and matches as minimatch 11 does
- A numeric range of 100 or more values, such as `{0..999}`, is one magic portion: `hasMagic` is `true`, `GlobSet` buckets it as a wildcard, and enumeration roots stop at it
- `GlobSet` classifies its members at compile time and `matches` never throws
- An escaped brace is no longer expanded twice
- `optimizationLevel: 2` no longer lets a short pattern take minutes to compile (GHSA-g3hv-75wg-m249). Each `**/../<a>/<b>` doubled the patterns, then every pair was compared, so 16 of them (161 bytes) took about a minute. The split now stops at `braceExpandMax` patterns or 1,000,000 added path portions and fails with `ExpansionBudgetExceeded`; deduplication is linear. `{**/x,x/y}` at this level matches `x/y` again
- A brace pattern whose expansion passes 4,000,000 characters now fails with `ExpansionBudgetExceeded` (CVE-2026-14257). The count budget alone let a 2 KB pattern such as `x…x{a,b}{a,b}…` build hundreds of megabytes and take seconds to compile
- A long `{a},b}` rewrite chain no longer takes quadratic time. After 1,000 rewrites the rest of the pattern stays literal, as in brace-expansion 5.0.12, which counts the rewrites of a whole chain of groups together; a 64 KB pattern of that shape took 8 seconds
- A POSIX class beside a `,`, `#`, space or `-` in one path portion, such as `[[:alpha:]]-*` or `[[:alpha:]]\{a,b}`, no longer throws a raw `SyntaxError` from `GlobPattern.compile`, `GlobPattern.compileResult`, `GlobSet` or schema decoding. It fails typed with the new `GlobPatternError` reason `InvalidRegExp`, whose `limit` and `actual` are 0. In a portion with an extglob, a loose `,`, `#`, space or `-` beside the class now compiles and matches as minimatch 11 does; a one-character class such as `[,]` beside a POSIX class still fails with `InvalidRegExp`
- Matching a pattern with nested repeated extglobs, such as `*(*(a|b)*)`, no longer takes exponential time: a 40-byte pattern matched against its own text took over 40 seconds, and now takes about a millisecond
- A pattern with many `!(...)` in one portion no longer runs the process out of memory at compile: `x` followed by 25 copies of `!(a)` (101 bytes) did. Such a portion is now matched directly, as minimatch 11 matches it, and compiles in linear time
- A pattern too large for the runtime's regular-expression engine (about 32,000 literal characters and a wildcard in one path portion, or about 33,000 non-Latin-1 ones) now fails at compile with `InvalidRegExp`. Compiling runs each regular expression once on a one-byte and once on a two-byte subject, so no pattern that compiles can make `matches` throw
- A pattern of stars separated by literals no longer takes exponential time: `*a` fourteen times then `b`, against 40 characters, took 25 seconds and now takes well under a millisecond. Every pattern portion with magic in it is matched by minimatch 11's own matcher, so `?` also takes one character of an astral file name (`?.txt` matches `😀.txt`), and `*(a)` sixteen thousand times against a 1,000-character path takes about 30 ms to compile and a few ms to match
- A pattern with a long run of `[` that never closes no longer takes seconds to compile: 2,000 `[` in a row took about 5 seconds, and a 64 KB pattern of them would have taken minutes. Such a run now compiles in linear time
- `*\.` and `?\.` now match `a.`. The `*.ext` shortcut compared an escaped extension with its backslash, so they matched only a name ending in `\.`
- `GlobPattern.matches` and `GlobSet.matches` no longer throw when a match overflows the stack. The whole pattern answers as though no alternative matched: `false`, or `true` for a negated pattern. A `try`/`catch` for `RangeError` around a match can go

### Documentation

- The README and `GlobPattern.matches` now cover hostile input. Matching is polynomial and bounded by the input, not linear everywhere: a chain of negations separated by literals, `x!(a)` repeated against `xb` repeated, takes about 22 ms at 400 characters and 1.6 s at 2,000, as in minimatch 11. Matching is synchronous, so an in-process timeout such as `Effect.timeout` cannot stop it: bound the pattern and candidate first, lower `braceExpandMax`, and enforce any deadline off-thread [#1250][#1250]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.19.0

### Features

- Opt-in `extglobBang` (#1172) reads a leading `!(` as the `!(…)` extglob, as picomatch does, instead of whole-pattern negation. A plain `!a` still negates. Off by default.
- New `literalPrefix` (#1200) on `GlobPattern` returns the literal leading directory segments before the first magic one. Under `nocase` it is spelling-only: it never folds case, so it is not a safe walk root on a case-sensitive filesystem.

### Bug Fixes

- Patterns with more than one `**` no longer give false negatives, and `partial` no longer gives wrong answers for them (#1238).

### Performance

- Matching no longer goes exponential on patterns with many `**`, which also affected default options (#1238). Matching is now polynomial, bounded by the recursion cap; a pathological pattern against a long candidate can still be slow. [#1239][#1239]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.18.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.17.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.16.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.15.0

### Features

- `GlobPattern.enumerationRoots` gives one `EnumerationRoot` (`prefix`, `deep`, `spellings`) per brace alternative so a walker reads only the directories a pattern can match.

### Documentation

- `GlobPattern` notes that `dot` defaults to `false`, while Vitest matches dotfiles. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.14.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.13.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.12.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.11.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.10.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.10.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.9.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.8.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.7.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.6.1

### Bug Fixes

- Fixes closure issues in all packages.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.6.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.5.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.4.0

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.2.2

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.1

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.99 | 4.0.0-beta.101 | [#162][#162] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#162]: https://github.com/spencerbeggs/effected/pull/162

## 0.2.0

### Features

- ### Synchronous compilation: `GlobPattern.compileResult` and `GlobSet.compileResult`
  ```ts
  import { Result } from "effect";
  import { GlobPattern } from "@effected/glob";

  const compiled = GlobPattern.compileResult("packages/*");
  if (Result.isSuccess(compiled)) compiled.success.matches("packages/a");
  ```
  Both new statics return `Result<_, GlobPatternError>` instead of an `Effect`. Compiling a pattern or a pattern set is pure string→predicate work with no IO and no async step, so the sync form is now the primitive: `GlobPattern.compile` and `GlobSet.compile` are thin derivations of their sync counterparts, adding only the tracing span. Both `compile` signatures are unchanged.

  This removes the `Effect.runSync(Effect.result(...))` escape hatch that synchronous call sites — a lint-staged handler, a config predicate — were forced through for work that never actually needed an Effect runtime. [#125][#125]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#125]: https://github.com/spencerbeggs/effected/pull/125

## 0.1.2

### Dependencies

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.98 | 4.0.0-beta.99 | [#122][#122] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#122]: https://github.com/spencerbeggs/effected/pull/122

## 0.1.1

### Documentation

- Documents on `GlobPattern.enumerationPrefix` (with a cross-reference on `crossesSegments`) that the getter is meaningful for non-negated patterns only. A negated pattern's prefix is still computed from the inner pattern while `matches` inverts the result, so the pattern can match paths outside its own `enumerationPrefix` — a consumer that bounds traversal to the prefix must guard on `negated` and deep-walk from the inner prefix instead. [#106][#106]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#106]: https://github.com/spencerbeggs/effected/pull/106

## 0.1.0

### Features

- Full-fidelity glob matching as Effect schemas. The complete minimatch dialect — extglobs, `{a,b}` braces and sequences, character classes including POSIX classes, true `**` globstar, negation — compiled to pure string predicates, hardened against hostile input, with zero runtime dependencies. `GlobPattern.compile` is the one fallible entry point; once a `GlobPattern` exists, `matches` is total — pure, synchronous, no error channel, and no hostile pattern can make it overflow, allocate unboundedly or hang, because every guard fired before the instance was constructed.
  ### Compile once, match many
  `GlobSet.compile` builds include/exclude sets where a leading `!` is an exclusion filter. A compiled pattern also carries the metadata a directory enumerator needs to skip trees that cannot match.
  ```ts
  import { GlobPattern, GlobSet } from "@effected/glob";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
    const pattern = yield* GlobPattern.compile("packages/**");
    console.log(pattern.matches("packages/a/b/c"));
    // true — ** really crosses segment boundaries
    console.log(pattern.enumerationPrefix, pattern.crossesSegments);
    // "packages/" true

    const set = yield* GlobSet.compile(["packages/*", "!packages/internal"]);
    console.log(set.matches("packages/core"), set.matches("packages/internal"));
    // true false
  });

  Effect.runPromise(program);
  ```
  ### Embed patterns in config schemas
  `GlobPattern.FromString` is a `Schema.Codec<GlobPattern, string>` that validates compilability at decode time, so an uncompilable pattern fails as a schema issue before your program ever sees a `GlobPattern`.
  ```ts
  import { GlobPattern } from "@effected/glob";
  import { Schema } from "effect";

  const Config = Schema.Struct({
    include: Schema.Array(GlobPattern.FromString),
  });
  ```
  Compilation is the only thing that fails, and it fails with one tagged `GlobPatternError` whose `reason` names the guard that fired — `PatternTooLong`, `ExpansionBudgetExceeded` or `NestingDepthExceeded` — carrying `limit` and `actual` rather than a message you have to parse. Where upstream truncates an over-budget brace expansion (silently changing what the pattern matches), this package fails instead. `GlobPattern.escape` / `unescape` build patterns safely from user-supplied literals. [#81][#81]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#81]: https://github.com/spencerbeggs/effected/pull/81
