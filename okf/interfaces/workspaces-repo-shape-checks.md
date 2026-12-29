---
type: Interface
title: "@effected/workspaces/testing: the repo-shape checks"
description: SourceBoundary, ImportGraph, WorkspaceLayering and PackedInstall, the four checks a monorepo runs in its own test suite to keep source boundaries, the import graph, the package graph and the packed install honest.
status: draft
x-okfit-kind: api
resource: ../../packages/workspaces/src/testing.ts
tags:
  - architecture
sources:
  - id: testing-ts
    resource: ../../packages/workspaces/src/testing.ts
  - id: source-boundary-ts
    resource: ../../packages/workspaces/src/SourceBoundary.ts
  - id: source-text-ts
    resource: ../../packages/workspaces/src/internal/sourceText.ts
  - id: source-walk-ts
    resource: ../../packages/workspaces/src/internal/sourceWalk.ts
  - id: import-graph-ts
    resource: ../../packages/workspaces/src/ImportGraph.ts
  - id: workspace-layering-ts
    resource: ../../packages/workspaces/src/WorkspaceLayering.ts
  - id: layer-policy-ts
    resource: ../../packages/workspaces/src/LayerPolicy.ts
  - id: dependency-graph-ts
    resource: ../../packages/workspaces/src/DependencyGraph.ts
  - id: packed-install-ts
    resource: ../../packages/workspaces/src/PackedInstall.ts
  - id: packed-install-plan-ts
    resource: ../../packages/workspaces/src/internal/packedInstallPlan.ts
  - id: package-publish-ts
    resource: ../../packages/npm/src/PackagePublish.ts
  - id: package-tarball-ts
    resource: ../../packages/npm/src/PackageTarball.ts
  - id: cli-logger-ts
    resource: ../../packages/cli-kit/src/CliLogger.ts
  - id: node-console
    resource: https://nodejs.org/api/console.html
  - id: layers-json
    resource: ../../lib/configs/layers.json
  - id: vitest-agent-packed-install
    resource: https://github.com/spencerbeggs/vitest-agent/blob/main/packages/plugin/__test__/bins-packed-install.e2e.test.ts
  - id: systems-packed-install
    resource: https://github.com/savvy-web/systems/blob/main/e2e/silk/__test__/e2e/packed-install.e2e.test.ts
  - id: systems-helpers
    resource: https://github.com/savvy-web/systems/blob/main/e2e/silk/__test__/e2e/helpers.ts
  - id: packed-install-e2e
    resource: ../../packages/workspaces/__test__/e2e/PackedInstall.e2e.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T16:03:22Z
x-okfit-integrity:
  generated:
    body: fd9867e85ac3e426
---

# @effected/workspaces/testing: the repo-shape checks

`@effected/workspaces/testing` is the package's third entry point. It holds
four checks a monorepo runs against itself, inside its own test suite:
`SourceBoundary` keeps `process`, `node:` imports and console writes out of
modules meant to be free of them; `ImportGraph` answers the two questions
that belong to the import graph rather than to any one file — whether the
entries reach a forbidden import at all, and whether every runtime import is
declared; `WorkspaceLayering` holds the package graph
to a committed `LayerPolicy`; and `PackedInstall` proves a carrier's bins
install from packed tarballs under every available package
manager.[^testing-ts] `src/index.ts` never re-exports it. Why these live here
rather than in a package of their own is
[D5](../decisions/repo-shape-checks-live-in-workspaces-testing.md).

Every check refuses to pass vacuously. A scan reports the files it read, a
reachability walk reports the files it reached and the links it could not
resolve, a layering report counts the edges it checked, and a packed install
reports which managers it skipped. The assertion a consumer writes pairs
"nothing wrong" with "something was checked".

## SourceBoundary

### The lexer's three views

Every rule runs over one lexer pass that splits a file three
ways:[^source-text-ts]

- `withoutComments`: comments blanked to spaces, everything else kept;
- `code`: comments, strings, template text and regex bodies blanked, so only
  code is left;
- `literals`: every string, and every template with no substitution, with its
  offset.

Both text views keep the input's exact length and line breaks, so an offset
in either one is an offset in the file. The `process`, `stdout-write`,
`console` and `console-stdout` rules read `code`. The import rules read `literals`, but only
the ones in specifier position: after `from` or `import`, or the whole first
argument of `import(` or `require(`. A commented-out import is never a
specifier.

A `/` after an operand divides. An operand is an identifier, `)`, `]`, a
postfix `++` or `--`, or a non-null `!`. A `/` after an operator, after a
keyword, or after the `)` of an `if`, `while`, `for` or `with` condition opens
a regex. Getting this wrong in either direction hides code: a regex holding a
quote, or a division read as a regex, would swallow the rest of the line.

### The `process` rule

`"process"` forbids a read of the global `process`.[^source-boundary-ts]

| Never counted | Always counted |
| --- | --- |
| a string, template text, a regex body or a comment | `globalThis.process`, `global.process`, `window.process` and `self.process` |
| a member of another object: `child.process` | a spread: `...process` |
| a longer identifier: `ChildProcess` | `typeof process` |
| a private field: `#process` | computed access: `process["env"]` |
| an object-literal key or type member: `{ process: 1 }` | a template substitution: `${process.cwd()}` |

The exact token `process.env.__PACKAGE_VERSION__` is exempt, because the
bundler substitutes it at build time. `ignoreTokens` adds more exact tokens,
each starting at the reference. An exemption never applies through a member
access, so `globalThis.process.env.__PACKAGE_VERSION__` is still flagged.

### Confining a token: `forbidTokens`

The exemption holds everywhere, but a carrier's house rule is usually "the
version define appears only in `version.ts`". `{ forbidTokens }` forbids
each entry's exact text in code; paired with an `allowRules` waiver under the
`"forbidTokens"` key, it confines the token to the named files:

```ts
SourceBoundary.scan({
  root,
  rules: ["process", { forbidTokens: ["process.env.__PACKAGE_VERSION__"] }],
  allowRules: { forbidTokens: ["version.ts"] },
});
```

