# Effect v4 house style

The rules that make the code read as one hand's work. Each rule is stated
once here (or linked to the page that owns it); when writing new code, match
these before inventing a local convention.

## Module layout

- **One PascalCase file per public concept; the file name IS the API name.**
  `SemVer.ts` exports `SemVer`. No generic suffixes (`SemVerParserLive.ts`),
  no one-class error files — an error class rides in the file of the concept
  that raises it.
- **A module exports plain names.** Its types, constructors, combinators,
  guards, service class, schema classes and errors are each a named export.
  Write free functions, declared under their public names. Never write a class
  that holds only statics, or an object literal that serves as a namespace: a
  bundler keeps every member of a container it keeps, and drops the unused
  exports of a module. Rolldown drops them through the index too; esbuild does
  so only when the consumer imports the module's subpath.
- **Only entry files re-export**: `src/index.ts` and the package's special
  entries, such as the file behind `./testing`. Each holds one
  `export * as X from "./X.js";` line per module, in the order your formatter
  gives, and no other export. A consumer then writes `SemVer.SemVer`,
  `Git.layer`. Every other module imports explicitly from the defining module. A
  barrel anywhere else is forbidden.
- **Publish a subpath per module.** Add `"./*": "./src/*.ts"` to `exports` and
  close the internals with `"./internal/*": null`. A consumer can then load one
  module without the index. A module that reaches an optional peer or a heavy
  dependency is published under its subpath only, and nothing in the index
  reaches it. Code that needs the Node or Bun runtime is reached through the
  package's `./node` and `./bun` entries, and nothing in the index reaches it
  either.
  A PascalCase export key is a module; a lowercase one (`./testing`, `./node`)
  is a special entry with an explicit key of its own.
- **Import Effect modules by subpath in the source you publish.** Write
  `import * as Schema from "effect/Schema"`, not
  `import { Schema } from "effect"`. With esbuild, a consumer that imported one
  member of a small library bundled to about 3.6 times the size with root imports
  (about 912 KB against 250 KB); rolldown gave the same size for both. One
  dependency of yours left on the root costs its consumers too. Functions the
  root exports itself (`pipe`, `flow`) may stay on it. This is for library
  source: application code, tests and examples such as the ones in these pages
  may import from `"effect"`.
- **`src/internal/` holds the engine; `index.ts` never exports from it.**
  Composition-only packages own no `internal/` at all — "no engine, only
  composition" is a legitimate shape.
- **The cycle firewall**: the internal engine throws/returns raw untyped
  carriers (`{ code, message, offset, length }` records, plain `Error`
  subclasses); the facade catches, triages with ordered `isX` guards, and
  materializes the public Schema classes. The dependency edge runs facade →
  engine only. Sanctioned exception: the engine may import leaf value
  classes with no outward edges (a node class that imports only `effect`).
- **File splits can be load-bearing for bundles, not just readability**: two
  sibling modules that must not drag each other's dependencies (config vs
  SQLite) simply never import each other — document that the split is
  deliberate.
- **Never spell a control character where a bundler can print it raw.** A
  bundler may write the escape `\0` or `\x1b` in a template, or most C0
  escapes in a string, as the raw byte, and a NUL makes git treat a committed
  bundle as binary. Build the character at run time
  (`const NUL = String.fromCodePoint(0)`, then `` `${a}${NUL}${b}` ``), and give
  a sentinel that needs no control character a private-use code point such as
  U+E000. A regular expression literal and a `String.raw` template are printed
  as written, and are safe. This keeps the source clean; it does not keep
  every bundle clean, because a minifier may fold the run-time call back into
  a literal and print that raw. `effected action build` escapes such bytes in
  the bundles it writes; with another bundler, check the output.
- **A control-character neutralizer is a code-point loop, not a regular
  expression.** Biome's `noControlCharactersInRegex` fires on a control
  character in a regular expression literal, and also on the escape in a
  string passed to `new RegExp`, such as `new RegExp("[\\u0000-\\u001f]")`.
  Walk the string with `for (const ch of text)`, test `ch.codePointAt(0)`
  against the ranges you reject, and build the output from the characters you
  keep.
