# @effected/toml

Zero-dependency TOML 1.1.0 parse/edit/format schemas: parse into plain values or a byte-exact linear CST, compute comment-preserving edits, format, modify by path, visit as a `Stream`.

Peer-depends on `effect` only. Two runtime deps: `@effected/telemetry` (which itself depends only on `effect`) and the dependency-free `@effected/source` (a regular dependency: pure, no shared-instance contract), whose `LineIndex` (default `"lsp"` rule) derives `TomlDiagnostic`'s `line`/`character`. No IO. Eighth migration; merged. **The first format package in the repo with no vendored code** — jsonc, yaml and glob all port an upstream engine with attribution; toml's engine is original work, built from the TOML 1.0.0 spec directly rather than translated from a reference implementation, then upgraded in place to TOML 1.1.0 (released 2025-12-24).

**For the full design:** → `@./okf/modules/toml.md`

Load when changing the public API, the CST shape, the hardening story, or the jsonc/yaml/toml/markdown edit-vocabulary parity convention.

## Module shape

One namespace per module: `src/index.ts` is one `export * as X` line for each of `Toml`, `TomlDateTime`, `TomlDiagnostic`, `TomlDocument`, `TomlEdit`, `TomlFormat`, `TomlNode` and `TomlVisitor`, and `package.json` publishes each at `./<Module>` and closes `./internal/*`. Rules: `@./okf/conventions/module-shape.md`, names: `@./okf/conventions/naming-ruleset.md`.

A public class that the engine or a sibling builds is declared under `src/internal/` (`dateTime.ts`, `node.ts`, `tomlDiagnostic.ts`, `parseError.ts`) and its module re-exports it by name. A class name can lose the `Toml` prefix, its schema identifier cannot: `__test__/surface.test.ts` pins every identifier, `_tag` and module's export list.

## Architecture: linear CST + semantic pass

`internal/scanner.ts` and `internal/parser.ts` produce a flat `ReadonlyArray<TomlExpression>` — one entry per top-level construct (`TomlKeyValue`, `TomlTableHeader`, `TomlArrayTableHeader`, `TomlTrivia`) — in document order. This is the **linear CST**: no tree, just a list whose expression spans tile the source exactly. That tiling is the round-trip proof — `TomlDocument.stringify()` reconstructs the source by concatenating each expression's `[offset, offset + length)` slice, and the result equals the original byte-for-byte across the full toml-test corpus. There is no separate re-serialization path to drift from the source.

`internal/semantic.ts`'s `analyze` walks that flat list a second time, resolving TOML's table/key model — implicit vs. explicit tables, array-of-tables elements, dotted-key groups, duplicate-key and table-redefinition conflicts — against an iterative navigation structure, not a recursive tree walk. `buildValue` (also in `semantic.ts`) rides the same pass to materialize the plain-JS value. `TomlFormat.modify`'s semantic index (`buildSemanticIndex`) is a third, purpose-built walk over the same expression list, because modification needs a resolution tree with insertion points, which `analyze`'s callback-only pass does not carry.

## Cycle firewall

`noImportCycles` is error-level, held by one rule: `src/internal/` throws **raw carriers** — `RawTomlError` (`{ code, message, offset, length }`, `internal/diagnostics.ts`) and `GuardExceeded` (`internal/limits.ts`) — and never imports a public module. Public modules (`Toml.ts`, `TomlDocument.ts`, `TomlFormat.ts`, `TomlVisitor.ts`) and `internal/parseError.ts` catch those throws and materialize `TomlDiagnostic.TomlDiagnostic` (deriving `line`/`character` from `offset`) plus the tagged `TomlParseError` / `TomlStringifyError` / `TomlModificationError`.

`internal/parseError.ts` is where a parse throw becomes `TomlParseError` (`toParseError`), for `Toml`, `TomlDocument` and `TomlVisitor` alike. The engine builds the node and date-time classes itself, so they are declared in `internal/node.ts` and `internal/dateTime.ts`. Nothing under `src/internal/` imports a file of `src/`.

## Hardening inventory

Malformed or hostile input fails through the typed `E` channel — never a `Cause.Die` defect, never `RangeError: Maximum call stack size exceeded`, never a hang. `MAX_NESTING_DEPTH = 256` (`internal/limits.ts`) is enforced independently on both sides of the codec, because arrays and inline tables are the only genuinely recursive value shapes:

1. **Parse side** — `internal/parser.ts`'s `parseArray`/`parseInlineTable` guard array/inline-table descent via an explicit `depth` parameter against `MAX_NESTING_DEPTH`; a bomb trips `GuardExceeded` at the opening bracket, materialized by `Toml.parse`/`TomlDocument.parse`/`TomlVisitor.visit` into a `NestingDepthExceeded` diagnostic. (`semantic.ts`'s `buildValue` needs no guard of its own — it rides the CST the parser already depth-capped.)
2. **Stringify side** — `internal/stringifyValue.ts` guards the mirror-image descent when encoding a value back to text; a bomb trips the same `GuardExceeded`, materialized by `Toml.stringify`.

**Lone surrogates fail every write and every read.** `renderString` in `internal/stringifyValue.ts` raises `LoneSurrogate` (a `TomlDiagnostic.StringifyErrorCode`) for an unpaired UTF-16 surrogate in a string or key, naming its path, because UTF-8 cannot encode one and a raw write becomes U+FFFD. `renderKey` and `renderInlineValue` take the path so `modify` and `insertTable` inherit the refusal; a diagnostic's own path rendering (`at` undefined) escapes the surrogate as `\uXXXX` instead of raising. Never fall back to writing it raw or as a `\uD800` escape (invalid TOML). The read side refuses one too: `assertValidUnicode` (`internal/scanner.ts`, run first by `parseExpressions`, so every read entry point inherits it) raises `LoneSurrogate` — in `TomlDiagnostic.LexErrorCode` as well, the one code lex shares with stringify (pinned in `TomlDiagnostic.test.ts`) — at the unpaired code unit, or `InvalidUtf8` for U+FFFD, whichever comes first; `isWellFormed` keeps a clean document to one native pass. `__test__/surrogates.test.ts` pins both sides.
3. **`TomlFormat.modify`'s path argument** is capped at `MAX_NESTING_DEPTH` explicitly (not via `GuardExceeded` — a straight length check before resolution starts), so an attacker-controlled path array cannot force unbounded navigation depth.

**Header and dotted-key nesting is deliberately not guarded the same way, because it is not recursion.** `[a.b.c...]` table headers and `a.b.c... = 1` dotted keys are parsed and navigated **iteratively** — `internal/parser.ts`'s key-path scan is a loop, and `analyze`'s `navigateHeaderPrefix`/dotted-key walk in `TomlFormat.ts` is a loop over a `Map`. A header with 5,000 segments parses and resolves fine; there is no stack to blow. Guarding it would be defending against a cost that does not exist. Know this before "fixing" header depth to match the 256 value cap — that would be over-guarding a non-recursive surface.

Defect passthrough is proven, not assumed: every `catch` block (`Toml.ts`, `TomlDocument.ts`, `TomlFormat.ts`, `internal/parseError.ts`) checks `isRawTomlError` and `isGuardExceeded` in that order and **rethrows anything else** — the engine never silently swallows a genuine programmer-error defect (e.g. a `TypeError` from `assertCap`) into a typed error channel it doesn't belong in.

## Value model

- **Four date-time classes** (`TomlDateTime`): `LocalDate`, `LocalTime`, `LocalDateTime`, `OffsetDateTime`. None subclasses JS `Date` — `effect`'s `DateTime` module has no local-only (no-offset, no-timezone) variant, so all four are `Schema.Class` value objects with real Gregorian-calendar validation (`isRealCalendarDate`, leap-year aware), a canonical `toString`, and structural equality for free from `Schema.Class`.
- **Integers split number/bigint at `±(2^53 − 1)`** (`Number.MAX_SAFE_INTEGER`/`MIN_SAFE_INTEGER`): a TOML integer within that range decodes to a JS `number`; beyond it, to a `bigint`. Both sides are bounds-checked against TOML's 64-bit integer range (`IntegerOutOfRange` on overflow, both parse and stringify).
- **The `1.0` → `1` emitter divergence**: an integral float (`1.0`, `2.0`) that fits exactly in a JS `number` stringifies as `1`, indistinguishable from a TOML integer, because JS has no way to tag a `number` as "float-typed" once it holds an integral value. Every JS TOML emitter shares this limitation — it is not a bug specific to this engine, and there is no representable fix without a wrapper type this package deliberately does not add. Integral floats past `int64` range (i.e. large enough that a `number` cannot round-trip through integer semantics) emit as TOML floats, since at that magnitude the ambiguity does not arise.

## Testing discipline: corpus + differential oracle

Two independent checks, neither a substitute for the other:

- **The vendored toml-test 1.1.0 corpus** (`__test__/fixtures/toml-test/`, toml-test `v2.2.0`, `files-toml-1.1.0` subset: 214 valid + 467 invalid cases) runs in `__test__/e2e/toml-test.e2e.test.ts` to **100% pass, no skip list**. Every valid case decodes to its expected typed value; every invalid case fails through `TomlParseError`. The corpus tree carries its own `.gitattributes` (`* -text`) scoping off the repo-root `*.toml text eol=lf` rule, because several fixtures deliberately embed bare CR / CRLF bytes to exercise line-ending handling and must stay byte-for-byte identical to upstream.
- **`smol-toml@1.7.0`** is an exact-pinned `devDependency`, imported only by `__test__/oracle.property.test.ts` as a **differential property-test oracle** (250 runs) — never a runtime dependency, never imported outside that one file. `EXPECTED_ORACLE_DIVERGENCES` is **empty**: oracle, corpus and this engine are in full three-way agreement, and the assertion pins that. Corpus and oracle disagreement, if it ever recurs, is resolved with the corpus winning (it is the spec's own compliance suite); document the divergence rather than silently picking a side.
- The hardening suite (`__test__/hardening.test.ts`, a fast-tier file despite its hostile inputs) exercises the guard surfaces in the previous section plus prototype-key handling (`__proto__` lands as an own data property, never polluting the prototype) and defect-passthrough. `__test__/toml.hostile.test.ts` holds how those inputs' cost grows (four times the input, about four times the CPU time, through `@effected/testing`'s `Growth`) and runs in the hostile tier: `pnpm test:hostile --project @effected/toml`. No test asserts an elapsed time.

## Deviations from a hypothetical "full spec + full parity" package

- **No parse options type.** `Toml.parse` takes no options — TOML 1.1.0 parsing has no knobs, unlike jsonc's error-recovery mode or yaml's multi-document handling. The 1.1.0 upgrade did **not** add a spec-version knob: the parser accepts the full 1.1 grammar unconditionally. Do not add an options parameter speculatively; add it only when a real knob exists.
- **Liberal read, conservative write.** `parse` accepts the full 1.1 grammar, but `stringify` deliberately emits 1.0 spellings (every 1.0 document is valid 1.1, so the asymmetry is safe in one direction only). Do not "modernize" the emitter to 1.1 syntax for symmetry.
- **`U+FFFD` is rejected as `InvalidUtf8`.** The replacement character is treated as evidence of lossy decoding upstream (a prior UTF-8 decode step already lost information) rather than a legal source character. This is corpus-compliant — the toml-test suite expects this — but is a deliberate deviance from the RFC 3629 letter of "any Unicode scalar value is legal," worth knowing before "fixing" it to accept literal U+FFFD. Because the parser refuses it raw, `renderString` (`internal/stringifyValue.ts`) writes U+FFFD as `\uFFFD`, so stringify, `modify` and `insertTable` output reparses; `__test__/replacement-character.test.ts` pins it.
- **Nanosecond truncation beyond 9 fractional digits.** A local time, local date-time or offset date-time literal with more than 9 digits after the decimal point truncates to 9 (nanosecond resolution); it does not round or error.
- **`TomlEdit.TomlEdit`/`TomlEdit.Range` are parity-identical to jsonc/yaml** (`{ offset, length, content }` / `{ offset, length }`); one behavior still diverges:
  - `TomlFormat.format`'s `range` filter is an **owning-expression intersection** — an edit survives if its owning expression's span intersects the requested range at all — where yaml's equivalent requires the edit to fall **fully within** the range. Do not assume the two are interchangeable when porting range-filtering logic between packages.
  - `TomlEdit.applyAll` **rejects overlapping edits as a thrown defect**, and this is no longer a divergence: jsonc, yaml and markdown all adopted the same guard, so all four format packages agree. `TomlFormat` never produces overlapping edits itself, so it only fires on hand-constructed edit arrays — which is the point: it is a programmer-error guard, not a runtime input-hardening guard.
- **`TomlVisitor` construction is eager; enumeration is streamed.** `TomlVisitor.visit` parses, runs `analyze`, and sorts the full event list into document order **before** the `Stream` starts producing — `Stream.take` still short-circuits consumption, but it cannot skip the up-front parse/analyze/sort pass the way a truly lazy visitor could skip late document sections. Do not advertise early termination as an input-size optimization for this visitor; it isn't one.

## Public surface

The namespaces of `src/index.ts`:

- `Toml` — `parseResult`, `stringifyResult` (sync `Result`, the **primitives**) and `parse`, `stringify` (`Effect`, failing with `TomlParseError`/`TomlStringifyError`, each `Effect.fromResult` over its `Result` twin behind its existing span, so the two cannot drift — kit convention, `@./okf/conventions/sync-primitive-policy.md` and `@./okf/decisions/sync-form-named-result.md`; never re-derive the engine on the `Effect` side); the codecs `FromString` (a constant), `schemaFromString(target)` and `bind(target)` → a `BoundCodec` `{ schema, decode, encode }` pre-binding both directions, each failing with `Schema.SchemaError` — thin sugar over `schemaFromString(target)` plus `Schema.decodeEffect`/`encodeEffect`, adding no error taxonomy of its own. Bind the result of the last two to a `const` on hot paths. Plus the two errors and `StringifyOptions` (the only knob: `newline`).
- `TomlDocument` — `parse`, `parseResult`, `FromString`, and the class `TomlDocument.TomlDocument`, the lossless document (`source`, `expressions`, `diagnostics`), with the methods `toValue()`, `toValueResult()` and `stringify()`.
- `TomlEdit` — the class `TomlEdit.TomlEdit`, `Range`, `Path`, `Segment` and `applyAll`: the edit vocabulary.
- `TomlFormat` — `format`/`formatToString` (pure, total), `modify`/`modifyToString` (`Effect`, failing with `Toml.TomlParseError`/`TomlModificationError`) over `modifyResult`/`modifyToStringResult`; `insertTable`/`insertTableToString` (`Effect`) over the sync primitives `insertTableResult`/`insertTableToStringResult`, which insert a new `[path]` table as one zero-length edit (placement after the deepest existing group sharing the parent prefix, from the last array-of-tables element's header onward, after directly attached trailing comments, one blank line each side; end of document when no group; reparsed before returning) and refuse with `TomlModificationError` (`TableRedefined`, `ArrayOfTablesConflict`, `DuplicateKey`, `DottedKeyConflict`, `InlineTableExtended`, `NestingDepthExceeded`, stringify codes); `Options` (the bag of `format`, which `modify` accepts too), `InsertTableOptions { after?, comments?, newline? }` (`comments: "next"` default, `"anchor"` attaches a comment run that touches the next header to the table above), `RangeLike`.
- `TomlVisitor` — `visit` → `Stream<TomlVisitor.Event, Toml.TomlParseError>` (`TableStart`/`ArrayTableStart`/`KeyValue`/`Comment`).
- `TomlDiagnostic` — the class `TomlDiagnostic.TomlDiagnostic` (`code`, `message`, `offset`/`length`, `line`/`character`) and `fromRaw`; plus the five staged error-code unions: `LexErrorCode`, `ParseErrorCode`, `SemanticErrorCode`, `StringifyErrorCode` (with `LoneSurrogate`), and the aggregate `ErrorCode`. There is no code for a trailing comma or a newline in an inline table: TOML 1.1.0 allows both.
- `TomlDiagnostic.DescribeOptions` — the option of `describe`, on the diagnostic and all three errors. `describe({ content: false })` is the code and 1-based position with nothing quoted; each error's `message` getter is `describe()`. Never put source text into any other part of the line; a new error code needs a planted-secret case in `__test__/describe.test.ts`.
- `TomlDateTime` — `LocalDate`, `LocalTime`, `LocalDateTime`, `OffsetDateTime`: the four date-time value classes.
- `TomlNode` — the CST node classes, which keep the prefix as one family: `TomlKey`, `TomlString`, `TomlInteger`, `TomlFloat`, `TomlBoolean`, `TomlDateTimeLiteral`, `TomlArray`, `TomlInlineEntry`, `TomlInlineTable`, `TomlKeyValue`, `TomlTableHeader`, `TomlArrayTableHeader`, `TomlTrivia`; and `KeyKind`, `StringStyle`, `ValueNode`, `Expression` beside them.

## Working here

```bash
pnpm vitest run packages/toml/__test__   # this package's tests
pnpm build --filter @effected/toml
pnpm bundle:budgets                      # the two `Toml.parse` budgets are in lib/configs/bundle-budgets.json
```

Tests live in `__test__/`, use `@effect/vitest`, and assert with `assert.*` — never `expect`.

The bundler's default config carries one narrow API Extractor suppression: `{ messageId: "ae-forgotten-export", pattern: "_base" }`, covering the heritage symbols synthesized by inline class factories — the largest such count in the repo, tracking the package's larger class surface. Never widen it. (For the current number, count `_base` in `dist/prod/issues.json` after a build; it moves with every class added, so it is not recorded here.) `package.json` stays `"private": true` — the bundler emits the publishable manifest.