A use anywhere else is an offence. Each use inside `version.ts` is reported
in `waived`, so asserting `waived` names `version.ts` proves the confinement
is live rather than vacuous. The glob matches the root-relative path, as
every `allow` and `allowRules` glob does, so `version.ts` names only the
file at the root and `**/version.ts` names one at any depth. We chose the
generic forbid-plus-waiver shape over a dedicated `{ token, onlyIn }` rule
because the waiver already reports what it exempts; a separate `onlyIn` list
would need its own non-vacuity handle. The cost is that one `"forbidTokens"`
key covers every `{ forbidTokens }` rule in a scan: two tokens with different
homes need two scans.[^source-boundary-ts]

A token matches as whole text in the `code` view. A token that starts with
an identifier character does not match inside a longer identifier, and one
that ends with one does not run into the next. Whitespace must match byte
for byte, and a token containing a string literal never matches, since
strings are blanked. A member access still matches:
`globalThis.process.env.__PACKAGE_VERSION__` contains the token.

### Allowing, forbidding and forms: `forbidImports` and `allowImports`

`{ forbidImports }` reports an import whose specifier equals an entry, is a
subpath of one, or starts with an entry's text before a trailing `*`.
`{ allowImports }` is its inverse: it reports every import whose specifier
matches no entry, matched the same way, so
`{ allowImports: ["effect", "./*"] }` lets a folder import only `effect`, its
subpaths and the files beside it (`"../*"` reaches a parent, and so out of the
folder). A relative specifier is matched as it lands: its `.` and `..`
segments are folded first, so `./../x` matches as `../x` and `"./*"` does not
admit it. The `"allowImports"` key of `allowRules` waives every such
rule.[^source-boundary-ts]