- **Each file defines the control characters it needs.** The kit has no shared
  `NUL`/`ESC`/`DEL` module. A one-line `String.fromCodePoint` constant is
  cheaper than the dependency edge a shared home would add to every package
  that needs one. The copies need no common source to stay right: the kit's
  root `__test__/bundle-safe-literals.test.ts` checks every source for a
  control character a bundler could print raw. In your own repository, keep the
  constant beside the code that uses it the same way.

## Naming

- **A function is a bare verb inside its module.** A caller reaches it through
  the module's namespace (`AtomicFile.write`, `Git.layer`), so do not repeat
  the module's name in it. The module's main class shares the module's name.
  An operation on a decoded instance may be an instance method; an operation
  with no instance counterpart is an exported function, built with
  `Function.dual` when data-first and data-last calls both earn their place.
- **Copy a class instance by spreading it.** A transform that must preserve
  every field but one is `X.make({ ...x, field: next })`, never a hand-listed
  literal that drops whatever field is added next — see [Schema](schema.md).
- **A Schema or Data class stays a class in its module**, and member placement
  follows one rule. Anything that **operates on an already-decoded instance** is
  an instance method. Constructors, parsers (`parse` / `parseResult`; see
  [Schema](schema.md) before you name one `make`), decoders, combinators and
  predicates on raw inputs are functions in the module. A static stays only
  when it is bound to the class, because it needs `this` or the class's own
  identity. Never give a static the same name as an instance method: API
  Extractor cannot resolve a `{@link}` to either.
- **A service's shape interface is `Shape` in its module** (`VersionCache.Shape`),
  and `<Concept>Shape` where the package exports flat names (`ConfigFileShape<A>`). **Options records are `<Concept>Options`**, all
  fields `readonly`, non-obvious defaults documented per field.
- **Errors are `<Concept><FailureNoun>Error`** — never `Exception`, never
  `Failure`. Structured code fields get a parallel `<Concept><Stage>ErrorCode`
  literal-union schema.
- **Per-operation failure unions are type-only aliases named
  `<Operation>Error`** (`ConfigLoadError = A | B | C`), each with TSDoc
  stating exactly what is excluded and why. A type-only union costs nothing
  and is not a namespace object.
- **A string codec is named `FromString`**, a constant exported beside its class
  and typed `Schema.Codec<Self, string>`.

## Typed error taxonomy

- **An error lives in the module that raises it** and is reached through that
  module's namespace. One name has one home: never export an error both flat
  and through a namespace.
- **Never a free-form `reason: string` field.** The token appears in TSDoc
  `@remarks` only as the anti-pattern being named. A `reason` field typed
  as a `Schema.Literals` union (glob, lockfiles, tsconfig-json do this) is
  fine — the rule bans free-form strings, not the field name; new code should
  still prefer the `<Concept><Stage>ErrorCode` naming below. Structured
  diagnostics carry a positional core:
  `code` (literal union), `message`, `offset`/`length`, `line`/`character` —
  the same shape across every format package, deliberately.
- **Foreign failures ride in `cause: Schema.Defect()`**, never stringified —
  the original `Error` instance survives to the consumer. Schema issues ride
  in `issue: Schema.Defect()` (v4 exposes no `Schema` for `Issue`; say so in
  the remarks). Normalize `SchemaError` to a domain error at the boundary
  with `Effect.catchTag("SchemaError", ...)`.
- **`message` is always a getter derived from structured fields at read
  time** — never a stored, preformatted string.
- **Failure vs defect, the house line**: malformed *input* fails through the
  typed error channel, always (see [hardening untrusted input](untrusted-input.md)); bad *wiring*
  (an invalid namespace at layer construction, a NaN depth cap) dies as a
  defect, deliberately, and gets a regression test asserting it dies. A
  recoverable environmental failure (missing directory) must surface typed
  even when the underlying platform API would defect — never `orDie` it away.
- **Caller-supplied callbacks**: decide absorb-vs-defect by one rule — does
  the callback's RESULT participate in the operation's outcome? A migration
  `up` or a `validate` (yes) stays a defect on throw — a contract violation;
  a fire-and-forget event hook (no — `Effect<void>`, discarded) is absorbed
  and `logDebug`'d. Wrap callback invocation in `Effect.suspend` so a throw
  during construction dies the same way as one during execution.
