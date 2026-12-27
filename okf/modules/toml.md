---
type: Module
title: toml
description: TOML 1.1.0 parsing, editing and formatting as pure Effect Schema classes on a from-scratch engine.
status: stable
x-okfit-kind: package
resource: ../../packages/toml
tags:
  - dx
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: c2a776a3c8c11aaf
---

# toml

## Purpose

`@effected/toml` is TOML 1.1.0 as pure Effect schemas on a from-scratch, Effect-native engine: parse, stringify, Schema integration, a lossless CST, edit-in-place, a formatter and a visitor. It is a full-parity format sibling of [jsonc](jsonc.md), [yaml](yaml.md) and [markdown](markdown.md), sharing their surface contract — see [toml is a full-parity package built from scratch](../decisions/toml-full-parity-from-scratch.md) for why both halves of that sentence were deliberate. `smol-toml` appears only as a devDependency differential-test oracle, never as a runtime dependency.

## Tier and dependency posture

[Pure tier](../glossary/library-tier.md): `effect` is the only peer, and the runtime dependencies are [`@effected/telemetry`](telemetry.md) (which itself depends only on `effect`) and [`@effected/source`](source.md), taken as a **regular dependency** because it is pure, has no dependency of its own and carries no shared-instance contract (the [peer discipline](../conventions/peer-dependency-discipline.md) admits exactly that case). No IO, no services, no layers, no `R` — all inputs are strings, all outputs are values, documents, edits, streams or typed errors. `smol-toml` is pinned exact as a devDependency only, imported solely by the oracle test file. `"sideEffects": false`.

## Architecture: linear CST plus semantic pass

TOML's syntax is flat — a linear sequence of key-value lines and `[table]` / `[[array-of-table]]` headers — while its semantics form a tree derived from those headers. The engine honors the split rather than papering over it:

- **scanner → recursive-descent parser → lossless linear CST**: a flat list of expression nodes whose spans **tile the source exactly**, each carrying attached trivia.
- **A separate semantic pass** walks that list to build the logical table tree, enforcing TOML's redefinition rules — table redefinition, dotted-key collision, appending to inline tables, array-of-tables interleaving — and emitting typed diagnostics with line, column and range.
- Value parse is CST → semantic pass → plain values; edit and format operate on the linear CST as text splices; the visitor streams events from the semantic walk.

The exact tiling is the round-trip proof: document stringify reconstructs the source by concatenating each expression's slice, so there is no separate re-serialization path to drift from the source. A tree-shaped CST like jsonc's was rejected: TOML's dotted keys, out-of-order headers and array-of-table headers scatter one logical node across non-contiguous source spans, so a tree CST would make edit and format fight the format. Two separate engines — a fast lossy value parser plus a CST layer — were rejected too, since there would be two grammars to keep in sync with no throughput requirement justifying it. Modification runs a **third** walk over the same expression list, purpose-built, because it needs a resolution tree with insertion points that the semantic pass's callback-only walk does not carry.

## Module layout

One concern per file, mirroring yaml's layout: a value facade (`Toml.ts`), the four datetime classes, the lossless document, the CST node classes, the edit vocabulary, format, visitor and diagnostics, with the engine under `src/internal/`. `src/index.ts` is the only barrel.

`noImportCycles` is error-level, held by one rule: `src/internal/` throws **raw carriers** — a raw error record and a guard-exceeded signal — and never imports a public module. The public modules catch those throws and materialize `TomlDiagnostic` (deriving `line`/`character` from `offset`) plus the tagged errors. The derivation is `@effected/source`'s `LineIndex` under its default `"lsp"` rule (`\n`, `\r\n` and a bare `\r` end a line, which is TOML's newline grammar and an LSP client's), built once inside `TomlDiagnostic.fromRaw`: every parse, stringify and modify path materializes at most one diagnostic, so one table per call is one per parse, and the public `fromRaw(source, raw)` signature is unchanged. An offset at the `\n` of a `\r\n` reads as the end of its line, where the hand-rolled loop this replaced answered `character: -1`. `TomlDiagnostic` satisfies `source`'s `SourceDiagnostic` (and so `SourceLocation`) structurally; a type-level test pins it. The one sanctioned exception is that the engine may import the CST node classes and the four datetime value classes, because both are leaves that import only `effect` (and, for the nodes, the datetimes), so importing them from `internal/` cannot close a cycle back into the facade. Defect passthrough is proven, not assumed: every `catch` in the facade tests for the two raw carriers and rethrows anything else, so a genuine programmer-error defect is never silently swallowed into a typed error channel it does not belong in.

