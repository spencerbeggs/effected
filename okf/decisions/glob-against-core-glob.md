---
type: Decision
title: "@effected/glob evaluated against core Glob"
description: "On narrow grounds, keep @effected/glob as it is, because npm's workspace patterns need minimatch's full syntax and walker and workspaces need to know where a pattern can match, which core's experimental effect/Glob does not tell; GlobSet does not change, since github-actions' CacheKey stops using it, and the price is 6 times the code."
status: stable
tags:
  - architecture
  - bundle
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: core-glob
    resource: ../../.repos/effect/packages/effect/src/Glob.ts
  - id: core-path-filter
    resource: ../../.repos/effect/packages/effect/src/PathFilter.ts
  - id: core-stability
    resource: ../../.repos/effect/MIGRATION.md
  - id: core-changelog
    resource: ../../.repos/effect/packages/effect/CHANGELOG.md
  - id: kit-glob
    resource: ../../packages/glob/src/GlobPattern.ts
  - id: kit-glob-compliance
    resource: ../../packages/glob/__test__/compliance.test.ts
  - id: cache-key
    resource: ../../packages/github-actions/src/CacheKey.ts
  - id: npm-release-age
    resource: ../../packages/npm/src/NpmReleaseAge.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T18:45:45Z
x-okfit-integrity:
  generated:
    body: 598fda3695dd4667
  verified:
    by: human:spencer
    at: 2026-12-29T18:49:32Z
    content: 814b5635d0ea752a
verified:
  - by: human:spencer
    at: 2026-12-29T05:17:50Z
  - by: human:spencer
    at: 2026-12-29T18:49:32Z
---

# @effected/glob evaluated against core Glob

## Context

A glob is a pattern such as `src/**/*.ts` that a file path either matches or
does not. Effect 4.2.2 ships a module for them, `effect/Glob`. In this document
"core" means that module and "the kit" means
[`@effected/glob`](../modules/glob.md). The owner asked for a written comparison
of the two before the kit package is converted to the new module shape, so that
the package is converted only if it is worth keeping.

The names, the scripts and every output in this document are of the kit as it was
compared, before the conversion and under the names it exported then.

There is no standard for glob syntax. The kit follows minimatch, the matcher npm
uses: its engine is a copy of minimatch's, and its tests run the real package
beside it. Why is recorded in
[glob is a full-fidelity port](glob-full-fidelity-port.md). Core has its own,
smaller syntax: `*`, `**`, `?`, character classes, braces and escapes. It does not
interpret a leading `!` or an extended pattern such as `!(a|b)`.[^core-glob]

Core marks `effect/Glob` `@stability experimental`, which Effect defines as
allowing breaking changes even in a patch release.[^core-stability] Version 4.2.2,
a patch, changed what `{1..3}` matches.[^core-changelog]

Two other core modules are close by. `effect/PathFilter` combines include and
exclude patterns, and is marked `unstable`.[^core-path-filter] `FileSystem.glob`
walks a directory. Neither package compared here reads the disk; in the kit that
is the work of [`@effected/walker`](../modules/walker.md).

## Decision

Keep the kit package. The owner accepted this recommendation on
2026-12-28.[^owner-ruling] Kit packages that only match plain patterns are not
moved to core in this rewrite. The defects found are fixed when the package that
holds them converts, test first and in commits apart from the conversion.

The kit package costs about 6 times the code of core's module and takes 2 to 5 times
as long, and every program that bundles it pays. Two reasons carry it: npm's
workspace patterns use syntax core does not have, and `walker` and `workspaces` need
to know which directories a pattern could match in, which core does not tell.
Matching GitHub's `hashFiles` is not a reason: core comes closer to it than the kit
does.

`GlobSet` stays as it is too. It takes no options and lets an exclusion win
wherever it stands, so `github-actions` stops using it: `CacheKey` compiles its own
patterns and applies them in order.

## What each one offers

Every public member of the kit package is named here. "None" means core has no
equivalent, found by reading `effect/Glob` and `effect/PathFilter`.

| Kit member | Purpose | Core equivalent |
| --- | --- | --- |
| `GlobPattern.compileResult`, `GlobPattern.compile` | Compile a pattern, as a `Result` or as an `Effect` with a tracing span | `Glob.make`, which cannot fail |
| `matches` on a pattern | Test one path | `Glob.match` |
| `GlobPatternOptions.dot` | Let `*` match names that start with a dot | The `dot` option |
| `GlobPatternOptions.nocase`, `nocaseMagicOnly` | Ignore case | None |
| `GlobPatternOptions.platform`, `windowsPathsNoEscape`, `windowsNoMagicRoot` | Windows path rules | None |
| `GlobPatternOptions.nobrace`, `nocomment`, `nonegate`, `noext`, `noglobstar`, `extglobBang`, `magicalBraces`, `matchBase`, `flipNegate`, `partial`, `preserveMultipleSlashes`, `optimizationLevel` | Turn parts of minimatch's syntax on or off | None |
| `GlobPatternOptions.braceExpandMax`, `maxGlobstarRecursion`, `maxExtglobRecursion` | Bounds on work | None; the limits are fixed |
| `GlobPattern.escape` | Turn a path into a pattern that matches only it | `Glob.escape` |
| `GlobPattern.unescape`, `GlobPattern.alternativeCount` | Undo an escape; count the patterns braces expand to | None |
| `GlobPattern.FromString` | Decode a pattern through a `Schema` | None |
| `source`, `options`, `key` on a pattern | What it was compiled from, and a stable identity | `pattern` and `dot` |
| `hasMagic`, `negated`, `matchesByBasename`, `crossesSegments`, `enumerationPrefix`, `literalPrefix`, `enumerationRoots`, and the type `EnumerationRoot` | What kind of pattern it is, and which directories could hold a match | None |
| `GlobSet` (`compile`, `compileResult`, `matches`, `isExcluded`, `literals`, `wildcards`, `excludes`) | A list of patterns where `!` excludes | `PathFilter`, with a different rule for order |
| `Wildcard` (`compile`, `matches`), `WildcardOptions` | A `*` that crosses `/`, for names that are not paths | None |
| `GlobPatternError` | Why a pattern was refused | None; a malformed pattern is read as literal text |