- **Decorators widen, never flatten**: a wrapper over a codec/service is
  generic in the inner error and returns `Inner<E | NewError>` — the inner
  error type survives in the union.
- **A parse failure carries an ARRAY of diagnostics** even when only one is
  populated today — the array is the cross-package contract.

## Sum types: a domain-named discriminant on `Schema.Class` variants

The kit's model for a sum type — `@effected/github-actions`'
`InstalledPackageManager` is the precedent — is two (or more) `Schema.Class` variants carrying
`Schema.tag` on a **domain-named** discriminant (`source`, not `_tag`),
unioned via `Schema.Union`. Narrowing needs no ceremony
(`x.source === "tool-cache"` narrows), `Schema.tag` auto-fills the
discriminant in `make` so a double cannot mint a mismatched variant, and an
impossible state becomes unrepresentable rather than guarded, so an
`Effect.die` guard and its test can go. Prefer this over
one class with `optionalKey` fields plus a prose invariant.

Two adoption traps: the union's
inherited `make` typechecks against **both** variants and yields a
confusing two-branch error — construct the variant classes; and
`Partial<Variant>` includes the auto-filled tag field, so overrides-style
doubles want `Partial<Omit<typeof Variant.Type, "source">>`. The
`Schema.tag` mechanics live in [Schema](schema.md); load it before you
put a discriminator on a class.

## API surface and TSDoc

- **Every exported symbol carries `@public`; everything in `internal/`
  carries `@internal`.** The inline class-factory + scoped `_base`
  suppression idiom that keeps API Extractor at zero warnings is owned by
  [class-factory bases and links](../../effected-tool/references/api-extractor-bases.md) — a package with no class factories carries
  no suppression at all.
- **`@remarks` record WHY, not what** — including naming the anti-pattern the
  shape rules out ("a flattened `reason: String(e)` loses the cause") and the
  looks-right-but-isn't traps. Signature restatement is noise.
- **`@example` blocks are runnable and minimal**: pure APIs end with
  `console.log` and a `// =>` comment showing the literal output; boundary
  APIs show the layer-composition shape instead.
- **The bind-to-a-const warning is boilerplate, verbatim, on every
  factory**: any schema-producing or layer-returning function's TSDoc repeats
  the house phrase — each call mints fresh derivation/memoization identity;
  bind the result to a `const` or the resource builds twice. Consistent
  wording beats novel prose.

### When misuse is SILENT, document the wrong spelling and what it cost

For any API whose wrong call sequence **typechecks, runs, and reports
success**, "here is the right way" documentation does not work: the reader
already believes they know the shape. **Spell out the wrong sequence literally,
state what it cost concretely, and name the consumer that hit it.** The test for
whether an API qualifies: **would the wrong call go green?**

Before you document an upsert-shaped, ordering-sensitive or otherwise
silently-misusable API, load
[silent-misuse-docs.md](house-style/silent-misuse-docs.md): it walks the three
ingredients through a worked example. A docstring that only describes the right
shape never collides with the reader's plan, so the bug ships again.

## Services and layers

The mechanics live in [services and layers](services-layers.md); the house habits:

- **A service is a `Context.Service` class with an empty body**, and its
  layers and helpers are plain exports beside it in the same file: `Git.Git`,
  `Git.layer`, `Git.layerTest`. Declare them after the class they build.
  Naming: `layer`, `layerTest`, `layerWith`, `layerFromConfig` — never
  `Default`/`Live`.
- **`Layer.unwrap(Effect.gen(...))` is the idiom** for a layer that must read
  an ambient service before constructing its own value.
- **Composition vocabulary**: `Layer.mergeAll` for independent siblings,
  `Layer.provideMerge` to satisfy AND expose, `Layer.provide` to satisfy
  without exposing.
- **Require core contracts in `R`; never own a platform backend.** No module
  the main entry reaches has a `node:` import: code that needs Node sits behind
  the `./node` entry. Platform packages appear only as devDependencies for
  integration tests, and the consumer provides one platform layer at the edge.