## TOML 1.1.0

The engine parses TOML 1.1.0, and there is **no version option** (see [Implementation notes](#implementation-notes)). The relaxations that matter when reading the grammar: `\e` (U+001B) and `\xHH` escapes, with `\xHH` deliberately bypassing the control-character ban the same way `\u`/`\U` already did; newlines and comments inside inline tables via a shared value-gap production, plus a trailing comma in inline tables; and optional seconds in times, with the secfrac group nested inside the seconds group per the ABNF, so `07:32` is valid and `07:32.5` is invalid (an absent seconds group materializes as `0`). Unicode bare keys are **not** in released 1.1 — they were dropped before release and are not implemented here.

**Liberal read, conservative write.** `stringify` keeps 1.0.0 spellings: seconds always emitted, no `\e` or `\xHH`, no trailing comma, single-line inline tables — every emitted document is therefore valid under both specs. The asymmetry is deliberate and safe in one direction only; do not "modernize" the emitter for symmetry. Document round-tripping preserves 1.1 spellings regardless, because it replays source text — only *value* stringify normalizes.

## Value model

Effect Schema classes throughout. **Datetimes** are four `Schema.Class` value objects, none subclassing JS `Date` — Effect's `DateTime` module has no local-only (offset-free, timezone-free) variant, and a `Date` subclass cannot faithfully carry a timezone-free value; they validate against the real Gregorian calendar, leap years included, and get structural equality for free. **Integers** split at `±(2^53 − 1)`: within that range a TOML integer decodes to a JS `number`, beyond it to a `bigint`, with both sides bounds-checked against TOML's 64-bit signed range on parse and on stringify. **Floats** are `number`, honoring TOML's `inf` and `nan` spellings; an integral float emits as an integer because JS cannot tag a `number` as float-typed once it holds an integral value, and an integral number past int64 range emits as a TOML float so the output re-parses — there is no representable fix without a wrapper type this package deliberately does not add, and every JS TOML emitter shares this limitation. The divergence from smol-toml's `Date`-subclass API is deliberate; consumers map at their own boundary rather than drop-in swapping.

## Hardening

Malformed input **always fails through the typed channel** — never a defect, never a hang. Arrays and inline tables are the only genuinely recursive value shapes, so a shared depth cap is enforced independently on both sides of the codec — parse descent and stringify descent — plus an explicit length check on the modification path's caller-supplied key path, so an attacker-controlled path array cannot force unbounded navigation. **Header and dotted-key nesting is deliberately not guarded, because it is not recursion**: table headers and dotted keys are parsed and navigated iteratively, so a header with thousands of segments resolves fine with no stack to blow — guarding it would defend against a cost that does not exist.

The remaining guards: prototype-pollution keys are neutralized (TOML keys are attacker-controlled, and `__proto__` would otherwise land as an own data property); control characters are rejected in strings and comments per spec, with escapes the deliberate carve-out; escape code points are validated against the surrogate range and the Unicode maximum; fractional seconds truncate beyond nanosecond precision rather than rounding or erroring. **U+FFFD is rejected** as evidence of a lossy upstream decode — corpus-compliant, but a deliberate deviance from the RFC 3629 letter that any Unicode scalar value is legal, costing a genuine U+FFFD scalar in string input. The semantic pass distinguishes two cases the redefinition rules can conflate: a header **passes through** dotted-created intermediate tables legally, while a header **landing** on a dotted-created table is illegal.

**Every write path and every read path refuses a lone surrogate.** A JS string can hold an unpaired UTF-16 surrogate; TOML text is UTF-8, which encodes scalar values only, and a `\uD800` escape is invalid TOML, so a raw write would become U+FFFD and the file would stop round-tripping to the value. The stringifier's string and key renderer raises `LoneSurrogate` (in `TomlStringifyErrorCode`, so in `TomlErrorCode`) with the path of the offending string or key, and every write path inherits it: `Toml.stringify` / `stringifyResult`, the `TomlFromString` encode, `schema()` and `bind()` encode, `TomlFormat.modify` and `TomlFormat.insertTable`, and config-file's `TomlCodec.stringify` downstream. A well-formed pair passes. Diagnostic text renders the surrogate as a `\uXXXX` escape instead of raising again. The read side refuses one in the source string with the same `LoneSurrogate` code (also in `TomlLexErrorCode`, the one code the lex and stringify stages share), positioned at the unpaired code unit, before any scanning: no UTF-8 decode produces one, so it only reaches the parser from a string built in memory, and a value parsed from it could never be written back. When the document also holds U+FFFD, whichever comes first is reported.

## Testing

`@effect/vitest`, `assert.*` — never `expect` — with tests in `__test__/`. Three families, none a substitute for another:

1. **The compliance gate**: the BurntSushi toml-test 1.1.0 corpus, vendored as committed plain files pinned to a recorded upstream ref, passing in full with **no skip list**. Byte-exact round-trip is proven over every valid corpus file; the corpus tree carries its own `.gitattributes` disabling text normalization, because several fixtures deliberately embed bare CR/CRLF bytes and must stay byte-identical to upstream.
2. **Differential property tests** against the exact-pinned `smol-toml` oracle, asserting parse agreement modulo the documented value-model divergence — the expected-divergence set is **empty**, and the assertion pins that. Should corpus and oracle ever disagree, the corpus wins (it is the spec's own compliance suite), and the divergence gets documented rather than silently resolved.
3. **Hand-written suites** for what the corpus cannot see: CST fidelity, edit/format/visitor behavior, the datetime classes, and a hostile-input suite exercising every guard above plus defect passthrough.

Corpus comparison is structural, not textual: expected datetime strings are re-parsed through the scanner's own classifier and compared with `Equal.equals`; integers are BigInt-compared. `smol-toml` never appears outside that one oracle test file and never in `dependencies`.

## Consumer seam

`TomlCodec` implements `config-file`'s `ConfigCodec` over this package's parse and stringify, living inside `@effected/config-file` as one of four free-standing codec exports, served from its `./toml` subpath and reached through an optional `workspace:^` peer, so only a consumer that imports that subpath installs this package. **Nothing in toml knows about config-file**: the edge points config-file → toml, and this package stays a pure, unaware format package.

## Implementation notes

- **Parse has no options class.** TOML parsing has no knobs, unlike jsonc's error-recovery mode or yaml's multi-document handling, so only the stringify direction carries an options surface. A spec-version knob was considered and rejected — it would fork the grammar, the corpus and every error-code union to serve no identified consumer. Do not add an options parameter speculatively.
- **The edit vocabulary is parity-identical** to its jsonc, yaml and markdown counterparts, and `applyAll` rejects overlapping edits as a defect like all four siblings do — a programmer-error guard on hand-constructed arrays, since format never produces overlapping edits itself. One behavior still diverges: `TomlFormat.format`'s range filter uses **owning-expression intersection**, where yaml's equivalent requires the edit to fall fully within the range — do not assume the two are interchangeable when porting range-filtering logic.
- **`Result` is the primitive.** `parseResult` and `stringifyResult` hold the engine, as do `TomlDocument.parseResult`, the instance `toValueResult` and `TomlFormat.modifyResult` / `modifyToStringResult`; the `Effect` forms are `Effect.fromResult` over them behind their existing spans, so the two cannot drift. Never re-derive the engine on the `Effect` side — per the [sync primitive policy](../conventions/sync-primitive-policy.md). Every parse path (`Toml`, `TomlDocument`, `TomlVisitor`) materializes engine throws through one internal `toTomlParseError`, so the same input fails identically through each.
- **`TomlFormat.insertTable(text, path, entries, options?)`** inserts a new `[path]` table as **one zero-length edit**, every existing byte kept, with `insertTableToString` and the sync primitives `insertTableResult` / `insertTableToStringResult` beside it (the `Effect` forms are `Effect.fromResult` over them). `entries` render through the stringifier, so nested plain objects become `[path.sub]` sections and arrays of plain objects `[[path.sub]]`. Placement: after the last section of the deepest existing group sharing the new table's parent prefix (the parent's own section, its siblings and their descendants), falling back one segment at a time; under an array of tables only sections from the last element's header onward count; with no group, the end of the document. The edit lands after the anchor section's directly attached trailing comment lines (a comment run ended by a blank line or the end of the document); a comment run that runs straight into the next header belongs to that header and stays below the new table. One blank line separates it on each side, none added where one is already there, none at the start of an empty document. `TomlInsertTableOptions { after?, comments?, newline? }`: `after` names a table by key path and puts the new one after it and every table beneath it; `comments` decides the one ambiguous comment run, one that touches the next header with no blank line either side — `"next"` (the default) leaves it with that header, `"anchor"` attaches it to the table above so the new table goes after it; `newline` overrides the inherited dominant newline. Refusals are `TomlModificationError` diagnostics: `TableRedefined`, `ArrayOfTablesConflict`, `DuplicateKey`, `DottedKeyConflict`, `InlineTableExtended`, `NestingDepthExceeded` and the stringifier's codes (`LoneSurrogate` included). The output is reparsed and the table looked up at `path` before it is returned, so a success is proven, not assumed.
- **An error renders without its content through `describe({ content: false })`** (#1778). `TomlParseError`, `TomlStringifyError`, `TomlModificationError` and `TomlDiagnostic` each have `describe(options?: TomlDescribeOptions)`, and each error's `message` getter is `describe()`, so the two cannot drift and the default text is unchanged. With `content: false` the diagnostic's `message`, the only part that can quote the source or a key, is left out, and what remains is the code and the 1-based position. The rule is structural, not a filter over message text, so a new code or a reworded message cannot leak. A stringify failure has no source and a modification failure materialized at offset 0 with length 0 points nowhere, so both render the code alone rather than a false `1:1`. A method on the error and not a parse option, because parsing has no knobs and the reporter, not the parser, knows who will read the text. `describe.test.ts` raises every read, stringify and semantic code from an input holding a planted secret, in a `Record` over the code unions so a new code does not compile without a case. Not covered: the error object itself (its `message` and `diagnostics` keep the text) and the `SchemaError` of the schema factories, which folds `message` in.
- **`bind(Target)`** returns `{ schema, decode, encode }`, thin sugar over `schema(Target)` with **no new error taxonomy**; it lands identically in jsonc, yaml and toml, so the bound-codec shape joins the parity surface, with yaml's single-document restriction the sole cross-package asymmetry. Schema-producing, like `fromString` and `schema` — bind the result to a `const` on a hot path.
- **Recursive `Schema.suspend` references are typed `Schema.Codec<T>`.** `Schema.Schema<T>` leaves services `unknown` and breaks decode.
- **`TomlVisitor` construction is eager; only enumeration is streamed.** It parses, analyzes and sorts the full event list into document order before the stream produces anything; `Stream.take` still short-circuits consumption, but it cannot skip the up-front pass — do not advertise early termination as an input-size optimization for this visitor.

## Observability

Named `Effect.fn` spans on the public fallible boundaries only. No per-node instrumentation inside the scanner, parser or semantic pass. No metrics; telemetry-agnostic.

## Build

Scaffolded from a pure sibling. The Schema class factories need the narrow `_base` suppression, one entry per class factory and no wider — this package carries the largest such count in the repository, tracking its larger class surface.