Either rule takes `forms`, the `ImportForm`s it applies to, and ignores
imports of any other form; omitted, it applies to every form. `"static"` is a
declaration (`import ... from`, a side-effect `import "x"`, `export ... from`,
`type`-only forms, and TypeScript's `import m = require("x")`); `"dynamic"` is
an `import("x")` call with a literal argument, type-position
`typeof import("x")` included; `"require"` is any other `require("x")` call.
So `{ forbidImports: ["./telemetry.js"], forms: ["static"] }` lets the module
load only through a dynamic `import()`.

A `{ forbidTokens }` entry that can never match is refused before anything
is checked, so a rule that checks nothing cannot read as green: one holding a
quote or a backtick (a token never matches inside a string, and an import
specifier is a string: forbid it with `{ forbidImports }`), one holding `//`
or `/*`, and the empty string. `check` throws a `BoundaryRuleError`
(`rule`, `entry`, `reason: "quoted" | "comment" | "empty"`) and `scan` fails
with it before reading a file. A token does match an object-literal key and a
type member, which the `"process"` rule reads as neither.

### Forbidding named imports: `forbidImportedNames`

`{ forbidImports }` forbids a whole module, and `{ forbidTokens }` forbids
text. Neither can say "this package may import `AppConfig` from
`@effected/app`, but never `App`, `AppStore` or `AppCache`", which is okfit's
engine rule: the engine stays a library and the front ends own the app layer.
`{ forbidImportedNames: { from, names } }` says it:[^source-boundary-ts]

```ts
SourceBoundary.scan({
  root,
  rules: [{ forbidImportedNames: { from: "@effected/app", names: ["App", "AppStore", "AppCache"] } }],
});
```

It reads the bindings of the static clauses whose specifier equals `from`
exactly (a subpath is another module):

| Flagged | Spared |
| --- | --- |
| a named import, aliased or not, `type`-only included, at the imported name, and a string-literal name (`import { "App" as A }`) by its value | another export of the module, or a local alias named like a forbidden name (`AppConfig as App`) |
| a named re-export, `export { App } from` | the same name from another module |
| `export * from` and `export * as ns from`, at the `*` | a side-effect import, `import "<module>"` |
| a member access on a namespace binding, `import * as app` or TypeScript's `import app = require(...)`, then `app.App` | another member of the namespace, or `App` on another object |
| a default import, only when `names` holds `"default"` | comments, strings and template text |

The `detail` is `<name> from <module>` (`*` for an `export *`), and the
`"forbidImportedNames"` key of `allowRules` waives every such rule for the
files it names. The rule sees no name taken from a dynamic `import()` or a
plain `require()` call, no string-literal name written with an escape
(`"\u0041pp"` is read as its escaped text), no computed member (`app["App"]`), no destructuring of a
namespace binding (`const { App } = app`), and no namespace passed on whole.
With no scope analysis, a local that shadows the namespace binding's name
reads as the binding.

The known misses:

- `globalThis["process"]`, because the key is a string, and
  `const { process: p } = globalThis`.
- A regex literal directly after a block-closing `}`. It reads as a division,
  so a quote or `/*` inside it can hide the code after it.
- A variable named `yield` or `await` in a sloppy-mode script, which reads as
  the keyword, so a `/` after it opens a regex. Module and strict code reserve
  both words.
- JSX text, which reads as code. `.tsx` and `.jsx` are not among the default
  extensions for this reason.
- A bare built-in under `forbidImports: ["node:*"]`: the entry matches only
  the `node:` spelling, so `import { readFile } from "fs"` passes. A test
  that means "no Node built-ins" spreads Node's own list,
  `["node:*", ...builtinModules]` from `node:module`, which also forbids npm
  packages named like a built-in (`events`, `buffer`). The subpath ships no
  built-in list of its own, because one would drift with Node releases.
  `SourceBoundary.platformFree(builtinModules)` builds that rule (plus
  `@effect/platform*`) from the caller's list.

### The console rules

`"console"` flags every reference to the global `console`.
`"console-stdout"` flags the same references except a member access to one
of the methods Node's console writes to stderr: `error`, `warn`, `trace` and
`assert`.[^source-boundary-ts] It suits a stdio server that keeps stdout for
its protocol but may log to stderr. A bare or aliased reference
(`const c = console`, `f(console)`, `console[m]`) is still flagged, because it
can reach `log`. So is `console["error"]`, since the lexer blanks the string
key. Neither rule flags core's `Console` service: `Console.Console` is a
different identifier.

The stderr list comes from Node's console documentation, which has `error`
and `trace` print to stderr, `warn` as an alias of `error`, and `log` and
`info` print to stdout. It names no stream for `assert`.[^node-console] A
probe on Node 26 settled the rest: a
`Console` built over two capturing streams sent `error`, `warn`, `trace` and a
failing `assert` to stderr. It sent `log`, `info`, `debug`, `dir`, `dirxml`,
`table`, `count`, `group`, `groupCollapsed` and `time` to stdout.

### No scope analysis

The scanner cannot tell a local binding from the global. `cli`'s logger binds
a local `console` to core's `Console` service
(`CliLogger.ts:131`),[^cli-logger-ts] and `console` flags it. The fix is an
`allowRules` waiver of `console` for that one file. `cli`'s own boundary test
proves the waiver is both needed and the only one: its scan reports no
violations, and `waived` names `CliLogger.ts` under `console` and nothing
else. The file is still held to every other rule. The same holds for every local binding
named `process`: a parameter (`(process: Handle) => process.kill()`), a
variable, a label, and an unannotated class field
(`class A { process = 1 }`) are all flagged. An annotated class field
(`process: string`) reads as a type member and is not. Code that handles
child-process objects commonly names a parameter `process`. Renaming it is
the better remedy; failing that, waive the one rule with `allowRules` rather
than exempting the file from every rule with `allow`.

### `scan` and its non-vacuity handles

`scan` walks the root with an explicit stack and visits each real directory
once, through `FileSystem.realPath`. A symlink loop therefore terminates, and
a linked directory is not read twice. `node_modules` is never entered, and
declaration files are skipped. Every path comes back relative to the root and
`/`-separated, whatever the platform's separator, and `allow` globs match
against that same form. A missing root fails the scan; it never scans
nothing.[^source-boundary-ts] The walker is shared with `ImportGraph`
(`internal/sourceWalk.ts`), so the two can never disagree about a symlink
loop, `node_modules` or what counts as a source file.[^source-walk-ts]

Two kinds of exemption exist. An `allow` glob exempts a file from every rule.
An `allowRules` glob, keyed by an `OffenceRule`, exempts a file from that one
rule and leaves it checked against every other; the `"forbidImports"` key
covers every `{ forbidImports }` rule. Both compile through the same
`GlobSet` and match the same relative path, and an uncompilable glob of
either kind fails the scan with `GlobPattern.GlobPatternError`. A file `allow` matches is
never checked, so nothing in it is waived.[^source-boundary-ts]

`roots` scans several directories instead of the whole of `root`, each
relative to `root` or absolute (every workspace member's `src`). Files keep
their path from `root` (`packages/a/src/index.ts`), so one glob can name a
file under any of them, and a file two roots reach is checked once. A missing
root fails the scan. `scan` needs `Path` beside
`FileSystem`.[^source-boundary-ts]

A `SourceScan` carries `files` (every file read), `allowed` (the files an
`allow` glob exempted), `offences`, and `waived` (every offence an
`allowRules` glob waived, sorted like `offences`). A waived offence is
reported, never dropped. `violations` is `[]` when clean. The handles exist
so a mistyped root, or a stale or over-broad exemption, cannot read as clean:

- assert `files` names a real file, or at least is non-empty;
- assert `allowed` is exactly the files you meant to exempt;
- assert `waived` is exactly what you meant to waive. A waiver that no
  longer waives anything, or waives more than intended, shows up here.
- with several roots, assert `emptyRoots` is `[]`. `roots` lists every
  directory walked as a `ScannedRoot` (`root`, `fileCount`), and
  `emptyRoots` names the ones that held no source file, so a root naming an
  empty directory cannot pass vacuously.

### `verifyFixtures`: the consumer's positive control

`SourceBoundary.fixtures` ships positive and negative controls for every rule
kind, including every lexer ambiguity that once hid a real read.
`verifyFixtures()` returns the names of the ones the scanner now gets wrong.
Assert it is `[]` beside your own scan: it proves the scanner you are trusting
still flags what it must and spares what it must.

```ts
import { SourceBoundary } from "@effected/workspaces/testing";

const offences = SourceBoundary.check("src/a.ts", "const { env } = process;", ["process"]);
console.log(offences.map((offence) => offence.label), SourceBoundary.verifyFixtures());
// => [ 'src/a.ts:1:17 process process' ] []
```

## ImportGraph

Two guards consumers want are properties of the import graph rather than of
one file, so no per-file rule can express them. `ImportGraph` answers both
over the same lexer `SourceBoundary` uses, so a specifier in a comment, a
string, template text or a regex body is never an
import.[^import-graph-ts]

### Reachability and the directory-rule hole

"Nothing reachable from entry X imports Y". A directory rule ("only files
under `src/ink/` may import ink") approximates it, but a refactor that adds a
new static path from the root entry into the allowed directory still passes:
the rule checks where an import sits, not what reaches it.
`ImportGraph.reachability` walks the real edges: breadth-first from `entries`
through relative imports, reporting every forbidden specifier a reached file
imports with the chain that reached it. The matching is `forbidImports`'
own — exact, subpath, trailing `*`, relative specifiers folded — because the walk runs
`SourceBoundary.check` on each file: one matcher, not a copy.

The walk visits each file once through its `realPath`, so a symlink loop
terminates and a diamond reports one chain, the shortest. It is conservative
in the safe direction: it follows every literal specifier, type-only imports
included, so a forbidden import only a type reaches is still reported.

Non-vacuity handles, in the house shape:

- `files`: every file the walk reached. Assert it is non-empty.
- `unresolved`: every relative specifier no candidate resolved, one per
  file-and-specifier pair. The graph behind an unresolved link is unproven,
  so assert it is empty or exactly the generated files you expect; it is
  never dropped silently.
- Typed failure rather than an empty success: an entry that resolves to no
  file fails `EntryNotFoundError`, and an empty entry list fails
  `NoEntriesError`.

A relative specifier resolves as itself, as its stem under each extension
(`.js` → `.ts`) and as each extension's index (a directory import);
declaration files are never a candidate.

A bare specifier is checked against `forbid` but never walked into by
default. `followPackage` is the extension point for workspace-package
traversal: called with each bare specifier, it answers the file to continue
from (relative to the root or absolute, resolved like an entry) or
`undefined` to stop there. A stale mapping lands in `unresolved`, not in a
silent hole.

### The reachable closure

The same walk answers a dependency-closure check, "does the root entry reach
`yaml`?" or "which peers does this subpath need?" (#1723). `specifiers` is
every non-relative specifier a reached file imports (`effect/Schema`,
`node:fs`, `#internal`), as written, once each, sorted; the `packages` getter
folds them to the package names they spell (`effect`, `@org/pkg`), leaving
out `node:`, URL-scheme, `#` and absolute specifiers. Both are conservative
like the walk, so a type-only import counts; with `followPackage`, the
followed specifier is listed and so is everything the files it led to
import. Pass `forbid: []` when the closure is the only question. The
workspace's own entry tests ask the run-time form of it through
`@effected/testing`'s `ModuleGraph`, whose walk can drop type-only edges
(`typeImports: false`).

### Undeclared imports and what hoisting hides

A runtime import of a package the manifest never declared resolves fine
inside the workspace — hoisting provides it — and only a packed install
catches that today, far too slow for the edit loop. `ImportGraph.undeclared`
is the cheap static form: for each discovered package, every literal
specifier in its runtime sources is checked against the package's own
`dependencies`, `peerDependencies` and `optionalDependencies`. A
`devDependency` never declares: an import of one from a runtime source is
exactly the bug. An `optionalDependency` does declare: npm and pnpm install
one by default, so a packed install resolves the import. Each report names
the package, the file and the specifier.

What is never flagged:

- a relative or absolute specifier, or a `#` subpath import: not a package
  import;
- a `node:` specifier: always a built-in;
- a bare built-in on the caller's `builtins` list. No list ships with the
  subpath, because one would drift with Node releases: spread
  `builtinModules` from `node:module` in the test file, the same convention
  `forbidImports: ["node:*", ...builtinModules]` uses;
- a package's own name: a self-reference through `exports` is declared by
  definition;
- a type-only import (`import type { X } from`, `export type * from`): the
  compiler erases it. An `import { type X } from` is NOT type-only — the
  statement still loads at runtime;
- an `import()` in a type position (`typeof import("x")`, an annotation
  `v: import("x").T`, a type alias right-hand side, a generic argument or
  bound, an interface heritage, a type-literal or class member annotation, a
  parameter or return annotation): the compiler erases that too. The
  judgment is lexical but resolves the construct enclosing the call, not the
  one token before it — a `:` is read as an annotation or as an
  object-literal or ternary separator, an `=` as an alias or an initializer,
  an `=>` as a function type's return or an arrow body — so a runtime
  `import("x")` in a typed initializer, an object literal, a ternary branch
  or a call argument is still reported. The scan errs toward runtime: a shape
  it cannot place is reported, never skipped. Two documented misreads skip
  instead, both vanishingly rare: a semicolon-free expression statement
  directly after a type alias that does not begin with an identifier, and a
  parenthesized true branch after a bare identifier at statement start
  (`a ? (b) : import("x")`), which reads as an optional method signature.
  `PackedInstall` remains the runtime proof. One `import type from "x"` is
  NOT type-only: TypeScript reads it as a runtime default import of a binding
  named `type`, and only `import type from from "x"` makes `type` the keyword.

`include` globs (default `src/**`, matched against the package-relative
path) name the runtime sources. Each package is walked from each glob's
static prefix, so the default never walks a build output or a test directory
at all, and test files importing devDependencies are out of scope by design:
the check compares against the runtime fields. A file under two discovered
packages belongs to its innermost one: a root-wide glob like `["**/*.ts"]`
walks the whole repository, but a nested package's files are checked only
against that package's manifest, and each file is listed once.

### Static-only

Both checks read literal specifiers: static imports, re-exports, and
`import()`/`require()` whose argument is one string literal. A computed
specifier (`import("./ui/" + name)`) is invisible. There is no
dynamic-import guarantee, and `PackedInstall` remains the proof of what
actually resolves at runtime.

```ts
import { builtinModules } from "node:module";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Workspaces } from "@effected/workspaces";
import { ImportGraph } from "@effected/workspaces/testing";
import { Effect, Layer } from "effect";

// Nothing reachable from the root entry may load ink or react.
const walk = yield* ImportGraph.reachability({
  root: "/repo/packages/ui/src",
  entries: ["index.ts"],
  forbid: ["ink", "react"],
});
assert.isNotEmpty(walk.files);
assert.deepStrictEqual(walk.unresolved, []);
assert.deepStrictEqual(walk.violations, []);

// Every runtime import is declared.
const declared = yield* ImportGraph.undeclared({ builtins: builtinModules }).pipe(
  Effect.provide(Workspaces.layer({ cwd: "/repo" }).pipe(Layer.provideMerge(NodeServices.layer))),
);
assert.isNotEmpty(declared.files);
assert.deepStrictEqual(declared.violations, []);
```

## WorkspaceLayering

### Offence reasons

`layers` is top-down: an edge may point only from a layer to one below it, or
into `tooling`.[^layer-policy-ts] Each offending edge carries one of five
reasons:[^workspace-layering-ts]

| Reason | The edge |
| --- | --- |
| `upward` | points into a higher layer |
| `sameLayer` | stays inside one layer |
| `toolingReachesLayer` | leaves a `tooling` package for a layer |
| `intoUnconstrained` | points into a package an `unconstrained` glob matches |
| `intoUnclassified` | points into a package the policy does not classify |

An edge *from* an unconstrained or unclassified package is skipped, because
that package has no place to check it against. It is never dropped silently,
though: an unclassified package is still reported in `unclassified`, and an
edge *into* either kind is an offender. A policy cannot fence a package off
from its dependents by leaving it out.

`LayeringReport.violations` also reports duplicates, a cycle, a declared name
the workspace lacks, a missing `requiredEdges` entry, and an `edgeCount` of 0
as a vacuous check.

### Strict decoding

`LayerPolicy.decode` and `load` reject every key the policy does not model,
and the `decode` error's message names each one.[^layer-policy-ts] A typo on
an optional key would otherwise be dropped in silence: `requiredEdge`
(singular) would remove the non-vacuity guard and leave the report green,
and `feilds` would widen the check to all four fields. `$schema` is always
accepted. A policy file that carries keys of its own, such as systems'
`harness`, names them in `allowKeys`
(`LayerPolicy.load(path, { allowKeys: ["harness"] })`), and those keys are
dropped before decoding.

### What a policy cannot express

Layers forbid only upward and same-layer edges. A policy cannot forbid one
particular downward edge. In this repository `cli` sits above `engine`, so a
manifest edge `cli -> engine` passes layering even though the front-end
design keeps `cli` off `engine`.[^layers-json] Only `cli`'s own source scan
guards that edge, through its `forbidImports`, and only for an import under
`src/`. A `forbiddenEdges` key would close the gap and does not exist yet.

### Edges by name, one per field

`DependencyGraph` merges all four dependency fields into one adjacency
(`DependencyGraph.ts:108-114`),[^dependency-graph-ts] so it cannot answer
"which field declared this edge". `WorkspaceLayering.edgesOf` recomputes one
`LayerEdge` per declaring field, and `check` reads only the policy's `fields`.
That is why `check` takes a `LayeringGraph` of names and edges rather than a
list of packages.

An edge exists wherever a dependency's **name** is a workspace package,
whatever its specifier. Counting only `workspace:` specifiers, as the systems
repo did, misses npm and yarn ranges and pnpm's `linkWorkspacePackages`.

### A devDependency-only cycle and the `fields` choice

A cycle closed only by a devDependency is reported when `devDependencies` is
among the policy's `fields`, and is invisible when it is not. Pick `fields`
for what the layers mean. This repository checks runtime fields only,
because test-only devDependencies may point up
([the runtime-edge decision](../decisions/kit-layering-checks-runtime-edges.md)),
and it pins acyclicity across all four fields with a separate
`DependencyGraph.hasCycle` assertion.

### The root package must be classified

`WorkspaceDiscovery` always returns the root package, with `relativePath`
`"."`. A policy that forgets it reports it in `unclassified`. Classify it,
usually with an `unconstrained` glob.

Every policy entry matches a package's `name`, never its
`relativePath`.[^workspace-layering-ts] `layers` and `tooling` list exact names,
and `unconstrained` globs match names. A private root named `okfit` at
`relativePath` `"."` is classified by `"okfit"`, and an entry of `"."` or
`"packages/*"` classifies nothing. `__test__/WorkspaceLayering.test.ts` pins
both halves.

### The worked example

This repository's own policy is `lib/configs/layers.json`.[^layers-json] It
has five layers, `@effected/pnpm-plugin-effected` as tooling, and the root, the
docs site, the scratchpad and the two plugin tracking packages as
unconstrained. It checks `dependencies`, `peerDependencies` and
`optionalDependencies`, and it requires four edges that must stay present,
such as `@effected/mcp-kit -> @effected/kit`. `cli`, `mcp` and `workspaces`
share one layer, so any runtime edge between them is a `sameLayer` offence.
`__test__/integration/layering.int.test.ts` checks the real workspace against
it.

The pure `check` needs no filesystem, so positive controls are plain values:

```ts
import { LayerEdge, LayerPolicy, WorkspaceLayering } from "@effected/workspaces/testing";

const policy = LayerPolicy.make({ layers: [["app"], ["lib"]], tooling: [], unconstrained: ["root"] });
const report = WorkspaceLayering.check(
  {
    names: ["root", "app", "lib"],
    edges: [
      LayerEdge.make({ from: "app", to: "lib", field: "dependencies" }),
      LayerEdge.make({ from: "lib", to: "app", field: "peerDependencies" }),
    ],
  },
  policy,
);
console.log(report.violations);
// => [ 'upward: lib -> app (peerDependencies)', 'dependency cycle among: app, lib' ]
```

## PackedInstall

### The per-manager traps

`PackedInstall.run` packs the carrier and its closure into a scoped,
realpath'd scratch directory, then installs it into a fresh consumer per
available manager. Each row below is a trap a consumer repository hit by
hand-rolling this check; the pure half lives in
`internal/packedInstallPlan.ts`.[^packed-install-plan-ts]

| Trap | What `PackedInstall` does | Found in |
| --- | --- | --- |
| The parent run's `npm_*`, `CI` and `INIT_CWD` leak into the child manager | `scrubEnv` strips them, plus `pnpm_config_*`, `PNPM_SCRIPT_SRC_DIR`, `PNPM_PACKAGE_NAME` and `YARN_*` | vitest-agent[^vitest-agent-packed-install] (lines 139-147) |
| `NODE_V8_COVERAGE` makes a spawned manager race vitest's coverage files | `scrubEnv` strips it | systems[^systems-helpers] (lines 8-15) |
| A workspace `nodeOptions` (`--import=tsx`) reaches every spawn as `NODE_OPTIONS` and the scratch consumer cannot resolve it | `scrubEnv` strips `NODE_OPTIONS` (the `npm_config_`/`pnpm_config_node_options` spellings fall to the prefix strip); `RunBinOptions.env` layers after the scrub for a bin that needs one | effected#1300 |
| pnpm 10+ reads overrides only from `pnpm-workspace.yaml`, and pnpm 11 ignores `package.json#pnpm` | pnpm consumers get a settings-only `pnpm-workspace.yaml` | vitest-agent (lines 221-234), systems[^systems-packed-install] (lines 123-152) |
| Yarn Berry defaults to Plug'n'Play and never writes `node_modules/.bin` | Berry consumers get a `.yarnrc.yml` with `nodeLinker: node-modules` and scripts off | vitest-agent (lines 237-256) |
| macOS `/var` is a symlink to `/private/var`, so `file:` specs and the install cwd disagree | the scratch directory is realpath'd | systems (lines 70-73) |
| Outside the repo, corepack falls back to whatever it cached last | `packageManager` is pinned to the probed `<pm>@<version>` | systems (lines 139-142) |
| pnpm 12 fails an install that ignored a dependency build script | pnpm installs with `--config.ignore-scripts=true` | systems (lines 56-68) |
| A repo's `packageManager` pin makes corepack refuse any other manager inside it | each manager is probed with `--version` from the scratch directory | vitest-agent (lines 119-128) |
| pnpm 12 only **warns** on a mismatched `packageManager` pin; it neither refuses nor switches | `PackedInstall` does not check this. To prove no switch happened, assert in your own test that `<pm> --version` run inside the consumer equals `consumer.managerVersion` | this package's e2e, which makes that assertion[^packed-install-e2e] |
| npm fails `EOVERRIDE` when a direct dependency's spec differs from its override | a `consumerDependencies` entry naming a packed package is written as the same `file:` spec the override uses | this package's final review (npm 11.19.1), pinned by the e2e's S1 case under every manager |
| Yarn Berry's `npmMinimalAgeGate` quarantines any version under a day old, so a consumer of a just-released package fails `YN0016`; the caller cannot lower it, since `scrubEnv` drops `YARN_*` | Berry 4.10+ consumers get `npmMinimalAgeGate: 0`. Berry 2.x-4.9 do not, because an unknown `.yarnrc.yml` key fails every command and 4.9.4 does not know it | systems, the yarn-age-gate dogfood loop (Yarn 4.18.1) |
| pnpm 11 and 12 gate fresh versions by default but non-strictly: the install passes, appends `minimumReleaseAgeExclude:` to the consumer's `pnpm-workspace.yaml`, and may resolve a range to an older, mature match | pnpm consumers' `pnpm-workspace.yaml` starts with `minimumReleaseAge: 0` | same loop, probed on pnpm 11.28.2 and 12.6.0 |
| A `pnprServer` in pnpm's global `config.yaml` resolves on the server, which cannot read the consumer's local tarballs (`pnpr request failed`); pnpm 12 cannot unset it from a project or the command line (an empty `--config.pnpr-server=` and `pnprServer: null` both leave it set) | when the global `config.yaml` sets `pnprServer`, the pnpm install runs with `XDG_CONFIG_HOME` at a scratch copy of pnpm's global config directory (`pnpm config get globalconfig`, copied from its real path), the same files with `pnprServer` removed; the copied `config.yaml` is unlinked before the write, so a symlinked one is never written through. With no `pnprServer` the install keeps the caller's `XDG_CONFIG_HOME` | effected#1381, mirrored from systems#808; pinned by the e2e under a dead `pnprServer` (pnpm 12.22.0) |

User-level configuration is inherited by design. `HOME` stays, so each
manager still reads the user's registry, auth and proxy settings, as a real
install on that machine would. The one exception is pnpm's `pnprServer`, which
the pnpm install reads from a scratch copy of the global config directory
without that key (the table above); `consumer.env` and the bins keep the
caller's own `XDG_CONFIG_HOME`.

### Closure, pack source and requirements

`closure: "auto"` is the carrier's transitive **runtime** workspace
dependencies: `dependencies`, `optionalDependencies` and `peerDependencies`,
never `devDependencies`.[^packed-install-plan-ts]

`packFrom` defaults to `{ directory: "dist/prod/npm/pkg" }`, which `npm pack`s
the effected bundler's prod output: the same file list a release
publishes. `"source"` runs `pnpm pack` in the package directory instead. That
packs whatever `publishConfig.directory` names, and a package on the effected
bundler names none, so it packs the source tree rather than the build; it needs a workspace that has been
`pnpm install`ed, or the pack fails `PackFailed` naming the missing
install.[^packed-install-ts] A packed manifest whose runtime maps still carry a
`workspace:`, `catalog:`, `link:` or relative `file:` specifier fails
`UnresolvedProtocol` before any install, naming each one; no consumer
outside the workspace could resolve them.[^packed-install-plan-ts] Why the default is the prod directory is
[the pack-source decision](../decisions/packed-install-pack-source.md).

A requested manager that does not answer `--version` lands in `unavailable`.
Under `require: "any"`, the default, one available manager is enough; under
`require: "all"`, any unavailable one fails `ManagerUnavailable`. No manager
at all fails `NoManagerAvailable`, never an empty success. Assert
`consumers.length > 0` in any case.

Declare every package the consumer's own code imports through
`consumerDependencies`. pnpm's isolated layout links only a project's
declared dependencies at its top level, so a peer reached only through the
carrier resolves inside the carrier but fails `ERR_MODULE_NOT_FOUND` from the
consumer root, while npm and bun hoist it and pass.

An entry naming a packed package, the carrier or a closure member, is
written as that package's `file:` tarball whatever spec the caller passes,
so any range will do. The tarball always wins, for two reasons. npm fails an
install whose direct spec differs from its override with `EOVERRIDE`, and
accepts an identical one. And a caller's range must never silently replace
the tarball the run exists to prove.[^packed-install-plan-ts]

An install that outlives `installTimeout` (four minutes by default) fails
`InstallFailed` with a message naming the manager and the ceiling, distinct
from a manager that could not spawn at all. The installs run one after
another, so a test's outer `Effect.timeout` must cover the number of
managers times `installTimeout`, plus the pack and whatever the test runs
afterwards. A tighter guard fires first, as a `TimeoutError` that names no
manager. `PackedInstall.timeoutBudget({ managers, installTimeout, packages,
perConsumer })` returns that sum as a `Duration`. It adds each manager's probe
(30 seconds), install and `perConsumer` (one minute by default: one `runBin`
at its default ceiling; `"0 seconds"` for a test that only installs), each
package's pack (`packTimeout`,
two minutes by default; a pack past it fails `PackFailed` naming the package
and the ceiling) and manifest read (30 seconds), 30 seconds for the untimed
steps, and one minute for cleanup: removing the scratch root when the scope
closes, and killing a child after its ceiling interrupts it. It reads the
same constants the run does, so the two cannot drift. `packages` is a count
or the names `PackedInstall.closure(carrier, options?)` returns: the packages
the run will pack, in order, computed without packing by the same planner the
run calls, so they equal `Object.keys(result.tarballs)`. It takes the run's
own options object, and fails as the run would before packing.
`PackedInstall.timeoutBudgetFor(runOptions, { perConsumer? })` plans with
`closure` and budgets with `managers`, `installTimeout` and `packTimeout` from
the same object, in one Effect. A vitest test's timeout is fixed when it is
declared, so a consumer awaits either at module evaluation, gated on its
prod build existing.[^packed-install-ts]

### Preflight: a missing prod build is a decision, not an error

`PackedInstall.run` packs `dist/prod/npm/pkg` by default, and a test job that
never built has none of it: the run fails `PackSourceMissing`.
`PackedInstall.preflight({ carrier, closure?, overrides?, workspaceOverrides?,
packFrom? })` answers first, from the run's own planner, with
`{ ready, missing }`: `missing` is the absolute `package.json` paths under
`packFrom` that do not exist, in pack order (closure members only: an override
is validated by the planner itself). `packFrom: "source"` checks nothing
(`pnpm pack` builds none of its own), so it is always ready. It needs
`WorkspaceDiscovery | FileSystem | Path` and fails as `closure` does, plus `Io`.

`PackedInstall.gate(preflight)` is the decision over that answer, an
`Effect<PackedInstallGate>`: ready is `"run"`; missing is `"skip"` off CI and
`"fail"` under CI, with a `message` naming every missing path and the prod
build to run. `CI` is read through `Config` (so the ambient `ConfigProvider`
decides, and a test stubs it) and counts as set when present and not `""`,
`"0"` or `"false"` (case-insensitive); an unreadable `CI` counts as unset.
Nothing reads `process`. The suite wires the decision with `describe.runIf`: one block for
`"run"`, one whose single test `assert.fail(gate.message)`s for `"fail"`. There
is deliberately **no vitest-facing wrapper** in the package: a `packedDescribe`
would make `vitest` a dependency of a subpath that today needs none, for two
lines of consumer code, and the recipe in the `effect-cli-and-mcp` skill's
`carrier-verification.md` page carries them. The reason the gate exists: a plain
skip gate silently skips in a PR job that never ran the prod build, which is
how okfit's first version would have gone green having proven nothing.

### Overrides: packages from outside the workspace

A closure member can depend on a package version the registry does not have
yet, typically a sibling checkout's unreleased build that the workspace itself
links through a dogfood `pnpm-workspace.yaml` override. The scratch consumers
would resolve it from the registry and miss the new surface. `overrides` maps
a package name to a publish-ready package directory, which is `npm pack`ed,
or to a `.tgz`, which is used as it is; a relative path resolves against the
workspace root. `workspaceOverrides: true` also takes every bare-name
`"<name>": "file:<path>"` entry of the root `pnpm-workspace.yaml`'s
`overrides:` (the plain map, or pnpm 12's `{ rules, unused }` section), and an explicit `overrides` entry wins over one read there.
Each supplied package joins `result.tarballs` after the closure, sorted by
name, and every consumer steers it to its tarball through the same override
field as the closure, so the closure's transitive references install it
whatever range they ask for. An override naming the carrier or a closure
member (the workspace copy is what the run proves), a path that is neither a
package directory nor a `.tgz`, a tarball whose manifest carries another name,
or an unreadable or non-YAML `pnpm-workspace.yaml` fails `InvalidOverride`.
The e2e proves it under every available manager against a package no
registry has, with a control that fails the same install without the
override.[^packed-install-e2e]

### POSIX only

`.bin` entries are shell shims or symlinks, and the tarball's manifest is
read with `tar -xzOf`. A `Path` whose separator is not `/` fails
`UnsupportedPlatform` before anything spawns.

### Why neither `PackagePublish.pack` nor `PackageTarball`

`PackagePublish.pack` writes its tarball into the package directory
(`PackagePublish.ts:480`) with no `--pack-destination`, so it would drop a
`.tgz` into `dist/prod/npm/pkg` that a later pack ships inside itself. It
also needs `Digest` and `LocalExec` in `R` for a SHA-256 this check does not
use.[^package-publish-ts] `PackageTarball.extract` fetches a *published*
version over `HttpClient`, not a local tarball.[^package-tarball-ts]
`PackedInstall` runs `npm pack` or `pnpm pack` through `Run` into an empty
per-package destination and takes the one `.tgz` it finds, which also
sidesteps npm 12's keyed-by-name `--json` shape.

### Composing `McpProbe`

`PackedInstall` asserts that each bin exists and is executable, not what it
does. Run each bin from the test, inside the same scope.
`InstalledConsumer.runBin(name, args, options?)` spawns it from the consumer
directory and returns `{ stdout, stderr, exitCode }`; a
non-zero exit is a result. A spawn failure, an expired ceiling (one minute by
default) or flooded output fails `BinFailed`. The environment is the one the
install ran under, which the consumer carries as a redacted `env` field so
printing it never prints a token. `options.env` is layered over it after the
scrub, with an `undefined` value removing a variable, so a caller's explicit
entry wins: `CI: "true"` runs a bin as if under CI. A
consumer's test therefore needs no direct `@effected/commands` dependency to
run a bin.[^packed-install-ts]

`RunBinOptions.stdin` (shared by `runBin` and `runCarrierBin`) is what the bin
reads: a string (UTF-8), bytes or a `Stream<Uint8Array, PlatformError>`, written
and then closed, matching core's `ChildProcess` `stdin` and `CliTest.run`'s
text option. **Omitted or `""` the bin's stdin is the null device**
(`"ignore"`): it reads end of input at once, never an open pipe, so a bin that
reads stdin exits rather than hanging until the ceiling. That is the
behaviour `runBin` already had; the option only adds input. Empty bytes or an
empty stream are sent as given. A conversation that must interleave with the
bin's output (an LSP session, `McpProbe`) is driven through `command` /
`carrierCommand`, which leave stdin open. The e2e
(`__test__/e2e/RunBinStdin.e2e.test.ts`) spawns a real echoing bin to pin all
of it. A transport probe for an LSP is not part of this package: a separate
`@effected/lsp` ships it.

`PackedInstallResult.scratch` is the realpath'd scratch root, so per-run
state such as `XDG_DATA_HOME` can live inside it and be removed with it
rather than in a second temporary directory.

For an MCP bin, `McpProbe.initialize` from `@effected/mcp-kit/testing` is the
proof. `InstalledConsumer.command(name, args?, options?)` returns the
`ChildProcess` command `runBin` builds, with the same environment layering and
scrub, and leaves stdin as the spawner's default pipe so the probe can write
to it; `runBin` spawns that command with `options.stdin`, or the null device
when omitted. There is no runtime
edge between `workspaces` and `mcp`: the consumer's test passes one to the
other. The scratch directory is removed when the scope closes.

By default only the carrier may declare its bins; carrier-only bins are
recommended and shared bins a supported alternative
([the carrier-only bins decision](../decisions/carrier-only-declares-bins.md)).
Under a flat npm, Yarn or bun layout, a hoisted bin of the same name from
another package can take the carrier's `.bin` slot, and running it cannot tell
which one ran. npm 11 and bun 1.4 were observed to link the package whose name
sorts first; the e2e pins that with a `cli` front end beating a `plugin`
carrier, and the same pair named the other way round let the carrier win.
Yarn 1.22 and 4.18 (the `node-modules` linker) kept the carrier's bin, the
consumer's direct dependency, and the e2e asserts that wherever yarn is on
`PATH`.[^packed-install-e2e]
The run therefore fails `BinConflict`, before any install, when
a packed package other than the carrier (a closure member or an override)
declares one of the carrier's bin names, read from the packed manifests it
already inspects: a `bin` object's keys, or for a `bin` string the unscoped
package name. It compares packed packages only: `directories.bin` is not
read, and a dependency installed from the registry that declares the same
bin name goes undetected. `allowSharedBins: true` skips the check for a
carrier whose front ends share its bin names on purpose, because they are
also installed on their own; its cost is provenance under flat layouts. The
expected bins are still verified present and executable, but `runBin` may run
a front end's. `InstalledConsumer.runCarrierBin(name, args?, options?)` runs
the carrier's own bin regardless: it reads `node_modules/<carrier>/package.json`
(the consumer's `carrier` field, which `run` sets), takes `name` from its
`bin` map, and runs that file with `node` under `runBin`'s environment,
with `options.stdin` (the null device when omitted). Through `node` it assumes a Node script, drops any flags in
the shim's shebang, and bypasses the executable bit, so it proves the
carrier's shim runs, not that it is executable. `carrierCommand` returns the same command with stdin open for
`McpProbe`. A consumer with no carrier, a carrier not installed or not
declaring the bin, or a declared file that is missing fails `MissingBin`;
an unreadable or non-JSON manifest fails `Io`.[^packed-install-ts]

`InstalledConsumer.binProvenance(name)` answers that for the
managers that write `.bin` entries as symlinks: npm, bun, and Yarn under the
`node-modules` linker the run configures. It reads the link, realpaths the
target, and walks up to the nearest `package.json` with a string `name`,
staying inside the consumer directory; a nameless nested manifest such as a
`dist/package.json` carrying only `type` is passed over. It returns
`{ package, target }`.[^packed-install-ts]

pnpm writes `.bin` entries as shell shims, and `binProvenance` returns
`undefined` for them rather than parsing a script. We declined shim parsing:
pnpm's isolated layout links only the consumer's direct dependencies at the
top level, so the shadowing it would detect needs a direct dependency there.
`undefined` means only that: the entry exists and is not a symlink. Node
reports "not a link" from `readLink` as `EINVAL`, which its platform layer tags
`Unknown` with the errno on the cause, and `@effected/memfs` raises the same
shape. Only that means a shim; any other `readLink` failure, such as
`EACCES`, `BadResource` or an `Unknown` with another errno, fails `Io`. An entry that does not exist, or a link whose target
does not, fails `MissingBin`, consistent with the run's own bin check. A
link into no named package inside the consumer fails `UnownedBin` naming the
target, and the walk's bound is the consumer directory realpath'd first, so a
`/var` alias of `/private/var` or a trailing slash cannot move it. A manifest
that is valid JSON but not an object is passed over like a nameless one. The e2e asserts the carrier
under npm and bun, and `undefined` under pnpm, against real installs.[^packed-install-e2e]

[^testing-ts]: `packages/workspaces/src/testing.ts` — the entry point and its
    `@packageDocumentation` block.
[^source-boundary-ts]: `packages/workspaces/src/SourceBoundary.ts` — the
    rules, the exemption, the documented misses and `scan`.
[^source-text-ts]: `packages/workspaces/src/internal/sourceText.ts` —
    `LexedSource` and `lex`.
[^source-walk-ts]: `packages/workspaces/src/internal/sourceWalk.ts` —
    the shared source-tree walker.
[^import-graph-ts]: `packages/workspaces/src/ImportGraph.ts` — the
    reachability walk, the undeclared-import check and their resolution
    rules.
[^cli-logger-ts]: `packages/cli-kit/src/CliLogger.ts:131` — the local `console`
    binding.
[^node-console]: <https://nodejs.org/api/console.html> — the global
    console's methods and the streams they write to.
[^layer-policy-ts]: `packages/workspaces/src/LayerPolicy.ts` — the policy
    schema and its field semantics.
[^workspace-layering-ts]: `packages/workspaces/src/WorkspaceLayering.ts` —
    the offence rule, `edgesOf` and `check`.
[^dependency-graph-ts]: `packages/workspaces/src/DependencyGraph.ts:108-114`
    — the merged adjacency.
[^layers-json]: `lib/configs/layers.json` — this repository's layer policy.
[^packed-install-plan-ts]: `packages/workspaces/src/internal/packedInstallPlan.ts`
    — `scrubEnv`, `closureOf`, `consumerFiles`, `installArgs`,
    `readPackedManifest`, `binConflict` and `fileOverridesOf`.
[^packed-install-ts]: `packages/workspaces/src/PackedInstall.ts` — `PackSource`,
    `run`, `closure` and the shared planner behind both.
[^package-publish-ts]: `packages/npm/src/PackagePublish.ts:480,697-700` — the
    pack destination and the service requirements.
[^package-tarball-ts]: `packages/npm/src/PackageTarball.ts:104,120` — the
    registry fetch.
[^vitest-agent-packed-install]: vitest-agent,
    `packages/plugin/__test__/bins-packed-install.e2e.test.ts`.
[^systems-packed-install]: systems,
    `e2e/silk/__test__/e2e/packed-install.e2e.test.ts`.
[^systems-helpers]: systems, `e2e/silk/__test__/e2e/helpers.ts`.
[^packed-install-e2e]: `packages/workspaces/__test__/e2e/PackedInstall.e2e.test.ts`
    — the pnpm pin mutation: a pin of 12.6.0 under a running 12.5.1 installed
    without switching.