- **Test layers provide their platform internally** (`Layer.provide`, not
  merge) so `R = never` by construction, not by cast — pin it with a test
  comment: "if this fixture ever needs a platform import, the layer stopped
  doing its job."
- **Ambient identity over parameters**: when two sibling layers must agree
  on an identity string (a namespace), the second reads it from the ambient
  service the first established — never a second string parameter that can
  drift. Pin the absence of the parameter with a regression test.

## Test organization

The false-green catalogue and `@effect/vitest` mechanics live in
[effect-testing](../../effect-testing/SKILL.md); the house habits:

- Tests in `__test__/`, never co-located: `*.test.ts` units at the top,
  `integration/*.int.test.ts`, `e2e/*.e2e.test.ts`. `it.effect` is the default
  mode.
- **`assert.*` for new Effect tests in the kit and in repos that follow its
  style.** A repo with an established `expect` style keeps it: follow it, and do
  not sweep existing tests (see [effect-testing](../../effect-testing/SKILL.md)).
- **Shared setup is one top-level `layer(...)((it) => {...})` per group** —
  not `Effect.provide` repeated per test body. Sanctioned deviation: when
  fixtures genuinely differ per test (different files on disk per case), a
  `layerFor(...)` helper per test is correct — but say so.
- **Fakes, not mocks — and fakes deliberately missing methods.** A read-only
  fake filesystem implements exactly the operations the read path uses, so a
  test that unexpectedly writes fails loudly. Document each fake's
  restriction where it is defined.
- **Shared guard-case fixtures**: one exported case-matrix function
  (`filenameGuardCases`) consumed by every module with the same option, so a
  new rejected shape is added once and pins every guard.
- **Property tests state the invariant as a sentence** ("round-trips
  decode(encode(v))") over the class schema as the arbitrary; comments cite
  the review/bug that motivated an exact bound.
- **Corpus/compliance suites are loop-generated** (one `it.effect` per corpus
  file, name = relative path) and FIRST assert the corpus walk found the
  expected counts — a silently-empty walk is a false green.
- **A differential oracle is one pinned devDependency imported by exactly
  one test file**, with the tiebreak written down: the spec corpus wins on
  disagreement.
- Integration tests assert on real side effects at the joined path, never an
  echoed option value — and include the "naive composition" control proving
  the defect the package exists to prevent.

## Observability posture

Details in [observability](observability.md); the house numbers:

- **`Effect.fn("Concept.op")` on every fallible public boundary; nothing
  else.** Pure/total helpers are plain functions; never-failing service
  methods are plain arrows; internal helpers shared by public spans are NOT
  wrapped, with a comment stating the caller already opened the span.
- **Log density is near zero.** The one sanctioned `Effect.log*` shape in a
  library is `logDebug` recording a deliberately absorbed defect. No
  metrics in libraries — those belong to boundaries apps own. Libraries stay
  telemetry-agnostic; apps compose OTel at the edge.
- A consumer-facing event stream (a domain `PubSub`) is a FEATURE, not the
  observability channel — keep it separate from spans and say so in TSDoc.

## Related pages

- [Schema](schema.md) — Schema depth: Class-vs-Struct, optionality, make-vs-new, brands, and its house-style reference for Schema-specific patterns. Load it before you write or change a schema.
- [services and layers](services-layers.md) — the memoization discipline and layer mechanics. Load it before you compose layers.
- [effect-testing](../../effect-testing/SKILL.md) — the false-green catalogue. Load it before you trust a green suite.
- [class-factory bases and links](../../effected-tool/references/api-extractor-bases.md) — the `_base` idiom and `{@link}` rules. Load it when the build reports an `ae-*` code.
- [hardening untrusted input](untrusted-input.md) — input hardening. Load it before a parser takes untrusted text.
- `effected-packages` — what the kit ships. Load it before you write a capability the kit may own.

## Additional resources

- [references/silent-misuse-docs.md](house-style/silent-misuse-docs.md) — the three ingredients of a docstring for an API whose wrong use goes green, with the `GitBranch.upsert` worked example. Load when: documenting an upsert, a multi-step sequence, or any API where the wrong call order typechecks and reports success.
