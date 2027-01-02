---
type: Runbook
title: Convert a package to one namespace per module
description: The ordered procedure for moving one packages/X library to the module shape, from the name table and the surface test through the importer codemod, the generated indexes, the budgets, the upgrade-ledger entry and the built-package tests.
status: stable
tags:
  - architecture
  - dx
sources:
  - id: module-shape
    resource: ../conventions/module-shape.md
  - id: pilot
    resource: ../measurements/files-pilot-conversion.md
  - id: built-package-test
    resource: ../../packages/files/__test__/integration/built-package.int.test.ts
  - id: test-builds
    resource: ../../lib/scripts/test-builds.ts
  - id: budget-schema
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budget-test
    resource: ../../__test__/bundle-budgets.test.ts
  - id: span-scanner
    resource: ../../lib/scripts/span-index.ts
  - id: wave
    resource: ../measurements/foundation-wave-conversion.md
  - id: leaf-wave
    resource: ../measurements/leaf-wave-conversion.md
  - id: format-wave
    resource: ../measurements/format-wave-conversion.md
  - id: small-leaves
    resource: ../measurements/small-leaves-conversion.md
  - id: markdown
    resource: ../measurements/markdown-conversion.md
  - id: second-leaves
    resource: ../measurements/second-leaves-conversion.md
  - id: walker-wave
    resource: ../measurements/walker-commands-schemastore-conversion.md
  - id: github-wave
    resource: ../measurements/github-conversion.md
  - id: oauth-wave
    resource: ../measurements/oauth-conversion.md
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T19:52:28Z
x-okfit-integrity:
  generated:
    body: 2889aba4db3d8316
---

# Convert a package to one namespace per module

## Trigger

A package is next in a conversion wave. It follows [the module shape](../conventions/module-shape.md) and [the naming ruleset](../conventions/naming-ruleset.md) once its manifest declares `"./*"`.[^module-shape] A package that is to be folded into another is merged first, by [merge a package into another](merge-a-package.md), and the survivor is then converted by this procedure.

## Steps

Run every command from the repository root. `<pkg>` is the directory name under `packages/`. A conversion writes no changeset: the migration's changesets are written once, at the end of the whole migration. A conversion renames and moves. A changed function body, message or default is a defect, except for the changes steps 2 and 3 name. Every commit leaves the package compiling and its tests passing.