Core also has `PathFilter` functions with no kit equivalent, such as `restrict`,
and `effect/IgnoreFile`, which reads `.gitignore` and `.dockerignore` files.

## How each one behaves

The same patterns were given to both through one script, run from the
repository's scratchpad workspace against `effect` 4.2.2:

```ts
import { GlobPattern, GlobPatternOptions, GlobSet, Wildcard } from "@effected/glob";
import { Glob, PathFilter, Result } from "effect";

type Options = { readonly dot?: boolean; readonly nocase?: boolean };
const kit = (pattern: string, path: string, options: Options) => {
  const r = GlobPattern.compileResult(pattern, GlobPatternOptions.make(options));
  return Result.isSuccess(r) ? r.success.matches(path) : r.failure.reason;
};
const core = (pattern: string, path: string, options: Options) => Glob.match(Glob.make(pattern, { dot: options.dot }), path);
const rows: ReadonlyArray<readonly [string, string, Options?]> = [
  ["**/*.ts", "a.ts"], ["**/*.ts", "a/b/c.ts"], ["a/**/b", "a/b"], ["a/**", "a/b/c"], ["a/**", "a"], ["a**b", "ax/xb"], ["**", "/a"],
  ["*", ".env"], ["*", ".env", { dot: true }], ["**", ".a/b"], ["[.]env", ".env"],
  ["A", "a"], ["A", "a", { nocase: true }],
  ["{a,b}/x", "b/x"], ["{1..3}", "2"], ["{01..03}", "02"], ["{a..c}", "b"], ["{1..9..2}", "3"], ["{-1..1}", "0"],
  ["!*.md", "a.ts"], ["!(a|b)", "c"], ["+(a|b)", "ab"], ["*.!(md)", "a.ts"], ["?(a)", "x(a)"], ["#a", "#a"],
  ["./a", "a"], ["a", "./a"], ["a/../b", "b"], ["dir/", "dir"], ["[[:alpha:]]", "\u00e9"], ["[a", "[a"],
  ["{a,b}".repeat(14), "b".repeat(14)], ["{a,b}".repeat(17), "b".repeat(17)], ["a".repeat(70_000), "a".repeat(70_000)],
];
for (const [pattern, path, options = {}] of rows) {
  const k = kit(pattern, path, options), c = core(pattern, path, options);
  const short = (s: string) => (s.length > 30 ? `${s.slice(0, 10)}... (${s.length} characters)` : s);
  console.log(`${k === c ? "agree " : "differ"} ${short(pattern)} on ${short(path)}${options.dot ? ", dot" : ""}${options.nocase ? ", nocase" : ""}: kit ${k}, core ${c}`);
}
const sets: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
  [["packages/*", "!packages/x"], "packages/x"],
  [["!packages/x", "packages/*"], "packages/x"],
];
for (const [patterns, path] of sets) {
  const set = Result.getOrThrow(GlobSet.compileResult(patterns));
  console.log(`${JSON.stringify(patterns)} on ${path}: kit GlobSet ${set.matches(path)}, core PathFilter ${!PathFilter.excludes(PathFilter.select(patterns), path)}`);
}
const { enumerationRoots, crossesSegments } = Result.getOrThrow(GlobPattern.compileResult("packages/{a,b}/src/*.ts"));
console.log("kit, where a walk must look:", JSON.stringify({ crossesSegments, roots: enumerationRoots.map((r) => r.prefix) }));
console.log("agent:* on agent:okfit/claude: kit Wildcard", Wildcard.matches("agent:*", "agent:okfit/claude"), "| core Glob", core("agent:*", "agent:okfit/claude", {}));
```

It printed:

```text
agree  **/*.ts on a.ts: kit true, core true
agree  **/*.ts on a/b/c.ts: kit true, core true
agree  a/**/b on a/b: kit true, core true
agree  a/** on a/b/c: kit true, core true
differ a/** on a: kit false, core true
agree  a**b on ax/xb: kit false, core false
differ ** on /a: kit true, core false
agree  * on .env: kit false, core false
agree  * on .env, dot: kit true, core true
agree  ** on .a/b: kit false, core false
differ [.]env on .env: kit true, core false
agree  A on a: kit false, core false
differ A on a, nocase: kit true, core false
agree  {a,b}/x on b/x: kit true, core true
agree  {1..3} on 2: kit true, core true
differ {01..03} on 02: kit true, core false
differ {a..c} on b: kit true, core false
differ {1..9..2} on 3: kit true, core false
differ {-1..1} on 0: kit true, core false
differ !*.md on a.ts: kit true, core false
differ !(a|b) on c: kit true, core false
differ +(a|b) on ab: kit true, core false
differ *.!(md) on a.ts: kit true, core false
differ ?(a) on x(a): kit false, core true
differ #a on #a: kit false, core true
differ ./a on a: kit false, core true
differ a on ./a: kit false, core true
differ a/../b on b: kit true, core false
agree  dir/ on dir: kit false, core false
differ [[:alpha:]] on é: kit true, core false
agree  [a on [a: kit true, core true
differ {a,b}{a,b}... (70 characters) on bbbbbbbbbbbbbb: kit true, core false
differ {a,b}{a,b}... (85 characters) on bbbbbbbbbbbbbbbbb: kit ExpansionBudgetExceeded, core false
differ aaaaaaaaaa... (70000 characters) on aaaaaaaaaa... (70000 characters): kit PatternTooLong, core true
["packages/*","!packages/x"] on packages/x: kit GlobSet false, core PathFilter false
["!packages/x","packages/*"] on packages/x: kit GlobSet false, core PathFilter true
kit, where a walk must look: {"crossesSegments":true,"roots":["packages/a/src/","packages/b/src/"]}
agent:* on agent:okfit/claude: kit Wildcard true | core Glob false
```

What the output shows:

- **`**`.** Both match any depth, including none, in the middle of a pattern. They
  differ at the end: `a/**` matches `a` itself in core and not in the kit.
- **Negation and extended patterns.** The kit supports both. Core reads them as
  literal text, and `?(a)` as "any one character, then `(a)`".
- **Braces.** Lists and simple number ranges agree. Letters, steps, negative
  numbers and padded numbers work only in the kit.
- **Names that start with a dot.** `*` skips them in both unless `dot` is set. A
  class such as `[.]` can match the dot in the kit and not in core.
- **Case.** Both are case-sensitive. Only the kit can ignore case.
- **`.` and `..`.** Core ignores a leading `./`. The kit does not, but it resolves
  `a/../b` in a pattern to `b`.
- **Bad or huge patterns.** The kit refuses a pattern over its limits with a typed
  error. Core quietly reads one with too many alternatives as literal text, so
  the caller sees "no match" rather than a reason.
- **Lists.** In the kit's `GlobSet` an exclusion always wins. In `PathFilter` the
  last pattern wins, as in `.gitignore`.
- **Not a filesystem question.** Both take a path as text. Neither looks at a disk,
  so byte order marks and line endings do not apply.

## Conformance

The kit's suite checks each row of a table of 123 patterns against the real
minimatch.[^kit-glob-compliance] The script below takes the 86 rows that use no
option except `dot`, the only one core has, and asks both. It then compares the
two on random patterns made of plain syntax:

```ts
import { readFileSync } from "node:fs";
import { GlobPattern, GlobPatternOptions } from "@effected/glob";
import { Glob, Result } from "effect";

const kit = (p: string, s: string, dot = false) => Result.getOrThrow(GlobPattern.compileResult(p, GlobPatternOptions.make({ dot }))).matches(s);
const core = (p: string, s: string, dot = false) => Glob.match(Glob.make(p, { dot }), s);

// The kit's fixture table, each row of which its own suite also checks against minimatch 11.0.21.
const source = readFileSync(new URL("../../../packages/glob/__test__/compliance.test.ts", import.meta.url), "utf8");
const start = source.indexOf("= [", source.indexOf("const table: ")) + 2;
const table = new Function(`return ${source.slice(start, source.indexOf("\n];", start))}\n]`)() as Array<[string, string, boolean, { dot?: boolean }?]>;
const rows = table.filter(([, , , o]) => o === undefined || Object.keys(o).every((k) => k === "dot"));
const wrong = (f: typeof kit) => rows.filter(([p, s, expected, o]) => f(p, s, o?.dot) !== expected).map(([p, s]) => `${JSON.stringify(p)} on ${JSON.stringify(s)}`);
console.log(`${table.length} rows, ${rows.length} with no option but dot; kit wrong on ${wrong(kit).length}, core wrong on ${wrong(core).length}`);
console.log(wrong(core).join("\n"));

// 200,000 pseudo-random pairs that use only *, **, ?, classes, braces and dotfiles.
const segments = ["*", "**", "a", "b", ".a", "?", "a*", "*.ts", "[ab]", "{a,b}", "a.ts"], names = ["a", "b", ".a", "a.ts", "ab"];
let seed = 7;
const upTo = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
const some = (from: string[]) => Array.from({ length: 1 + upTo(4) }, () => from[upTo(from.length)]!).join("/");
const differ = new Set<string>();
let matched = 0;
for (let i = 0; i < 200_000; i++) {
  const p = some(segments), s = some(names), k = kit(p, s, true);
  if (k) matched++;
  if (k !== core(p, s, true)) differ.add(`${p} on ${s}`);
}
console.log(`200,000 random pairs, ${matched} match; distinct pairs that differ: ${differ.size}, all with a pattern ending in "**": ${[...differ].every((d) => d.includes("** on "))}`);
console.log([...differ].slice(0, 4).join("\n"));
```