1. Read the package and list what is in it. Nothing is edited in this step. Read `packages/<pkg>/CLAUDE.md`, `okf/modules/<pkg>.md` and the source, then write down:

   - the modules, and every lowercase entry in `exports`, special entries (`./node`, `./bun`, `./testing`) apart from the others;
   - every class and part that `src/internal/` constructs, found by reading `src/internal/` for `new` and for each import from outside it. Go by what is constructed, not by the file's name: an error file need not be called `<Concept>Error.ts`;
   - the modules that reach an optional peer or a heavy dependency;
   - the importers: `git grep -nE '"@effected/<pkg>("|/)' -- packages plugin/skills __test__ lib scratchpad`. A manifest, a layer list or a build list that holds the name as a string is a hit and not an importer. A package with no importer is ordinary; step 9 says what that changes;
   - the tests that hold the specifier as a string, such as one that asserts an import graph, and each `vi.mock` or `vi.spyOn` of the package, which step 6 changes;
   - each dependent whose index re-exports a name of the package;
   - the package's entries in `lib/configs/bundle-budgets.json`, and every export of the package that `__test__/bundle-budgets.test.ts` names. When it has either, step 8 is part of the conversion's commit;
   - the size today of the member step 8 will budget, by `pnpm bundle:budgets` when it has an entry, and by calling `measure` of `lib/scripts/bundle-budgets.ts` when it has none. Measure now: once the build tool imports the converted package, this checkout can no longer build the old one. `measure` also takes the root of another checkout that holds an old build;
   - the span count that `pnpm spans:check` prints, to compare in step 7. The package's own spans are the rows of the first table of its generated page, `plugin/skills/effected-packages/references/spans/<pkg>.md`. A search of that page for `effected.` counts the attribute keys below the table too: `lsp` has five spans and `env` two;
   - each file directly in `src/` that is neither an entry nor a module a consumer imports. Under `"./*"` a file there named in PascalCase is published, and a file named otherwise is neither a module nor an internal part. Move it under `src/internal/` in a commit of its own before the conversion, as `shell` did with its alias table and its `materialize.ts`;
   - each file that declares two services. It becomes one module for each ([step 6](#steps)).

   A count that a plan or a brief states is not evidence. Take the number of converted packages from the `module-index` gate, and the span and importer counts from the source.

   Expected: a list of files.

2. Write the table of names: every public name, its new name and the rule that gives it. Read every table of [the naming ruleset](../conventions/naming-ruleset.md), with [the new names](../conventions/naming-ruleset.md#new-names-for-each-retired-name) and [the modules that collide with an Effect root name](../conventions/naming-ruleset.md#modules-that-collide-with-an-effect-root-name). The ruleset outranks a plan or a brief that gives a different name: use the ruleset's and report the difference. Check these by hand, because no gate does:

   - `Options` alone is for the options of the module's one main operation. A named operation takes `<Operation>Options`. The variants of one operation, such as `parse` and `parseResult`, count as one. A type that several operations take is `Options` when it configures the main operation and the others accept the same bag, as `GlobPattern.Options` does, and otherwise `<Operation>Options` after the operation that defines it: `Range.ParseOptions` in `semver`, which `writtenSets` takes too. It never carries the module's prefix.
   - An error class lives in the module that raises it, and is reached through that module. When one module raises the classes of an error-only module, fold them into it and drop the error module (`s3`, `images`). When several modules raise a class, it stays where it is declared: in a domain module (`spdx`'s `License`, `store`'s `Store`), or in an error module of its own when the package has one (`webhooks`, `jsonl`, `jwt`). A class that `src/internal/` constructs is declared there, and the module that publishes it, an error module (`webhooks`, `jsonl`, `jwt`) or a domain module (`templates`), re-exports it by name. Make no new module that holds only errors. Find who raises a class by reading every hit of `git grep -nw '<Error>' -- packages/<pkg>/src`, and follow each factory to its callers.
   - Every error class ends in `Error`: `XFailure` becomes `XError`, and a bare noun gains the suffix (`FactCycle` becomes `FactCycleError`). Its `_tag` changes with it.
   - The throwing twin of a function that returns a `Result` ends in `Unsafe`. This holds for instance methods too: `getOrThrow` beside a `get` that returns a `Result` is `getUnsafe`.
   - A boolean positional becomes a named field of an options object, a sole parameter included ([the rule](../conventions/naming-ruleset.md#boolean-positionals-become-option-bags)). Read the signature of every public function for one, those that keep their name included: `env`'s `TerminalEnv.colorLevelFrom(env, { isTTY })` kept its name, so no rename led to it.
   - The class named after its module keeps its name inside the namespace: `LineIndex.LineIndex`. So do a main schema and a main type. For any other class with instances, see [Rules for a class](#rules-for-a-class).

   - A module constant that is a literal string or number is written in capitals without the module's prefix: `BundleManifest.FILENAME`. Nothing else takes capitals.
   - A function that builds something other than the module's main type is `makeX`: `recorder` becomes `makeRecorder`, and `lsp`'s `LspEdit.workspace`, which builds a `WorkspaceEdit`, is `LspEdit.makeWorkspaceEdit`.
   - A union of one module's errors keeps the module's prefix, because the bare name would be `Error` ([the rule](../conventions/naming-ruleset.md#module-prefixes-on-types-and-errors)). `RuntimeChecksum.RuntimeChecksumError` in `runtimes` is one. So a union in `RuntimeDistribution` is `RuntimeDistributionError`, not `DistributionError`.
   - A service key string and the `_tag` of a value that is not an error never change, even when the module or class is renamed. A change breaks at run time, with no type error, where two copies of a package meet.
   - A span name never changes in a conversion, even when the module that emits it moves or is renamed. Its `<Module>` part is the module's name when the span was added, so `effected.walker.Walker.confineRelative` stays although `Confine` emits it. Renaming a span breaks dashboards: do it on purpose, apart from a conversion, with its own ledger entry.
   - A class identifier string and a metric name never change either.
   - The text of an error message is frozen too, and never changes as a side effect of a conversion. The one exception is an `operation` text, or a refusal message, that names a callable which no longer exists under that name: it follows the rename only when the plan or the owner says so. Make that change in a commit of its own, test first, with the whole text pinned by a test and a ledger entry with `shows: behavioural` (step 9). Keep the text a literal at the site that fails, so that a later rename cannot hide behind a shared constant. A text that labels a thing and names no callable stays, as `github`'s `GraphQLDocument "<name>" may not set ...` does.

   - A function named like its module keeps its name when the module is that operation (`Descend.descend`, `StructWithAdditional.StructWithAdditional`). When the module is better named for what the function works on, rename both: `annotateEncodedKey` became `EncodedKey.annotate` ([the rule](../conventions/naming-ruleset.md#names-that-had-no-rule)).
   - A blocking function that returns a `Result` keeps `Sync` and takes no `Result` suffix (`Confine.realSync`).
   - The modules of a `./node-sync` entry go behind `./node`, each named `Node<Module>` after the main module whose port or host it supplies: `walker`'s `NodeSyncPort` beside `SyncPort`, and `commands`' `NodeRunOnce`, `NodePrebuiltBinary` and `NodeToolDiscoverySync`. The member drops what the module's name says: `nodeWalkerFileSystem` became `NodeSyncPort.fileSystem`. A module with no counterpart on the main entry keeps its own name, as `ModuleResolver` does.

   Where the ruleset has no clear row, keep the name and report it for the owner.

   Expected: a table with no name left out, and a list of names to report.

3. Take the work the conversion carries. List each item's sites now, and make each change in the commit of the module it touches:

   - Swap hand-written helpers for Effect's: `Order.String`, `Predicate.isObject`, `Option.fromUndefinedOr`, `JsonPointer`, `RegExp.escape`, `Bytes`, `Number.clamp` and `Base64`.
   - Remove a function another kit package also has. Each moves to one owning module.
   - Give a pure decoder that has only an `Effect` form a `Result` twin. This adds public API on purpose. Name it `decodeResult` or `parseResult` by the ruleset, define the `Effect` form from it with `Effect.fromResult`, so the error is built in one place, and test that both forms give the same error for the same bad input. Name the twin in the ledger entry.
   - Move test servers and spawners off the main entry, behind `./testing`. This also shrinks what every consumer pays: moving `github`'s two test clients took a token-only consumer from 43,339 to 41,024 bytes under rolldown and from 44,695 to 42,387 under esbuild, because the fixture client was part of the client's own module. It had also taken a value from `GraphQL.ts`, which shipped that module's document class to every such consumer, about 284 bytes.[^github-wave] Check that a value a test client imports from a main module does not ship to a consumer who never uses it, and add a string of that code to the budget's `absent` list.
   - Check every kit package in `peerDependencies`: an edge stays a peer only when an instance of a class or a service from the dependency crosses the package boundary at run time. Any other becomes a regular dependency.
   - Fix the defects the evaluations against Effect's own modules list and do not mark as fixed: [glob](../decisions/glob-against-core-glob.md)'s two in `CacheKey`, which belong to `github-actions`, because each defect is fixed when the package that holds it converts. Those of [jsonc](../decisions/jsonc-against-core-jsonc.md) and [yaml](../decisions/yaml-against-core-yaml.md) are fixed, and [`toml`](../decisions/toml-against-core-toml.md) has none. The kit keeps all four packages, and no dependent moves to core in this rewrite. Where the evaluation gives no expected result, ask before writing the test.
   - For `npm`, fix [the ways its npmrc reader differs from npm](../modules/npm.md#npmrc-differences-to-fix).

   A layer that brings a third-party runtime into the main entry moves behind `./node` or `./testing` before the conversion, as a commit of its own with its own ledger entry. Prove the move failing-first with a built-package test in a consumer that does not install the optional peer, as `store` did for its SQLite driver.[^small-leaves] The package declares that peer optional. A dependent whose main entry imports the special entry declares the same peer as required, as `app` does: a regular dependency would resolve, but the lower package binds the consumer's own copy when the two versions differ, and a required peer states the need and warns when it is missing.

   When a function's answer becomes an `Option`, look at each options object that used to take the plain answer in a spread. `listen({ ...OAuthClient.callbackIssuer(client), timeout })` went on compiling in `oauth` once `callbackIssuer` answered an `Option`, and set no issuer, so the check was off without a word. Refuse the spread in the options type with `readonly _tag?: never`, pin it with a `// @ts-expect-error`, and where a missing value switches a check off, have the function die on `value`, the key that a spread `Option.some` leaves, and on `_tag`, which it sees only where the `Option` itself is the options object, because `_tag` is on the prototype. The untyped spread of a `none` leaves no key and stays unseen, so say so in the ledger entry.

   Rename an error class that does not end in `Error` in a commit of its own before the conversion, as `lsp` did for three. The class name, its `_tag` and its schema identifier change together. Assert the new tag and identifier first and see the test fail. Each class has its own ledger entry with `shows: behavioural`, whose pattern finds the quoted old tag (step 9), so a reader can tell the change a run shows from the renames the compiler shows.

   Fix each defect test first, in a commit of its own apart from the conversion, with a ledger entry of its own. Make those commits before step 5, so that the conversion moves code that is already right. Run step 5's commands before each, and commit its ledger entry with the rebuilt `plugin/builds`.

   Expected: each item has a list of sites or the word none. A duplicate whose other copy sits in a package not yet converted may wait for that package's conversion; record it in the commit body.

4. Teach the root scanners the new spelling, before any module converts. A scanner that matches source text by name goes quiet when the name changes: a protected span reads as bare, or a metric tag leaves the generated index with no error. Find them by searching for the package's name and each old name of step 2: `grep -rnE '@effected/<pkg>|<old names>' lib/scripts __test__ plugin/scripts`. For each hit that is a rule and not a test's data, add a failing test for the namespace spelling, from the module subpath and from the root, and for a type written with a dot (`satisfies SpawnMetrics.Instruments`). Then accept both spellings. Commit this alone, and drop the old spelling in step 6. Resolve a name by the module it is imported from, never by the name alone: two converted modules may export one name, as `HttpMetrics` and `SpawnMetrics` both export `Instruments`. These cases are known in the span scanner:[^span-scanner]

   - It knows the modules whose member protects a span by their subpath, in `KIT_MEMBERS`: `telemetry`'s `SpanSeal` and `SpanVeil` and `commands`' `OutputVeil`. A package that adds or moves such a module changes its line there.
   - `import { seal } from "@effected/telemetry/SpanSeal"` and `Telemetry.SpanSeal.seal` report `bare` by design. Write `SpanSeal.seal` from a namespace import instead of teaching the scanner either.
   - The type of an instrument family is read only through a namespace import of its module's subpath, as in `satisfies HttpMetrics.Instruments`. Any other spelling is a violation.

   Expected: `pnpm vitest run --project effected` passes. Most packages have no hit and go on to step 5.

5. Convert the modules that break no kit importer, leaving the manifest alone. A call such as `X.member(...)` survives when the index line for `X` becomes `export * as X`, if `member` is an export of the new module. So such a module is one whose flat types, classes and errors no other package imports, whose used members step 2 does not rename and are not inherited from a class, and which step 1 did not find in the budgets. Go straight to step 6 when no module qualifies, or when the package has no kit importer, because then nothing outside it can break. Read the rules below either way: step 6 applies them too.

   A large package converts over several commits with a mixed index: a converted module has its `export * as` line and the rest keep their flat lines, the manifest stays as it was, and the module gates do not read the package until it declares `"./*"`. Group the commits so that one reviewer can hold each, and convert last the modules a kit dependent imports, so that its imports are rewritten once. Each commit stays green when it holds, together: the surface test's cases for its modules, their annotation keys, the TSDoc links to their new names, the package's own tests rewritten to match (the codemod's `convertSource`, as [Rules for a class](#rules-for-a-class) says for the package's own files), and the regenerated pages and `plugin/builds`. `github` converted 39 modules this way.[^github-wave]

   "Breaks no kit importer" is not "breaks nobody". A step that removes or reshapes an export of the published root, such as a flat error or a class that becomes a namespace, is breaking for a consumer, so its commit takes `!`: `refactor(<pkg>)!: ...`. Only a commit that leaves every published name and shape alone goes without it.

   For each module:

   - In `packages/<pkg>/__test__/surface.test.ts`, deep-equal the sorted `Object.keys` of the module under its new names, run `pnpm vitest run packages/<pkg>/__test__/surface.test.ts` and see it fail on today's keys.
   - Turn each static into an export declared under its public name, with its annotation and TSDoc, and delete the static-only class. Give each one its own `@public` tag: a static inherits the class's and an export does not, so the build reports `ae-missing-release-tag` for each one left out. A self-reference such as `X.member(...)` in a body becomes `member(...)`, but leave every error message as it is here, including a prefix that names a renamed member: [step 2](#steps) has the rule and its one exception.
   - A string that keeps an old spelling on purpose, such as a span name, the prefix of a defect or a schema identifier, is found by every later search for old names. Assert the whole string in a test, not a part of it or a pattern, as `packages/crypto/__test__/MessageDigest.test.ts` does for the defect that begins with `Hash.digest`, and name it in the package's context file as a spelling to leave alone.
   - A class that has instances stays. Its `static make` becomes the module's `make`, which calls `new X(...)`, so the constructor cannot stay private: leave it public and document it as "use `make`". Do not reach a private constructor through `Reflect.construct`, which is untyped.
   - A class with a private constructor whose statics become module exports may become an exported interface instead, where nothing tests `instanceof` and callers copy the value with a spread, as `oauth`'s `OAuthClient` and `Session` did ([the rule](../conventions/naming-ruleset.md#names-that-had-no-rule)). Propose it to the owner. `make` then builds a plain object, and a test asserts that its prototype is `Object.prototype` and that a copy works. The name becomes a type only: `X.X` is `undefined` at run time, and vitest checks no types. So a test that shows that two copies are two no longer can through `X.X`: `notStrictEqual` of the two fails, since both are `undefined`, and a namespace or any other value compared with `X.X` passes for ever. Compare `make` or an error class.
   - Every other `private` or `protected` constructor stays closed. When a module function takes over a static that built the class, hand construction out with a module-local `let` assigned in a `static {}` block, and hold each closed constructor with a `// @ts-expect-error` on a `new` in the surface test, as `markdown` does for `MarkdownProse`.[^markdown]
   - Leave every span name as it is ([span names](../conventions/observability-standards.md#span-names)).
   - A service becomes a `Context.Service` class with an empty body, and its layers and helpers become exports beside it. `Git` is then reached as `Git.Git`, so every `yield* Git` changes: a package that uses the service is an importer to update, which puts the module in step 6 ([module files](../conventions/module-shape.md#module-files)).
   - A Schema or Data class stays a class, reached as `SemVer.SemVer`. A static that only names the class, such as `FromString`, `parseResult` or `Order`, becomes an export of the module, so callers write `SemVer.parse`. A static stays only when it reads `this`. The statics that `Schema.Class` supplies stay on the class and are not exports of the module: `SemVer.make({ ... })` becomes `SemVer.SemVer.make({ ... })`. Read [Rules for a class](#rules-for-a-class) before you convert one ([module files](../conventions/module-shape.md#module-files)).
   - Remove each computed member key of a public class except a well-known symbol such as `[Symbol.iterator]` ([no computed member keys](../conventions/module-shape.md#no-computed-member-keys)). No gate checks this, so read every class for one. [Rules for a class](#rules-for-a-class) has the recipe for each key.
   - In the same edit, change the module's lines in `src/index.ts` to one `export * as X from "./X.js"` with a doc comment, and rename its types, members, errors and module by the table of step 2. The old `export { X } from "./X.js"` no longer compiles. Keep the index's `@packageDocumentation` header, or add one. In the TSDoc, correct every word that describes the old shape, such as "class", "statics" or "see the class notes".
   - An error's `_tag` changes with its class name. Search every dependent for the old tag as a string. On a typed error channel the compiler reports a stale `catchTags` key, and a missing key where the program declares the error type of the result, as an experiment over `jsonl`'s tags in `cli` showed. It does not report a tag compared on an `unknown` value, a tag held in a regular expression, or the expected text of a test. The rename takes a `breaking` ledger entry of its own with `shows: behavioural` (step 9). State what the compiler misses only from an experiment: change the thing and run the typecheck.
   - Rename its keys in `plugin/scripts/construct-annotations.json` to `<Module>.<name>`, types included. Without the key rename and the doc comment, `constructs:check` fails.

   Run `pnpm vitest run packages/<pkg>/`, `pnpm turbo run types:check --filter "...@effected/<pkg>"`, `pnpm build --filter @effected/<pkg>`, `pnpm constructs:generate --only <pkg>`, `pnpm spans:generate`, `pnpm build --filter @effected/ai-plugins` and `pnpm vitest run --project effected`, then commit the modules with the regenerated pages and `plugin/builds`. Expected: every test passes and no dependent has a type error.

6. Convert the rest of the package in one change: every remaining module, the manifest, the index and every kit importer. Do not commit until step 7 has regenerated the derived files. First extend the surface test with the remaining modules' keys, the index's keys, each special entry's keys, and an error that is one class whichever way it is reached, and see it fail. Then, in this order:

   - Convert the remaining modules as in step 5. Where a function in `internal/` has the public function's name, import it under an alias and assign it to an annotated `export const`, or the const refers to itself.
   - The factories of an error class that moves to `internal/` are functions declared beside it, and the public module re-exports each by name. Inside `internal/`, import them from that file and not from the public module, so that `internal/` takes no error from a public module. A namespace import (`import * as GitHubError from "./githubError.js"`) keeps those call sites reading as the ones outside do. A value that two modules need, where one would otherwise import the other and close a cycle, moves to `internal/` too and the owning module re-exports it: `github`'s `RepositoryPatch` must not import `GitHubRepository`, which names its type.
   - Move each part of step 1's list that `internal/` constructs under `src/internal/` and re-export it by name from the module that raises or returns it; the root gate `__test__/module-re-exports.test.ts` holds the rule. A file in `src/internal/` re-exports nothing itself, a vendored engine's own files included: point each importer at the file that declares the name. The gate reads the package only once its manifest is flipped, so look for these before. A re-export creates no local binding, so a module that uses a re-exported type in its own signatures imports it as well. Write TSDoc links in parts as `{@link <Module>.<Type>.<member>}`; the build resolves them.
   - For a special entry (`./node`, `./bun`, `./testing`), put each of its modules in `src/<entry>/<Module>.ts` and make `src/<entry>.ts` list them with `export * as` lines and nothing else. What those modules share goes in `src/internal/` or `src/<entry>/internal/`. Nothing else in `src/` imports the entry file or anything behind it. A guard that goes by file names is silent about what the move puts behind the entry: the patterns of `oauth`'s entry-point test named the five files of `./node`, and none of the five that moved to `src/node/internal/`. Check by folder instead, assert that the entry reaches every file of its folder, and see the guard fail once after the move. A module there takes the `Node` or `Bun` prefix when it supplies the layer of a main-entry service, and keeps its own name when it exists only there. It re-exports no type of a main module: a consumer names `MemoryFileSystem.Seed` from the main module. The build then lists that type as a suppressed `ae-forgotten-export`, which is expected. See [Special entries](../conventions/module-shape.md#special-entries), also for `./bun`'s parity with `./node`.
   - Judge every other lowercase entry. One that is a module or a list of modules retires: delete the file and the key, and record the new subpath in the ledger entry, as for `images`' `./cache`. Its modules go on the index unless they are subpath-only by the rule below. A plan cannot declare a module subpath-only for any other reason: the `module-index` gate requires every other module on the index. `./node-sync` becomes modules behind `./node`. `commands`' `./node-bounded` is the one entry of its kind that stays, because it must load without Effect ([the decision](../decisions/commands-node-bounded-entry.md)). Keep one only when it marks a program or asset boundary. Check [Decided for a later conversion](../conventions/module-shape.md#decided-for-a-later-conversion) for your package. The root gate `__test__/special-entries.test.ts` reports a `./node-*` or `./bun-*` key left behind, because its `KEPT_ENTRIES` map names `./node-bounded` alone. No gate reports any other entry left behind.
   - Keep a light consumer light when you retire an entry that held weight apart, as `schema-org`'s `./validate` did for its vocabulary table and `runtimes`' `./checksum` and `./distribution` did for the resolvers. Size alone does not make a module subpath-only, so its modules join the index. Prove the separation: a source test that the light module does not reach the heavy file, as `schema-org`'s `entrypoints.test.ts` does with `ModuleGraph.walk`; a budget pair, root and subpath, for the light member, whose `absent` lists name strings of the heavy code for each bundler that drops it; the same walk over the built files in the package test, with an entry that does reach the heavy file as the control of both walks; and the retired key and file asserted gone (step 10). Retire the entry in a commit of its own, with a ledger entry that gives the new subpath. An unbundled import of the root now loads the heavy code, so the README, the skill page and the ledger entry send that consumer to the light module's subpath.
   - Split a file that holds two services into one module for each, named after its service, as `runtimes`' `GitHub.ts` became `GitHubAuth` and `GitHubReleaseFeed`. Service keys and span names stay as they are. What both modules, or a module and `internal/`, construct goes under `src/internal/`, and one of them re-exports it: `GitHubReleaseFeed` publishes the transport errors, because its service fails with them. A ruleset row written for the undivided module no longer fits, so report it.
   - Leave a subpath-only module out of `src/index.ts`: one that reaches an optional peer or a heavy dependency, a guarded lazy `import()` included. Nothing the index lists may reach it, and its importers use the subpath. See [The index and the exports map](../conventions/module-shape.md#the-index-and-the-exports-map).
   - Flip the manifest (`".": "./src/index.ts"`, `"./*": "./src/*.ts"`, `"./internal/*": null`, one explicit key for each special entry) and rewrite `src/index.ts` as documented `export * as X` lines only. One wildcard publishes one extension: with `./src/*.ts`, a `src/View.tsx` is not published and no gate says so. Give such a module a `.ts` file, or an explicit key of its own name. Add no key that names a file of `src/internal/`.
   - A name the old index re-exported from another package goes, because an index holds only its own package's `export * as` lines. The ledger entry says where a consumer imports each one, and that the consumer declares that package, as `markdown`'s does for `@effected/source`.[^markdown]
   - Update every kit importer. Kit source and tests import a converted sibling by module subpath: `import * as X from "@effected/<pkg>/<Module>"`, with `import type * as X` where every use is a type. A module behind a special entry has no subpath, though the workspace link resolves one: import its namespace from the entry, `import { NodeSyncFileSystem } from "@effected/memfs/node"`. Beyond a few files, use the codemod described below.
   - Keep the public API of a dependent whose index re-exports the package. It keeps exactly the names it had, by alias (`decode as decodeBundleManifest`), and gains none, a new `Result` twin included. Relax a test or a rule in the dependent that demands every name. A name that is now a namespace changes the dependent's own public type: say so in the ledger entry and list the dependent under `applies`. The re-export goes when that dependent converts, because a name has one home.
   - A name that is now both a namespace and a class or type needs both parts wherever it is not followed by a member: a type annotation, `instanceof`, a schema passed as a value. `version: SemVer` becomes `version: SemVer.SemVer`, and `Schema.decode(SemVer)` becomes `Schema.decode(SemVer.SemVer)`. The same goes for a member the class inherits, as in step 5.
   - Point each `vi.mock` of step 1 at the specifier its subject now imports. Replace a `vi.spyOn(X, "member")` by `vi.mock("@effected/<pkg>/<Module>", { spy: true })` and `vi.mocked(X.member)`, as `webhooks`' `SharedSecretAttestation.test.ts` does. A spy on a namespace still compiles, and works in the workspace, but on an installed package it throws, because a module's namespace cannot be changed. Try `{ spy: true }` first. It fails while the file loads, never silently, for a module that exports an error whose `message` getter calls a method on a field, as `YamlLint` does, because the mocker reads that getter on the prototype. Use a factory there, as `pnpm`'s `PnpmWorkspaceFile.test.ts` does: `vi.mock(path, async (importOriginal) => { const original = await importOriginal<typeof X>(); return { ...original, member: vi.fn(original.member) }; })`. Check that the spy is still called: it misses a caller inside the module that calls `member(...)` directly.
   - A test that replaces a static of a class restores what was there. An inherited static, such as a Schema class's `make`, is hidden by an own property, so restore it with `Reflect.deleteProperty` and assert that `Object.hasOwn` is false. Assigning the inherited function back leaves an own property, which the surface test sees when its file runs later in the same process, so the order of the files decides the result, as happened in `markdown`.[^markdown]
   - Update by hand each test that holds the specifier as a string. An exact list of what a module reaches now lists the module subpaths. A deny list or a guard that matches a package name exactly no longer sees an import by subpath: `name === "@effected/github"` matched nothing once `github-actions` imported `@effected/github/GitHubClient`. Match the package and its subpaths, `name === "@effected/<pkg>" || name.startsWith("@effected/<pkg>/")`, never a bare prefix, which also takes a package such as `github-commands`. Assert that the look-alikes do not match, and see the guard fail on a temporary import by subpath. A test that walks imports uses `ModuleGraph` of the private test kit: a walker of its own that reads only `from "..."` passes a side-effect import and a dynamic `import()`. A reach test, an allow list or a confinement check that moves from the root specifier to subpaths refuses the bare root specifier as well, since `@effected/<pkg>` reaches every module the index lists. Add a control for both forms, as `config-file`'s `subpaths.test.ts` does.
   - Drop the old spelling from each scanner of step 4, its messages and its tests.
   - Correct the suite titles and comments that still say an old name. No compiler and no codemod reads them, and a comment that a scanner prints, such as a `span-seal-allow` reason, reaches a generated page.

   Use the shared codemod, `lib/scripts/convert-imports.ts`. It rewrites the files that import `@effected/<pkg>` and not the package's own modules. Run it without `--write` first, which changes nothing. It exits 1 when it refuses a file:

   ```bash
   pnpm convert:imports --table <file.json> packages lib __test__
   pnpm convert:imports --table <file.json> --write packages lib __test__
   ```

   The table is step 2's, as JSON in your scratch directory. Never commit it:

   ```json
   {
     "package": "@effected/semver",
     "names": {
       "SemVer": { "module": "SemVer", "member": null, "inherited": ["make", "fields"] },
       "InvalidVersionError": { "module": "SemVer", "member": "InvalidVersionError" }
     }
   }
   ```

   - `names` has every old export, types included. `member` is its new name in `module`. It is `null` when the old name is now the namespace and also the class or type in it.
   - `inherited` lists the statics that stay on such a class. Give the whole list from [Rules for a class](#rules-for-a-class). Leave it out when there are none.
   - `special`, beside `names`, gives the entry of each module that is imported from one: `"special": { "NodeGit": "node" }`. Leave it out when there are none.
   - The table cannot say that a member was renamed (`X.old` to `X.new`) or that a call takes other arguments. The typecheck reports the first. For the second, leave the name out of the table, and the tool refuses each file that uses it.
   - A root import that names only modules of the table, none of them an old name too, is the converted form, and the tool leaves it alone. A module whose name is also an old name, such as `SemVer`, looks old when it comes from the root or from an entry, so run the tool with `--write` once. The same holds for a converted file the package already has, such as the consumer fixture of step 10, whose root import is right: `--write` would break it. Read the dry run's list first, and do not run `--write` when it holds only such files, as it did for `shell`, `lsp` and `runtimes`.
   - A new module that has the name of no old export, such as `schema-org`'s `Thing` or `runtimes`' `JsRuntime`, is not in the table. The tool refuses a file already converted to it and exits 1. Check that the refused file is right and go on.
   - It cannot know that a class became a type only, and writes `X.X` for a use as a value too. The typecheck reports each.
   - It also refuses what it would rewrite wrongly: a `vi.mock` of the package, a namespace that is destructured, spied on or read through a cast or a computed key, a global with a module's name, and a directive comment above an import.

   Extend the tool, with a failing fixture first, when it refuses a shape you meet more than twice. Its rules, which hold for a script that rewrites the package's own modules too:

   - Parse. Never rewrite source with a regular expression. The installed TypeScript 7 has no JavaScript compiler API, so load the TypeScript 6.0.3 copy by path, `node_modules/.pnpm/typescript@6.0.3/node_modules/typescript`. A program made with `noResolve` and `noLib` gives a type checker that resolves each identifier to the import that binds it, which keeps a shadowing local untouched.
   - Edit identifiers only. Never touch a string, a template or a regular expression.
   - Handle an aliased import, a type-only import, several import statements in one file, a helper passed without being called (`body, sealSpan`), and a shorthand property: `{ sealSpan }` becomes `{ sealSpan: SpanSeal.seal }`.
   - Tell a member access (`X.member`) from every other use of a name that is both a namespace and a class, and rewrite the other uses to `X.X`. Rewrite an access to an inherited static to `X.X.member`.
   - Refuse a whole file, and print it, on a re-export, an `import()`, a default or namespace import, a name the table lacks, a call whose arguments change shape, or a local binding that already has the namespace's name. Never rename a user's binding. Fix the refused files by hand.
   - Print the files listed, rewritten, untouched and refused, and put the counts in the commit body.

   Prove it. For each changed file outside `__test__`, parse the version before and the version after and compare the sets of string, template and regular-expression literals. Expected: they differ only in import specifiers and in the changes of steps 2 and 3. A changed error message passes every test that does not read it.

   The codemod can leave a TSDoc example that has both `import type { X }` and `import { X }` of one name, as one of `app`'s did. Merge the two lines.

   Then check that no kit code is left on the root import. The tool lists a file as untouched when its root import names only modules of the table, or a module the table lacks, and no gate reports one:

   ```bash
   git grep -nP 'from "@effected/<pkg>"' -- 'packages/**/src/**' 'packages/**/__test__/**'
   ```

   Expected: only TSDoc examples and test data, such as the consumer fixture that imports the built package from its root. Change every other hit to a module subpath.

   Run `pnpm lint:fix <changed paths>` (list them with `--diff-filter=d`, because it fails on a deleted path), `pnpm vitest run packages/<pkg>/`, the dependents' tests, `pnpm turbo run types:check --filter "...@effected/<pkg>"` and `pnpm lint:effect <pkg> <dependents>`. Run each `.hostile.test.ts` file whose imports changed with `EFFECTED_TEST_TIER=hostile pnpm vitest run <file>`, because `pnpm test` skips them. Expected: all pass. The root project waits for the end of step 7, because its span and budget tests fail until the derived files are current.

7. Regenerate what is derived from the package, update the prose, and commit it with step 6.

   - Run `pnpm build --filter @effected/<pkg>`, then `pnpm constructs:generate --only <pkg>`, `node plugin/scripts/generate-constructs.mts check --only <pkg> --require-intent` and `pnpm spans:generate && pnpm spans:check`. Expected: the span count is that of step 1, and `git diff plugin/skills/effected-packages/references/spans` changes no span name and loses no metric tag. A changed file path or a changed reason is ordinary. When the TSDoc or the exports of a dependent changed too, run `pnpm build` and then `pnpm constructs:generate` without `--only`: `--only` leaves the dependent's table as it was, and no `constructs:check` reports it. Run `pnpm constructs:check` and `pnpm ci:construct-index` both, after every later TSDoc edit too: the first passed on a page of `lsp` that the second called stale.
   - Search `plugin/scripts/construct-annotations.json` and the generated tables for every old name too, intents of other packages included: an annotation can name another package's renamed export, as `github-actions`' intent for `OidcTokenIssuer` named a removed `github` type, and the pattern below reads no JSON.
   - Search for every old name: `git grep -nwE '<old names>' -- '*.md' '*.ts' '*.tsx' '*.mts' ':!plugin/builds' ':!plugin/skills/upgrade' ':!okf/log.md' ':!**/CHANGELOG.md'`. Old names survive in the `README.md` beside a fixture (`s3`), in test titles (`spdx`), in skill pages (`templates`) and in `okf/modules`, so read those hits too. Search for each old name on its own, not only for import lines: a page that names a service without importing it is found by nothing else, and no gate reads it. The places are the package's README, `CLAUDE.md` and `okf/modules/<pkg>.md`, the skill pages under `plugin/skills` (`using-the-kit/package-table.md` and the pages of dependents included), the rest of `okf`, and the context files, which are part of the conversion: the root `CLAUDE.md` and every dependent's. If you may not edit a `CLAUDE.md`, hand over a patch that passes `git apply --check`, and say that the conversion is not complete until it is applied. Search for each retired subpath as well, by its bare name (`node-sync`).
   - Then read for what that search cannot find: a name that keeps its spelling and changes its meaning. After a conversion a bare `Range` is the namespace, so "a `Range`" used as a type is `Range.Range`, an instance's method is `range.test` or `Range.Range.test`, and "`SemVer.make`" is the module's function. List the lines with `git grep -nwE '<modules that hold a class of their own name>'` over `plugin/skills` (the package's page, `using-the-kit`, and the page of every dependent), the READMEs of the package and its dependents, their TSDoc, `okf/modules` and the context files, and read each. Read as well for prose about statics, such as "on the class" or "static", which names nothing old.
   - For every hit, check that the thing named is this package's export, and not a member of the same name on another class: `ErrorText.causeMessage` and `OutputVeil.veil` are not telemetry's. Never replace a name across the prose in one pass.
   - The same goes for a retired entry's name. Read each sentence that holds `./node-sync` and ask which package it is about before you write `./node`. `walker`'s conversion replaced the name by script, and made pages say that `commands` and `workspaces` had moved as well, while both still exported `./node-sync`. Searching for the new names does not show such a line. Read the diff of the prose instead: every removed line that holds the old entry name must be about this package.
   - A Decision records history, so where it describes the past it keeps the old name. Text a consumer reads, such as a README, a skill page or TSDoc, states current behaviour only: no old name and no word about the change. The ledger is the exception.
   - Say in the README and the skill page that an esbuild consumer imports the module subpath to drop unused members. For a special entry say this instead: a module behind it has no subpath, so show none. esbuild drops a namespace of the entry that the consumer does not use, and keeps every member of one it does.[^wave] The same holds for the root.
   - Compile the examples. No gate compiles a TSDoc example, a README block or a skill-page block, and a rename can leave one that does not parse, as `markdown`'s outline examples did with `import { MarkdownDocument.MarkdownDocument, ... }`. Write each `ts` block of the package's TSDoc, README and skill pages to its own file in a throwaway directory inside the package, typecheck them and delete the directory. A block that continues an earlier one reports errors of its own, so read each error.[^markdown]
   - Run `pnpm build --filter @effected/ai-plugins`, then `pnpm --filter @effected/ai-plugins exec pluginfinity build --check`. A skill page and the rebuilt `plugin/builds` go in one commit: the hook refuses a staged skill page without rebuilt builds.
   - Re-derive the skill anchors, a report first and then with `--write`: `node plugin/scripts/rederive-anchors.mjs`. In a git worktree it needs the options below, because `.repos/effect` is not there and a bare run prints hundreds of refusals that look like breakage.

   In a git worktree the bats skill-anchor tests cannot run for the same reason. Make a directory outside the worktree that holds a symlink to each top-level entry of the worktree but `.repos`, plus `.repos` linked to the main checkout's `.repos`. Link `.repos` only once and create nothing under it. Then run both tools with `--repo <that directory> --skills <worktree>/plugin/skills --manifest <worktree>/plugin/__test__/helpers/skill-anchors.json`: `node plugin/scripts/rederive-anchors.mjs` and `node plugin/__test__/helpers/skill-anchors.mjs`. Expected: `0 refused` and `0 failures`.

   If step 1 found a budget or a test that names an export of the package, do step 8 now: its flat name no longer exists, so the root project fails without it. Then run `pnpm vitest run --project effected`. Expected: all pass, and the `module-index` line counts one more converted package.

   Commit steps 6 and 7 together, with step 8 when you did it here: source, importers, scanners, constructs page, span pages, prose, context files, builds and any budget. The construct annotations and the constructs page fail their check when they sit in different commits. A package that had no budget may take step 8 in a commit of its own. Steps 9 and 10 may join this commit or follow it.

8. Set the budgets. In `lib/configs/bundle-budgets.json` add two entries for a member a consumer is likely to import alone, one at the root and one at its subpath. A package that already has a root entry for its flat name changes that entry and adds the subpath one. Every key but `absent` and `importFree` is required and no other key is accepted:[^budget-schema]

   ```json
   {
     "package": "@effected/<pkg>",
     "entry": "./<Module>",
     "member": "<name>",
     "marker": "effected.<pkg>.<Module>.<name>",
     "absent": {
       "rolldown": ["effected.<pkg>.<Module>.<unused>"],
       "esbuild": ["effected.<pkg>.<Module>.<unused>"]
     },
     "rolldown": 0,
     "esbuild": 0
   }
   ```

   The root entry has `"entry": "."` and `"member": "<Module>.<name>"`. Choose the member and the strings by these rules:

   - Each `absent` string must be in the built code of the budgeted package itself. A string that only a kit dependency holds is refused (`images` cannot list one of `crypto`'s messages).
   - `marker` is a string literal of the member's own code. A span name serves, spelled as the source has it, since a conversion leaves it alone; in a package with no spans use an error message or a service key. A member with no string literal cannot be budgeted, so pick another. Where every member of a module is built from the same code, a piece of minified code can serve, as `maxRetries:0` does for `github`'s `RetryPolicy.none`: it cannot pass by accident, but a change of minifier can fail it, so say why beside the line's other member in the test.
   - Each `absent` string is one from code the member does not use. Write it without quotes, because a minifier changes them and the string then matches nothing. The budget test fails on one the built package does not hold. That check reads the built code without its comments, so a string that only a comment holds is refused too. See each one fail once, for each entry and bundler that lists it: point the entry at a member that does use the code, run the test, and restore the entry.
   - A module with one export takes no subpath entry: the control needs a second member of the same specifier whose bundle does not hold the marker. `markdown`'s codec modules are such modules.[^markdown] The second member needs no string literal of its own, so `source` budgets `SourceEdit.applyAll` with `isInside` as its control.
   - A member that reaches the whole package, as a graph's `make` does, has nothing to list under `absent` and proves nothing about unused code. Pick a smaller one, such as an error class.
   - List `absent` for both bundlers on the subpath entry. On the root entry, esbuild keeps every member of a namespace reached through an index ([the measurement](../measurements/files-pilot-conversion.md)),[^pilot] and drops a namespace the consumer does not name. So decide the root entry string by string: every string goes in the `rolldown` list, and in the `esbuild` list too only when the consumer names no namespace that holds its code.

   Then edit the data in `__test__/bundle-budgets.test.ts`, which names every budget:[^budget-test]

   - the list of consumers, and the count in that test's title;
   - in `others`, for each new entry, another member of the package whose code does not hold the marker;
   - in `rolldownOnly`, the package, only when every namespace a root consumer could name holds the marker's code. esbuild then keeps the marker whatever the member, so it cannot tell two members apart, and rolldown can.

   Keep the root entry of `semver` first among that package's entries. The test takes it as its own fixture and needs its marker.

   Change data there and nothing else: never the control's logic, and never a timeout. If the gate cannot judge your package, report it. A package that declares no dependency must show no import at all in its bundles, which the test reads from the built manifest. A package that declares a dependency must show at least one, because an empty list would otherwise mean the control reads nothing. Where a member's bundles rightly hold none, because no dependency reaches them, add `"importFree": true` to its entry, as `github-commands` does; the control then refuses any import. A budget for a package with a third-party runtime dependency cannot be measured, because the consumer gets only `effect` and the kit; report that too.

   Start both sizes at 0 and run `pnpm bundle:budgets --write`, which sets each limit 500 to 1,000 bytes above the size, on a multiple of 500. Keep the numbers it writes. It rewrites every limit whose headroom has left the band, another package's included. Keep a lowered limit of another package and name it in the commit body. Revert a raised limit of a package you did not change, as happened repeatedly to `yaml`'s root esbuild limit and to `source`'s `SourceEdit.applyAll` limits. Then run `EFFECTED_TEST_TIER=e2e pnpm vitest run __test__/bundle-budgets.test.ts`. Expected: it passes. When a budget rises, put the reason in the commit body. Expect the root limit to rise under esbuild for a package that had a flat export: esbuild ships the whole namespace.[^leaf-wave]

9. Write the ledger entry with `/effect-upgrade --record`, reading [the entry model](../models/renovate-ledger-entry.md) first. Take the next free id from `ls plugin/skills/upgrade/references/ledger`.

   - The body holds the rename table, the new `Result` twins and the new home of each retired subpath.
   - For a type that only a special entry names, say that a consumer who exports an inferred type holding it gets `TS2883`, and give both remedies, the import of the entry as one namespace and the annotation. Put the same in the skill page ([special entries](../conventions/module-shape.md#special-entries)).
   - Correct an unreleased entry in place when it names an old spelling and its threshold is the conversion's. Leave a released one and name it in the new entry, which says what replaces what it told.
   - `applies` is the package's next minor, after a look at `ls .changeset` for a pending bump. It is provisional until the changeset pass. A dependent whose re-exported name changed meaning is listed too, and needs a minor. For a change of behaviour, name each kit package that carries it to a consumer who depends on that package directly: `applicable.mjs` reads direct dependencies only, so an entry that names `jsonc` alone is never shown to a user of `package-json`. Report every package that must release a minor for the thresholds to hold.
   - `detect` finds the old names in a consumer's import from the package, and each retired subpath has a pattern of its own. `exclude: ["*.md"]` keeps prose out. A name on its own line of a multi-line import needs a second pattern, anchored to the line. Give that pattern only names distinctive enough to match nothing else, never `Read` or `Change`, and list in the body the names left to the typecheck.
   - When a dependent's consumers must act, key an entry on the dependent, because `applicable.mjs` reads direct dependencies only: the peer that `store`'s move made `app` require has an entry under `@effected/app`.
   - The body lists every shape no pattern finds, and says that the typecheck reports each: a name that keeps its spelling but is now a namespace, used as a type or a schema; several names on one line of an import of several lines; a dynamic `import()` of the package; and a member read through a namespace import of the root (`Glob.GlobPatternOptions`), with an example.
   - The body also lists every entry point through which a consumer may hold the old shape: a dependent that re-exports the name, and for a change of behaviour each function or service of another package that calls the changed one. Give those a pattern where they have a name to look for, such as `PackageJsonFile.modify` for a change in `jsonc`'s editor.
   - A change the compiler cannot see needs an entry of its own with `shows: behavioural`: a changed `_tag`, a changed error message, or an option shape an untyped caller still passes. Its pattern is the bare old name, so that it finds a string, an object key and a regular expression. Allow a word boundary escape before it, as `(^|[^A-Za-z0-9_]|[\\]b)Old([^A-Za-z0-9_]|$)` does.
   - Cover every position a name can stand in, not the import alone: an annotation, a type argument, an array element, `instanceof`, `as`, `extends`, `catchTag("X"`, and imports in both quote styles, of one line and of several. The first patterns for `shell` missed several of these and needed a second round.
   - A line that is the same before and after, such as `import type { ShellCommand } from "@effected/shell"`, gets no pattern, because it would hit correct code. List it in the body, with the `git grep` that finds the importing files.
   - Say that no other package has a name only after a search of the kit for it: `schema-org` and `package-json` both have a `Person`.
   - Give no pattern for a name Effect also uses, such as `getOrThrow`, and say so.
   - `applicable.mjs --check` does not warn when a pattern holds a closing bracket followed by an opening parenthesis, which `pluginfinity` reads as a Markdown link. Reorder the pattern.

   Prove each pattern two ways, with `git grep -nIE` over a scratch file of old shapes and one of new shapes. It finds the old shapes, and it does not match a control sample of the new, correct forms: each new import form, from the root and from a subpath, a type use, a service use and each new tag. Where a new form is textually an old one, such as a service imported by name from its subpath, the body says to leave that hit. Over the working tree add `--untracked`: a plain `git grep` skips the new files you have not staged, which hid four of `lsp`'s nine hits on correct code. A proof that only runs on the converted tree leaves the converting package out, and passes a pattern that matches the new import form, as happened in `spdx` and `s3`.[^small-leaves]

   For the old shapes, with `<base>` the last commit before the package's first conversion commit: `git grep -nIE '<pattern>' <base> -- packages ':!packages/<pkg>' ':!*.md'` finds the kit's old call sites, and the same command on the converted tree finds none. When the kit has no call site, that finds nothing on both sides and proves nothing. Prove it then against the package's own tests and index at `<base>`, against a written sample, or against a consumer's checkout, read-only, and say in the commit body which pattern this was. A name that nobody has ever imported cannot be proved; say so in the commit body.

   Run `node plugin/skills/upgrade/scripts/applicable.mjs --check`, then `pnpm build --filter @effected/ai-plugins` again, because the ledger ships in the plugin, and commit the entry with the rebuilt `plugin/builds`. Expected: every entry is valid.

10. Test the built package. Copy `packages/files/__test__/integration/built-package.int.test.ts` and its `__test__/fixtures/consumer/`,[^built-package-test] or the copy in `memfs` when the package has a special entry, or in `source` when it has no dependency. The copy asserts the published `exports` keys with `./internal/*` null, the JavaScript and the declaration file of every entry, one class per error across the root and module entries, and a consumer's emitted declarations naming the public modules with no `internal` path. Edit it for the package:

    - `consumer()` links what an install would give: `effect`, and the builds of the package's kit dependencies and peers with all that those depend on in turn. `walker` needs `glob`, a peer whose types appear in its signatures, and what `glob` depends on. Link nothing for a package with no dependency. The module keys, the deleted declaration file, the error class and the emitted names are the copied package's.
    - Set `types` in the fixture's `tsconfig.json` to `["node"]`, with `@types/node` linked, only when a public type names a Node type. Otherwise set `[]` and drop the link.
    - Give the fixture one file that imports the namespace from the root, one that imports a function from a module subpath and one for each special entry, none with a return annotation. Export the result of a call: `export const x = make` emits a type that does not name the module.
    - For a special entry whose functions answer or fail with types of its own modules, add a file with no annotation that imports the modules by name, as `oauth`'s `fixtures/consumer/src/unannotated` does, and list the `TS2883` errors it gives. Beside it compile the namespace import of the entry and the annotated form, which the ledger entry then shows.[^oauth-wave]
    - Write the assertions on the emitted types after reading the emitted `.d.ts`. The compiler chooses whether a type is named through the root or through the module subpath, so a guess fails.
    - Assert the number of published modules from the built package's own data and not from a list of names, as `github`'s test does by reading the namespace imports of the built `index.js`.
    - Assert that the modules with no runtime exports are exactly the known types-only ones, in `github` `Rest` alone. A check over each module's members passes a module stripped of every export. See it fail by emptying one built module.
    - A package with no error class checks that every function and class is one instance across the entries. A module that holds only types has no key to check. The assertion that no path holds `internal` means nothing in a package with no `src/internal/`.
    - A subpath-only module has no root entry, so leave its errors out of the one-class check and check that its entry loads. That entry needs its optional engine, so link the engine into the scratch consumer first.
    - A package with a `./node` entry walks the built `.js` files from `index.js` and finds no `node:` specifier, and finds one from `node.js`. Assert each retired key is gone.
    - A package that promises no dependency asserts that the built manifest declares none of the three dependency fields, and that no built file imports from outside the package.

    Show that each new assertion can fail, by a positive control in the test or by one red run, and record which in your report. Register the test in three places:[^test-builds] `BUILD_READING_TESTS` in `lib/scripts/test-tiers.ts`, the package in `READS_OWN_BUILD` in `lib/scripts/test-builds.ts`, and its kit dependencies in `READS_OTHER_BUILDS`, if it has any, since the consumer installs their builds. Start the file with `// @module-tag int`. Run it, then `pnpm vitest run __test__/reads-own-build.test.ts __test__/test-builds.test.ts __test__/test-kinds.test.ts`. Expected: all pass.

11. Before any part of the conversion is reported as done, run both linters over every file the branch changed (`git diff --name-only --diff-filter=d <base>`): `pnpm lint <paths>` and `pnpm lint:effect <pkg> <dependents> --verbose`. The codemod's output, new tests and fix commits are all included. A warning of the Effect rules passes `lint:effect` and the typecheck, so only reading the list shows it, as `markdown`'s nine `schemaClassObjectLiteral` warnings did.[^markdown]

    Before the branch is pushed, run `pnpm build`, then `pnpm vitest run --project effected`, `pnpm typecheck`, `pnpm test`, `pnpm lint`, `pnpm lint:md`, `pnpm lint:effect`, `pnpm constructs:check`, `pnpm ci:construct-index`, `pnpm spans:check`, `pnpm catalog:check`, `pnpm changeset:floors:check`, `pnpm exec okfit validate` and `pnpm test:bats`. In a git worktree expect the tests in `skill-anchors.bats` to fail, and take the answer from the direct run of step 7. Expected otherwise: all pass. `constructs:check` needs every package built after its last source edit, the dependents you changed included, which is why `pnpm build` comes first. It does not compare the committed tables with the source. `pnpm ci:construct-index` does, and it runs in a worktree.

    Then report what this procedure leaves to others: the names of step 2 for the owner, the packages of step 9 that must release a minor, and anything you could not follow here.

## Rules for a class

Step 5 gives the rule: the class stays, and a static that only names it becomes an export of the module. These are its details. Each names a file that shows it.

**Statics the factory supplies.** They stay on the class, and callers use more of them than `make`:

- `Schema.Class`, `Schema.TaggedClass` and `Schema.TaggedError` supply `make`, `makeOption`, `makeEffect`, `pipe`, `fields`, `ast`, `identifier`, `annotate`, `annotateKey`, `check`, `extend`, `mapFields` and `rebuild`, and for types alone `Type`, `Encoded`, `Iso`, `DecodingServices`, `EncodingServices` and `Rebuild`: `typeof SemVer.Encoded` becomes `typeof SemVer.SemVer.Encoded`.
- `Context.Service` supplies `of`, `context`, `use`, `useSync`, `key` and `pipe`, and for types alone `Service` and `Identifier`: `VersionCache.of(...)` becomes `VersionCache.VersionCache.of(...)`.

Either list, with `prototype`, is the `inherited` list of the codemod's table.

**Two functions named `make`.** When the module gains a `make` of its own from `of`, both are right in different places. For a caller, `SemVer.make(1, 2, 3)` is the module's and `SemVer.SemVer.make({ ... })` the class's. Inside `SemVer.ts` a bare `SemVer.make({ ... })` is still the class's: leave it. Rewrite callers in this order, because the other order cannot tell the two apart: first `X.make({` to `X.X.make({`, which the codemod does, then `X.of(` to `X.make(`, which it cannot.

**A name that an export now takes.** A static could not clash with an import, and an export does. Alias the import, whether it comes from Effect (`import * as EffectOrder from "effect/Order"` in `semver`'s `SemVer.ts`) or from `./internal/` (`writtenSets as toWrittenSets` in its `Range.ts`). For the type of a sibling module that a signature needs, use `import type * as Hmac`, as `crypto`'s `MessageDigest.ts` does. A public name that is also a global, such as `escape`, fails `noShadowRestrictedNames` once it is an `export function`: keep the name with an inline `biome-ignore` that gives the reason, as `glob`'s `GlobPattern.ts` does.

**A second class with instances.** Only the class named after the module repeats the name. Any other class that is not an error drops the module's prefix, unless the short name is taken in its module: `SemVerBump` is `SemVer.Bump`. An error class keeps the prefix: `StableJson.StableJsonError` ([the ruleset](../conventions/naming-ruleset.md#module-prefixes-on-types-and-errors)).

**Statics of a second class.** They become members of the module too, named with their type after the `makeX` pattern, because a bare `make` or `default` would read as the module's own. `YamlLint.defaultConfig`, `relaxedConfig`, `emptyEvidence` and `combineEvidence` are such members, of the config and evidence classes; a name that already says what it takes, as `fromObservations` does, stays. The functions of a static-only class that serves one type join the module of that type: `YamlToken.tokenizeResult` and `YamlToken.stream`. The codemod does not follow such a static, so change its callers by hand.

**A schema that is a constant.** A `const` with a type of the same name is named as a class is: `Sha256Hex.Sha256Hex`, `DriftDecision.DriftDecision`.

**Computed member keys.** Pin the behaviour with a test first, `node:util`'s `inspect` included.

- For `[Equal.symbol]` and `[Hash.symbol]`, write the literal keys and add `implements Equal.Equal`, as `semver`'s `SemVer.ts` does.
- For `Symbol.for("nodejs.util.inspect.custom")` there is no literal key. Put the method in a mixin and mark the outer call pure: `extends /* @__PURE__ */ inspectAsString(Schema.Class<X>("X")({ ... }))`. The mixin is `packages/semver/src/internal/inspect.ts`. The factory returns a new class for each call, so writing to its prototype touches nothing else.

**A static that needs a `#private` field.** A module function cannot reach one. Assign a module-local `let` from a `static {}` block in the class body, and let the function call it, as `glob`'s `GlobSet.ts` does.

**A class that two modules need private access to.** Declare it under `src/internal/`, beside the function that uses the access, and re-export the class by name from its public module. The function is then internal and no key of the namespace:

- `glob`'s `internal/pattern.ts` holds the pattern class, its `static {}` hook and `patternWithEngine`, which both `GlobPattern` and `GlobSet` call.
- `jsonc`'s `internal/node.ts` holds the node beside `makeNodeUnsafe`, which builds one without validation. Its hand-off needs no `static {}`, because it reads no private field.

A class that only its own module constructs stays in that module.

**An `@internal` export.** A namespace index publishes every export of a module, one tagged `@internal` included. Move it under `src/internal/`, with the class it builds if there is one, as `jsonc`'s `internal/parseErrorDetail.ts` does for `toDetails`. The surface test shows one left behind.

**Overloads and wrapped constants.**

- A static typed as an object of call signatures becomes overloaded `export function`s, each overload with its own TSDoc and `@public`, as `sign` in `crypto`'s `Hmac.ts`.
- A static that wraps a private constant (`static readonly sign = sign`) carries the TSDoc and the type annotation. Move both to the declaration that stays, the annotation of an `Effect.fn` constant included.

**TSDoc.**

- The TSDoc of a static-only class becomes the file's `@packageDocumentation` header, above the imports. A `{@link X}` to that class has no target left: reword the sentence.
- A link to the class takes both parts, and a link to its member three: `{@link SemVer.SemVer}`, `{@link SemVer.SemVer.gt}`. This holds in importers too, and the codemod reads no comment.
- A link to a constant that shares its name with a type names which: `{@link DriftDecision.(DriftDecision:type)}`.

**Tests that guard statics.** `Object.hasOwn(SemVer.SemVer, "gt")` is false for ever once the class declares no static, so an assertion that a static has not come back proves nothing. Assert it of the module as well, as `semver`'s `SemVer.test.ts` does.

**The package's own files.** The codemod does not rewrite them, and a package with a Schema class has many uses in its tests. Call its `convertSource` from a script outside the repository, on text whose relative specifiers are swapped for the package's name and swapped back afterwards.

## A format package

`jsonc`, `toml`, `yaml` and `markdown` are converted. A format package has an engine under `src/internal/` that builds most of the public classes, so most of its declarations move there. Convert in this order: the modules no kit package imports, then the value module, the manifest and the importers. Before the first, list each function that is exported only for a sibling module, because it becomes internal, and each dependent that re-exports a name.

- **The value module** (`Yaml`, `Toml`) holds `parse`, `parseResult`, `stringify`, `stringifyResult`, the codecs `FromString` and `schemaFromString(...)`, the errors and the options. The document module raises the parse error too, so declare it in an internal file and re-export it from the value module: `yamlError.ts` in `yaml`, and `parseError.ts` in `toml`, which also holds the private `toParseError` that three modules build it with.
- **The diagnostic module** stays a module of its own in `toml` and `yaml`, because every stage reports one diagnostic type. Its class, code schemas and the function that adds a position are declared in `internal/<fmt>Diagnostic.ts`, and `<Fmt>Diagnostic.ts` re-exports them by name. It may declare a small function of its own, as `YamlDiagnostic.isFatal`. `jsonc` has no such module: its diagnostic is `Jsonc.ParseErrorDetail`, declared in `internal/parseErrorDetail.ts`.
- **The node family.** `internal/node.ts` holds every class the parser builds, in one file, because the types are recursive. `<Fmt>Node.ts` re-exports them. The classes keep the module's prefix, and the enumerations, plain types and unions beside them drop it, except the type that has the module's own name ([the ruleset](../conventions/naming-ruleset.md#module-prefixes-on-types-and-errors)). `toml`'s date-times move the same way and drop the prefix. `markdown`'s node classes never had one, because they carry mdast's names, so they keep the names as they are.
- **The document module.** What an instance answers stays a method. `parse`, `parseResult` and the codecs become functions.
- **The edit module** holds the edit, `Range` and `applyAll`, and imports nothing of the engine. `Path` and `Segment` are there in `toml` and `yaml`, and in `JsoncNode` in `jsonc`. By subpath it is under 500 bytes in `toml` and `yaml`.[^format-wave]
- **The format options** follow the options rule of step 2, and the answer differs between siblings: `TomlFormat.Options`, which `format` and `modify` both take, `YamlFormat.FormatOptions`, because `modify` takes `Yaml.StringifyOptions`, and `JsoncEdit.FormattingOptions`, which `JsoncFormat.ModifyOptions` holds as a field.
- **A helper module folds into the module it serves.** Declare its types in an internal file and re-export them by name from the served module, because what the engine builds may not come from a public one. The types a lint rule is written against are in `internal/lintRule.ts`, where the built-in rules find them, and `YamlLint` re-exports them. In the codemod's table, `module` for each name of the helper is the served module.
- **The index re-exports nothing of `@effected/source`.** A consumer imports `LineIndex` from there. Say so in the ledger entry when the old index did.
- **Fix the format's defects first**, by step 3, and compare each fix of a reader with the code before it as well as with an oracle, over generated texts. An oracle shows a wrong reading and not a regression. [`yaml`'s order of authority](../decisions/yaml-behaviour-authority.md) says who decides when they differ.
- **Budget the value module**, and look at a small member of a module that reaches a large one. Its root import costs an esbuild consumer the whole module, so the README and the skill page name the subpath.

## Observable end state

The package's manifest has `"./*"` and every root gate passes. Its budget entries carry `absent` markers. A ledger entry records its renames, with a second one for each change the compiler cannot see, and its built-package test passes. No old name is left outside changelogs, Decisions that describe the past and the ledger.

## What conversions found

Thirty-three packages have been converted: `files` as the pilot, then `manifest`, `facts`, `telemetry`, `source` and `memfs`, then `http`, `semver`, `crypto`, `glob` and `jsonc`, then `toml` and `yaml`, then `github-commands`, `spdx`, `webhooks`, `s3`, `templates`, `jsonl`, `store`, `images` and `jwt`, then `markdown`, then `shell`, `schema-org`, `lsp`, `runtimes` and `env`, then `walker`, `commands` and `schemastore`, then `github`, then `oauth`. What each one took, the sizes and the review findings are in [the pilot's measurement](../measurements/files-pilot-conversion.md)[^pilot], [the foundation wave's](../measurements/foundation-wave-conversion.md)[^wave], [the leaf wave's](../measurements/leaf-wave-conversion.md)[^leaf-wave], [the format wave's](../measurements/format-wave-conversion.md)[^format-wave], [the small leaves'](../measurements/small-leaves-conversion.md)[^small-leaves], [`markdown`'s](../measurements/markdown-conversion.md)[^markdown], [the second leaves'](../measurements/second-leaves-conversion.md)[^second-leaves], [that of `walker`, `commands` and `schemastore`](../measurements/walker-commands-schemastore-conversion.md)[^walker-wave], [`github`'s](../measurements/github-conversion.md)[^github-wave] and [`oauth`'s](../measurements/oauth-conversion.md).[^oauth-wave] These facts are in none of them:

- A part declared under a closed `./internal/*` and re-exported by its module builds with no forgotten-export error, and a consumer's inferred types name it through the module. Dropping that re-export from the built declarations fails the consumer with `TS2883`, so the fixture does catch it.
- On macOS the fixture's scratch directory needs its real path: through the `/var` link the consumer's compile fails with `TS2883` naming `effect` itself.
- Turbo restores a hand-edited `dist` from its cache, so a red run against built output has to change `src`, or run with `EFFECTED_TEST_NO_BUILD=1` and put the files back.
- `git grep -E` with `\b` matches nothing on macOS and reports nothing. Use `git grep -w`.
- `rederive-anchors.mjs` cannot move an anchor whose symbol is gone. Edit its entry in `plugin/__test__/helpers/skill-anchors.json` by hand.
- An edit of a comment makes the build's API model stale, so build the package again before `pnpm constructs:generate`.
- The budget gate reads imports from minified code by pattern. It took the end of `shell`'s option string `"close-from"` for the `from` of an import until the pattern refused a quote, a backtick or a hyphen before the word. When the gate reports an import that the source does not have, look for a string that ends in `from`.
- Open gap: a build does not report a declaration that names a sibling's internal file. When a function of a converted sibling returns a type that the sibling does not export, the dependent's declaration says `import("@effected/<pkg>/internal/...")`, a path the sibling's manifest closes. With a flat index it was `any`, which the `inferred-any-export` check looks for, and that check does not see the new form. The sibling's own `ae-forgotten-export` is the only guard. On 2026-12-31 none of the 990 declaration files in the kit's builds named such a path. Found in `env`.
- A carrier that must keep flat names over a converted package keeps them by joining. `@effected/plugin` re-exports `schemastore`'s `CatalogEntry` and `HostedSchema`, where a flat name was both the class and its functions, so `src/schemastore.ts` exports a constant that is the class itself with the module's functions assigned onto it, and the class's type beside it. Identity, `instanceof` and decoding then hold, which a subclass or a namespace re-export does not give. Write each function's signature out, never as a `typeof <local>` member: `typeof make` reaches the built declarations as a name no entry exports, and [the forgotten-export report it causes](../gotchas/typeof-local-forgotten-export.md) is not one to suppress. A name that was a class of statics, such as `DriftPolicy`, becomes a plain object of the module's functions with a type of that name beside it, and never `export * as`: [the declaration bundler drops the namespace](../gotchas/namespace-export-dropped-beside-a-type.md). One test pins the names and call sites, and another compiles a consumer's file against the built declarations with `skipLibCheck` off. The second is needed, because the source typechecks either way.
- API Extractor renames a class that a rollup declares twice to `X_2` or `X$1`, reports it as `ae-forgotten-export`, and cannot resolve a link to a name that is both a value and a type, or to a module the carrier does not re-export. A joined name meets both. The carrier's `effected.toml` suppresses those reports with five rules: the kit's default one for `_base`, repeated because a package's own list replaces the default; one for the four renamed classes; and three for links in `schemastore`'s comments, each listing the names it covers. A rule matches the message and not the file, so the three link rules also hide a broken link in the carrier's own comments when it goes to `DocumentDiff`, to one of the six names that are both a value and a type or to a wrong member under one, or to a missing member named `FrozenVersion`, `ResolvedSchema` or `SchemaEntryInput`. Any other broken link is reported. The report is a warning and does not fail the build: `packages/plugin/__test__/re-exports.test.ts` fails on it.
- `bundledPackages` matches a specifier, not a package. `"@effected/schemastore"` does not cover `@effected/schemastore/HostedSchema`: add `"@effected/schemastore/*"` in the same commit as the importers' subpaths.
- A budget's `absent` string has to be in the package's own build. A string of an inlined kit dependency passes whatever the bundle holds.

[^module-shape]: [The module shape](../conventions/module-shape.md): its rule and where it is stated.
[^pilot]: [The pilot's measurement](../measurements/files-pilot-conversion.md): the sizes and the esbuild reproduction.
[^wave]: [The foundation wave's measurement](../measurements/foundation-wave-conversion.md): its results.
[^leaf-wave]: [The leaf wave's measurement](../measurements/leaf-wave-conversion.md): its results.
[^format-wave]: [The format wave's measurement](../measurements/format-wave-conversion.md): its results.
[^small-leaves]: [The small leaves' measurement](../measurements/small-leaves-conversion.md): its results.
[^markdown]: [The `markdown` conversion's measurement](../measurements/markdown-conversion.md): the conversion it measures.
[^second-leaves]: [The second leaves' measurement](../measurements/second-leaves-conversion.md): its results.
[^walker-wave]: [The measurement of `walker`, `commands` and `schemastore`](../measurements/walker-commands-schemastore-conversion.md): its results.
[^github-wave]: [The `github` conversion's measurement](../measurements/github-conversion.md): its sizes and steps.
[^oauth-wave]: [The `oauth` conversion's measurement](../measurements/oauth-conversion.md): what it found.
[^budget-schema]: `lib/scripts/bundle-budgets.ts`: `Budgets`, `parseBudgets` and the header.
[^budget-test]: `__test__/bundle-budgets.test.ts`: `others`, `rolldownOnly` and `assertImports`.
[^span-scanner]: `lib/scripts/span-index.ts`: `KIT_MEMBERS` and `kitNamespaces`.
[^built-package-test]: `packages/files/__test__/integration/built-package.int.test.ts`.
[^test-builds]: `lib/scripts/test-builds.ts`: its header.