```text
123 rows, 86 with no option but dot; kit wrong on 0, core wrong on 12
"!a/*" on "b/x"
"!!a" on "a"
"#a" on "#a"
"" on ""
"+(a|b)c" on "aabc"
"?(a)b" on "b"
"?(a)b" on "ab"
"*(a|b)" on "abab"
"@(a|b)" on "a"
"!(a)" on "b"
"!(a)" on "a"
"a!(b)c" on "axc"
200,000 random pairs, 17076 match; distinct pairs that differ: 11, all with a pattern ending in "**": true
*/** on .a
a*/[ab]/** on a/b
{a,b}/**/** on a
**/*/** on a
```

Core's 12 misses are syntax it documents as unsupported, or the empty path. On
plain syntax the only difference found was a trailing `**`.

## Cost

Sizes are minified bytes, with the gzipped size in brackets, of a file that
imports one member and nothing else, with `effect` left out. For core, "own code"
leaves out the shared Effect modules in the same way. The scripts for the sizes
and the times are quoted in the
[yaml evaluation](yaml-against-core-yaml.md#the-size-and-timing-scripts).

| Consumer of | Kit, rolldown | Kit, esbuild | Core's own code, rolldown | Core's own code, esbuild |
| --- | --- | --- | --- | --- |
| Compile and match a pattern | 49,769 (16,991) | 48,993 (17,602) | 8,544 (3,317) | 7,723 (3,320) |
| A list of patterns | 52,513 (17,812) | 51,685 (18,515) | 12,870 (4,818) | 12,210 (4,961) |
| `Wildcard` | 1,146 (674) | 1,132 (670) | no such function | no such function |

The kit's source is 6,564 lines, and the two files of core's `Glob` are 1,332.

| Work | Kit | Core | Kit / core |
| --- | --- | --- | --- |
| Compile one pattern | 0.0136 ms | 0.0027 ms | 5.1 |
| Match 1,000 paths | 0.192 ms | 0.102 ms | 1.9 |

The time does not matter for a normal project. The extra 41 KB of code is the
cost.

## Who depends on the kit package

Fifteen packages depend on it, and seven use it in their source. "Could core
serve it?" is judged from each call site and from the two sections below.

| Package | What it uses | Could core serve it? |
| --- | --- | --- |
| `npm`, workspaces | `GlobPattern.compileResult`, `GlobPattern.alternativeCount`, `GlobPatternOptions`, to decide which directories npm treats as workspaces | No. npm finds the directories with the `glob` package, passing negated patterns as ignores, and uses minimatch to order and cancel patterns. Both accept syntax core does not have |
| `npm`, release age | `GlobPattern.compileResult`, for `min-release-age-exclude`[^npm-release-age] | Nearly. It was closer to npm than the kit's code as evaluated, which has since been corrected (defect 3 below) |
| `walker` | `matches`, `enumerationRoots`, `enumerationPrefix`, `matchesByBasename`, `negated`, `hasMagic`, `GlobPatternOptions`, `GlobPatternError` | No, unless it is replaced by core's own walk, `FileSystem.glob`, and that syntax |
| `workspaces` | `GlobSet`, `GlobPattern`, `enumerationPrefix`, `crossesSegments`, `GlobPatternError`, to find workspace packages | No, for the same reason |
| `pnpm` | `GlobSet.compileResult`, to decide whether a directory is a workspace member | Not without changing its order rule: `GlobSet` lets an exclusion win wherever it stands |
| `github-actions` | `GlobPattern.escape`, `GlobSet.compile`, for cache keys and cached paths | Yes, and better than the kit does now |
| `bundler` | `GlobPattern.compileResult`, `GlobPatternOptions` | Yes, for its fixed patterns |
| `changesets` | `GlobPattern.compileResult`, on patterns from users | Probably; extended patterns and letter ranges would stop working |
| `app`, `cli`, `cli-kit`, `config-file`, `lockfiles`, `mcp`, `tsconfig-json`, `xdg` | Nothing in their source; they declare it because a package they use asks for it | Not applicable |

### What GitHub does

`CacheKey` in `@effected/github-actions` says it uses "the same dialect
`@actions/glob` uses".[^cache-key] It does not. GitHub's package, read at version
0.7.0, does use minimatch, but with `dot: true`, `nobrace: true` and `noext: true`,
so names that start with a dot match, and braces and extended patterns are plain
text. In a list the last pattern that matches wins. A pattern that matches a
directory takes in every file below it. The kit's `GlobSet` does the
opposite on dots, braces, extended patterns and order. It has no options, so
`CacheKey` cannot ask it to do otherwise. `CacheKey` also finds nothing for a pattern
that names a directory.

This script runs GitHub's package, the kit's `CacheKey` and core's `PathFilter`
over one small tree of files:

```ts
// ACTIONS_GLOB names a copy of @actions/glob 0.7.0, installed outside the repository.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { CacheKey } from "@effected/github-actions";
import { Effect, Option, PathFilter } from "effect";

const github = await import(`${process.env.ACTIONS_GLOB}/lib/glob.js`);
const tree = ["l.yaml", "a/l.yaml", ".sub/l.yaml", "a/x", "ab/x", "s/x", "s.x"];
const root = realpathSync(mkdtempSync(join(tmpdir(), "t9-")));
for (const file of tree) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), file);
}
process.chdir(root);
process.stdout.write = ((write) => (text: string) => text.startsWith("::debug::") || write.call(process.stdout, text))(process.stdout.write) as typeof process.stdout.write;
const list = (files: ReadonlyArray<string>) => [...files].sort().join(" ") || "none";
const sets = [["**/l.yaml"], ["{a,ab}/x"], ["+(a|b)/x"], ["!a/l.yaml", "**/l.yaml"], ["**/l.yaml", "!a/l.yaml"], ["*/x"], ["a"], ["#a", "*/x"], ["s*", "s/*"]];
for (const patterns of sets) {
  const options = { matchDirectories: false };
  const g: string[] = await (await github.create(patterns.join("\n"), options)).glob();
  const hash: string = await github.hashFiles(patterns.join("\n"), root, options);
  const kit = CacheKey.matchingFiles({ workspace: root, patterns }).pipe(Effect.provide(NodeServices.layer));
  const kitHash = CacheKey.hashMatching({ workspace: root, patterns }).pipe(Effect.provide(NodeServices.layer));
  const k = (await Effect.runPromise(kit)).map((f) => relative(root, f));
  const same = Option.getOrElse(await Effect.runPromise(kitHash), () => "") === hash;
  const filter = PathFilter.select(patterns, { dot: true });
  console.log(JSON.stringify(patterns));
  console.log(`  GitHub ${list(g.map((f) => relative(root, f)))}`);
  console.log(`  kit    ${list(k)} (${same ? "same" : "different"} hash)`);
  console.log(`  core   ${list(tree.filter((f) => !PathFilter.excludes(filter, f)))}`);
}
rmSync(root, { recursive: true });
```

```text
["**/l.yaml"]
  GitHub .sub/l.yaml a/l.yaml l.yaml
  kit    a/l.yaml l.yaml (different hash)
  core   .sub/l.yaml a/l.yaml l.yaml
["{a,ab}/x"]
  GitHub none
  kit    a/x ab/x (different hash)
  core   a/x ab/x
["+(a|b)/x"]
  GitHub none
  kit    a/x ab/x (different hash)
  core   none
["!a/l.yaml","**/l.yaml"]
  GitHub .sub/l.yaml a/l.yaml l.yaml
  kit    l.yaml (different hash)
  core   .sub/l.yaml a/l.yaml l.yaml
["**/l.yaml","!a/l.yaml"]
  GitHub .sub/l.yaml l.yaml
  kit    l.yaml (different hash)
  core   .sub/l.yaml l.yaml
["*/x"]
  GitHub a/x ab/x s/x
  kit    a/x ab/x s/x (same hash)
  core   a/x ab/x s/x
["a"]
  GitHub a/l.yaml a/x
  kit    none (different hash)
  core   none
["#a","*/x"]
  GitHub a/x ab/x s/x
  kit    a/x ab/x s/x (same hash)
  core   a/x ab/x s/x
["s*","s/*"]
  GitHub s.x s/x
  kit    s.x s/x (different hash)
  core   s.x s/x
```

Core found the same files as GitHub for seven of the nine lists and the kit for
three. The kit's hash also differs on the last list, where the files are the same:
GitHub hashes them in the order it finds them and the kit sorts them by path.

A second script asked GitHub's own `Pattern` class, the kit and core about single
random patterns:

```ts
// Random patterns through the Pattern class of @actions/glob 0.7.0, the kit under the same minimatch options, and core.
import { GlobPattern, GlobPatternOptions } from "@effected/glob";
import { Glob, Result } from "effect";

const { Pattern } = await import(`${process.env.ACTIONS_GLOB}/lib/internal-pattern.js`);
const options = GlobPatternOptions.make({ dot: true, nobrace: true, nocomment: true, noext: true, nonegate: true });
const segments = ["*", "**", "a", ".a", "?", "a*", "*.ts", "[ab]", "[!a]", "{a,b}", "+(a|b)", "a.ts"], names = ["a", "b", ".a", "a.ts", "ab", "+(a|b)", "{a,b}"];
let seed = 7;
const upTo = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n);
const some = (from: string[]) => Array.from({ length: 1 + upTo(4) }, () => from[upTo(from.length)]!).join("/");
const compiled = new Map<string, readonly [any, GlobPattern, Glob.Glob, Glob.Glob]>();
const differ = { kitDefault: new Set<string>(), kit: new Set<string>(), core: new Set<string>(), coreEscaped: new Set<string>() };
for (let i = 0; i < 100_000; i++) {
  const p = `/r/${some(segments)}`, path = `/r/${some(names)}`;
  if (!compiled.has(p)) compiled.set(p, [new Pattern(p), Result.getOrThrow(GlobPattern.compileResult(p, options)), Glob.make(p, { dot: true }), Glob.make(p.replaceAll(/[{}]/g, "\\$&"), { dot: true })]);
  const [g, k, c, e] = compiled.get(p)!, expected = g.match(path) !== 0, at = `${p} on ${path}`;
  if (Result.getOrThrow(GlobPattern.compileResult(p)).matches(path) !== expected) differ.kitDefault.add(at);
  if (k.matches(path) !== expected) differ.kit.add(at);
  if (Glob.match(c, path) !== expected) differ.core.add(at);
  if (Glob.match(e, path) !== expected) differ.coreEscaped.add(at);
}
for (const [name, set] of Object.entries(differ)) console.log(`${name}: ${set.size} distinct pairs differ from GitHub${set.size ? `, such as ${[...set].slice(0, 2).join("; ")}` : ""}`);
```

```text
kitDefault: 91 distinct pairs differ from GitHub, such as /r/{a,b} on /r/a; /r/* on /r/.a
kit: 8 distinct pairs differ from GitHub, such as /r/*/** on /r/.a; /r/**/*/** on /r/a
core: 16 distinct pairs differ from GitHub, such as /r/{a,b} on /r/a; /r/**/{a,b} on /r/ab/b
coreEscaped: 0 distinct pairs differ from GitHub
```

"`kit`" there is the kit's engine under GitHub's options, and "`coreEscaped`" is
core with every brace escaped, which agreed with GitHub on every pair. The kit's 8
differences are all a trailing `**`, for which GitHub adds a slash to the path
first.

### What npm does

This script calls the files that ship in npm 11.21.3:

```ts
// NPM names the npm 11.21.3 that ships with Node 26.15.
import { createRequire } from "node:module";
import { GlobPattern, GlobPatternOptions } from "@effected/glob";
import { NpmReleaseAge } from "@effected/npm";
import { Glob, Option, Result } from "effect";

const require = createRequire(`${process.env.NPM}/package.json`);
const { isReleaseAgeExcluded } = require(`${process.env.NPM}/node_modules/@npmcli/arborist/lib/release-age-exclude.js`);
const { minimatch } = require("minimatch");
const now = new Date("2026-01-10"), fresh = new Date("2026-01-09");
console.log("min-release-age-exclude: is the package exempt from the wait?");
for (const [pattern, name] of [["@org/*", "@org/a"], ["!foo", "bar"], ["#foo", "#foo"], ["+(a|b)", "a"], ["{a..c}", "b"], ["foo", "bar"]] as const) {
  const kit = NpmReleaseAge.make({ days: Option.some(7), exclude: [pattern] }).admits(name, fresh, now);
  console.log(`  ${pattern} on ${name}: npm ${isReleaseAgeExcluded(name, [pattern])}, kit ${kit}, core ${Glob.match(Glob.make(pattern), name)}`);
}
console.log("workspaces: minimatch with its default options, as @npmcli/map-workspaces calls it");
for (const [pattern, path] of [["packages/*", "packages/a"], ["packages/!(b)", "packages/a"], ["packages/@(a|b)", "packages/a"], ["packages/v{a..c}", "packages/vb"], ["packages/**", "packages"]] as const) {
  const kit = Result.getOrThrow(GlobPattern.compileResult(pattern, GlobPatternOptions.make({}))).matches(path);
  console.log(`  ${pattern} on ${path}: npm ${minimatch(path, pattern)}, kit ${kit}, core ${Glob.match(Glob.make(pattern), path)}`);
}
```

```text
min-release-age-exclude: is the package exempt from the wait?
  @org/* on @org/a: npm true, kit true, core true
  !foo on bar: npm false, kit true, core false
  #foo on #foo: npm true, kit false, core true
  +(a|b) on a: npm false, kit true, core false
  {a..c} on b: npm true, kit true, core false
  foo on bar: npm false, kit false, core false
workspaces: minimatch with its default options, as @npmcli/map-workspaces calls it
  packages/* on packages/a: npm true, kit true, core true
  packages/!(b) on packages/a: npm true, kit true, core false
  packages/@(a|b) on packages/a: npm true, kit true, core false
  packages/v{a..c} on packages/vb: npm true, kit true, core false
  packages/** on packages: npm false, kit false, core true
```

For workspace patterns npm accepts all of this syntax, and only the kit agrees with
it. For `min-release-age-exclude` npm sets `nonegate`, `nocomment` and `noext`, and
the kit set none of them when this was run. It sets all three now, so exclusion reads
entries as npm does, except that an entry holding a backslash exempts only the name
it spells.

## Defects found in the kit package

The evaluation found no fault in the matching engine of `@effected/glob`, which
agreed with minimatch on every row tried. It did find a gap in the package:
**`GlobSet` takes no options,** so a caller whose tool reads patterns differently
cannot use it correctly. The first defect below follows from that. The repository
owner ruled on 2026-12-28 on the repair of the first and on the order `hashFiles`
uses.[^owner-ruling]

1. **`CacheKey.matchingFiles` and `CacheKey.hashMatching` in `github-actions` do
   not select the files GitHub's `hashFiles` selects,** as the first script above
   shows. A key made to equal GitHub's misses its cache, or is built from too few
   files. Passing options cannot fix this. The comment that claims the
   same dialect is wrong. GitHub's package was run directly; the `hashFiles` function
   of a workflow was not.

   Expected after the fix: for the same patterns, `matchingFiles` returns the files
   GitHub's package returns, for every row of the first script. `CacheKey` compiles its
   own patterns and applies them in order. `GlobSet` does not change, so no other user
   of it does.
2. **`CacheKey.hashFiles` sorts the files and GitHub does not,** so the hash differs
   whenever the two orders do. That is common: `**/package.json` over `packages/cli`
   and `packages/cli-kit` is enough. GitHub visits the directory `cli` first, and the
   kit's sort puts `cli-kit/` before `cli/`. So is naming `b.lock` before `a.lock`.
   One file, or directories named `a` and `b`, hash the same. The comment says
   GitHub's paths are sorted.

   Expected after the fix: for the same patterns, `hashMatching` gives GitHub's hash, so
   every row of the script below prints `same`. `hashFiles` hashes a list the caller made
   in the order given, without duplicates, and `matchingFiles` returns GitHub's order.
3. **`NpmReleaseAge.admits` in `npm` let some packages skip the release-age wait.
   This has been corrected:** exclusion now sets the same three options as npm and
   reads entries as npm does, except that an entry holding a backslash exempts only
   the name it spells. As found, it happened when `min-release-age` was set and any
   one entry of `min-release-age-exclude` matched the package's name only through
   negation or an extended pattern. `!foo` exempted every package but `foo`, `!@o/*`
   every package outside `@o`, and `@o/!(x)` the names it matches. npm reads all
   three as plain text. One such entry was enough, whatever else was in the list. An
   entry such as `#foo` erred the other way: npm exempts that name and the kit held
   it back. Applications that called `admits` were affected. npm's own installs were
   not, and no other kit package calls it. The probe of release-age exclusion under
   [What npm does](#what-npm-does) records what was found before that. The one below prints
   what the corrected code does.

   Expected: nothing more to fix.

This script shows the second:

```ts
// ACTIONS_GLOB names a copy of @actions/glob 0.7.0, installed outside the repository.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { NodeServices } from "@effect/platform-node";
import { CacheKey } from "@effected/github-actions";
import { Effect, Option } from "effect";

const github = await import(`${process.env.ACTIONS_GLOB}/lib/glob.js`);
const root = realpathSync(mkdtempSync(join(tmpdir(), "t9-")));
for (const file of ["packages/cli/package.json", "packages/cli-kit/package.json", "apps/a/package.json", "apps/b/package.json", "a.lock", "b.lock"]) {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), file);
}
process.chdir(root);
process.stdout.write = ((write) => (text: string) => text.startsWith("::debug::") || write.call(process.stdout, text))(process.stdout.write) as typeof process.stdout.write;
for (const patterns of [["packages/**/package.json"], ["**/package.json"], ["b.lock", "a.lock"], ["apps/**/package.json"], ["a.lock"]]) {
  const options = { matchDirectories: false };
  const found: string[] = await (await github.create(patterns.join("\n"), options)).glob();
  const hash: string = await github.hashFiles(patterns.join("\n"), root, options);
  const input = { workspace: root, patterns };
  const run = <A, E>(effect: Effect.Effect<A, E, NodeServices.NodeServices>) => Effect.runPromise(Effect.provide(effect, NodeServices.layer));
  const show = (files: ReadonlyArray<string>) => files.map((f) => relative(root, f)).join(" ");
  console.log(`${JSON.stringify(patterns)}: ${Option.getOrElse(await run(CacheKey.hashMatching(input)), () => "") === hash ? "same" : "different"} hash`);
  console.log(`  GitHub ${show(found)}\n  kit    ${show(await run(CacheKey.matchingFiles(input)))}`);
}
rmSync(root, { recursive: true });
```

```text
["packages/**/package.json"]: different hash
  GitHub packages/cli/package.json packages/cli-kit/package.json
  kit    packages/cli-kit/package.json packages/cli/package.json
["**/package.json"]: different hash
  GitHub apps/a/package.json apps/b/package.json packages/cli/package.json packages/cli-kit/package.json
  kit    apps/a/package.json apps/b/package.json packages/cli-kit/package.json packages/cli/package.json
["b.lock","a.lock"]: different hash
  GitHub b.lock a.lock
  kit    a.lock b.lock
["apps/**/package.json"]: same hash
  GitHub apps/a/package.json apps/b/package.json
  kit    apps/a/package.json apps/b/package.json
["a.lock"]: same hash
  GitHub a.lock
  kit    a.lock
```

This one shows the third as corrected, reading the settings from the text of an
`.npmrc` file. As found, the kit admitted the package in every row whose entry holds
a `!` or a `*(`, except `!foo` against `foo`. The `#foo` row differs because npm's
function is given the entry itself, while in an `.npmrc` file the `#` starts a comment:

```ts
// NPM names the npm 11.21.3 that ships with Node 26.15.
import { createRequire } from "node:module";
import { NpmConfig, NpmReleaseAge } from "@effected/npm";
import { Result } from "effect";

const { isReleaseAgeExcluded } = createRequire(`${process.env.NPM}/package.json`)(`${process.env.NPM}/node_modules/@npmcli/arborist/lib/release-age-exclude.js`);
const now = new Date("2026-01-10"), dayOld = new Date("2026-01-09");
const admits = (npmrc: string, name: string) => Result.getOrThrow(NpmReleaseAge.fromConfigResult(Result.getOrThrow(NpmConfig.fromSourcesResult([{ text: npmrc }], {})))).admits(name, dayOld, now);
console.log("A one-day-old package under min-release-age=7: is it admitted?");
for (const [exclude, name] of [["!foo", "bar"], ["!foo", "@o/bar"], ["!foo", "foo"], ["!@o/*", "bar"], ["!(foo)", "bar"], ["@o/!(x)", "@o/y"], ["*(a|b)", "a"], ["!!foo", "foo"], ["left-pad,!foo", "bar"], ["#foo", "#foo"], ["@o/*", "@o/y"], ["left-pad", "bar"]] as const)
  console.log(`  exclude ${exclude}, package ${name}: npm ${isReleaseAgeExcluded(name, exclude.split(","))}, kit ${admits(`min-release-age=7\nmin-release-age-exclude=${exclude}`, name)}`);
console.log(`Without min-release-age, exclude !foo, package bar: kit ${admits("min-release-age-exclude=!foo", "bar")} (there is no wait to skip)`);
```

```text
A one-day-old package under min-release-age=7: is it admitted?
  exclude !foo, package bar: npm false, kit false
  exclude !foo, package @o/bar: npm false, kit false
  exclude !foo, package foo: npm false, kit false
  exclude !@o/*, package bar: npm false, kit false
  exclude !(foo), package bar: npm false, kit false
  exclude @o/!(x), package @o/y: npm false, kit false
  exclude *(a|b), package a: npm false, kit false
  exclude !!foo, package foo: npm false, kit false
  exclude left-pad,!foo, package bar: npm false, kit false
  exclude #foo, package #foo: npm true, kit false
  exclude @o/*, package @o/y: npm true, kit true
  exclude left-pad, package bar: npm false, kit false
Without min-release-age, exclude !foo, package bar: kit true (there is no wait to skip)
```

`ActionCache` in `github-actions` compiles the paths to cache with the same
`GlobSet`, so by its source it should have the first defect as well. That was not
run. Expected: run it when `github-actions` converts, and if it differs it selects the
files GitHub's package selects, as `CacheKey` does.

## Alternatives rejected

**Retire the package for core's module.** `npm` would disagree with npm about which
directories are workspaces. `walker` and `workspaces` would have to scan a whole
tree or move to `FileSystem.glob`, and patterns that users have already written
could change meaning. The kit would also rest on a module that may change in any
patch release, which the kit's pin to one Effect minor does not guard against.

**Rebuild the package on core, and keep the minimatch copy only for `npm`.** This is
the strongest alternative, since `github-actions` would do better on core. It loses
for three reasons:

- `Glob.make` returns only the pattern text and the `dot` flag. To say where a
  pattern can match, the kit would need its own parser for core's syntax, and it
  would have to follow each change core makes to that syntax.
- Core gives no reason when a pattern has too many alternatives; it silently reads
  it as text. `walker`, `workspaces` and `npm` report such a pattern as a typed
  error.
- The minimatch copy would still be maintained, for `npm`, beside a second engine.
  `workspaces` reads npm workspaces through `npm`, so programs that use it would
  bundle both.

## The strongest argument against this recommendation

The obvious reason for a copy of minimatch is to match as other tools do. Only one
dependent needs all of its syntax, `npm`, and in only one of its two uses. `github-actions` would be more
correct on core than it is on the kit, and `npm`'s other use was wrong because the
kit's defaults are generous, until it named npm's options. Most patterns people write are plain, and there core
gives the same answers, except for a trailing `**`, in about a sixth of the code.
The kit maintains 6,564 lines, most of them a copy of someone else's engine, for one
npm rule and a handful of properties that say where to look. A package with core's
syntax, its own small parser for those properties, and the minimatch copy moved
into `npm` would be cheaper for almost everyone.

## Consequences

- The package is converted to the new module shape with its behaviour unchanged. The
  two defects in `CacheKey` are fixed when `github-actions` converts. `npm`
  has been fixed by passing `GlobPattern` three options, so release-age exclusion now
  reads entries as npm does, except that an entry holding a backslash exempts only
  the name it spells. `github-actions` cannot: `CacheKey` stops using `GlobSet`, which
  stays as it is.
- New kit code that matches a fixed, plain pattern of its own may use core once the
  module is no longer experimental. Before then a patch release of Effect could
  change what the pattern matches.
- Code that takes a pattern written for another tool names that tool's options. The
  defaults are minimatch's, and they were wrong for GitHub and for npm's release age.
- Never use the two on the same pattern: `a/**`, `./a` and lists with `!` differ.
- Of the four evaluations this one has the narrowest support. Look at it again when
  core marks `effect/Glob` more stable than experimental, or reports where a pattern
  can match. The first of these removes one reason and the second removes the main
  one.

## Recommendation

Keep `@effected/glob` as it is, and convert it. `GlobSet` does not change:
`github-actions` stops using it for cache keys. The price is about 6 times the code
(50 KB against 8.5 KB) and 2 to 5 times the matching and compiling time (under a
fiftieth of a millisecond for a pattern), paid by every program that bundles it,
however plain its patterns are.

[^owner-ruling]: conversation with the repository owner, 2026-12-28: the recommendations
    of the four evaluations are accepted, and the defects are fixed at conversion.
[^core-glob]: `.repos/effect/packages/effect/src/Glob.ts`, the comment on `make`.
[^core-path-filter]: `.repos/effect/packages/effect/src/PathFilter.ts`.
[^core-stability]: `.repos/effect/MIGRATION.md`, "Unstable Module System".
[^core-changelog]: `.repos/effect/packages/effect/CHANGELOG.md`, the 4.2.2 entry
    for `Glob`.
[^kit-glob-compliance]: `packages/glob/__test__/compliance.test.ts`.
[^cache-key]: `packages/github-actions/src/CacheKey.ts`, the comment on
    `hashFiles`.
[^npm-release-age]: `packages/npm/src/NpmReleaseAge.ts`, the comments on
    `min-release-age-exclude`.
