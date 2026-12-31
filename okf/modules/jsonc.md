---
type: Module
title: jsonc
description: JSONC parsing, editing and formatting as Effect Schema classes, with RFC 8785 fingerprints.
status: stable
x-okfit-kind: package
resource: ../../packages/jsonc
tags:
  - dx
sources:
  - id: owner-unicode
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-28T00:00:00Z
  - id: issue-1121
    resource: https://github.com/spencerbeggs/effected/issues/1121
    title: "jsonc: a lenient JsoncFingerprint canonicalization mode (bigint, undefined, toJSON)"
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-31T04:07:11Z
x-okfit-integrity:
  generated:
    body: f7561ba7d1b344a9
---

# jsonc

## Purpose

`@effected/jsonc` is zero-dependency JSONC (JSON with Comments) parsing, editing and formatting as Effect schemas. All inputs are strings; all outputs are values, edits, streams or domain errors. Four things define its shape: a vendored zero-dependency scanner/parser core, an **edits-not-mutations** model (byte-minimal edits that preserve comments and whitespace — the whole value proposition over a `JSON.parse`/`stringify` round trip), a parent-pointer-free AST, and a single aggregate parse error. It is the reference template for [yaml](yaml.md): the two share a structural vocabulary bound by the [jsonc/yaml parity convention](#jsoncyaml-parity-convention).

## Dependency posture

`effect` is the only peer, no `@effect/platform*` imports, no `node:` imports, and two outbound `@effected` edges, both **regular dependencies**: [`@effected/source`](source.md), and [`@effected/telemetry`](telemetry.md) for the guarded `CauseMessage.fromUnknown` read. The edges are sound only because both are pure, neither has a dependency of its own and neither carries a shared-instance contract, which the [peer discipline](../conventions/peer-dependency-discipline.md) admits as a regular dependency. `config-file` and `workspaces` depend on this package, never the reverse. `"sideEffects": false`.

## Module layout

The package has [the module shape](../conventions/module-shape.md): `src/index.ts` is one `export * as X` line for each of its six modules, and the manifest publishes each at its own subpath and closes `./internal/*`. `Jsonc.ts` parses and stringifies and holds the string codecs, with the option and error vocabulary of both; `JsoncNode.ts` is the recursive AST node plus `Path` and `Segment`; `JsoncEdit.ts` is the edit class, `applyAll` and the `Range` and `FormattingOptions` an edit entry point takes; `JsoncFormat.ts` formats white space and modifies by path; `JsoncVisitor.ts` is the SAX stream; and `JsoncFingerprint.ts` is RFC 8785 canonical JSON plus SHA-256 content fingerprints (see [Fingerprinting](#fingerprinting-canonical-json-and-content-hashes)). `internal/` holds the private engine: the scanner, the recursive-descent parser, a scanner-based navigator, the shared `skipBalancedValue`, and `limits.ts`. It also holds two public classes that a facade module re-exports by name, because a sibling builds them through a function that is not public: `internal/node.ts` (the node, beside the parser's `makeNodeUnsafe`) and `internal/parseErrorDetail.ts` (the detail, beside `toDetails`). `JsoncFormat` is its own module rather than part of `Jsonc` so that `Jsonc` stays small and the jsonc and yaml surfaces stay structurally symmetric. The engine is **vendored** — ported with attribution to Microsoft's `jsonc-parser` design (MIT), house policy for format packages: vendor and attribute, never take a runtime dependency.

## Engine/facade split

`noImportCycles` is error-level, so the split is structural rather than stylistic — see [the engine/facade split is a cycle firewall](../decisions/jsonc-engine-facade-split.md). The engine returns raw records (`{ code, offset, length }` parse errors, `_tag`-discriminated navigate results); the facade, with `internal/parseErrorDetail.ts`, materializes `Schema.Class` types and tagged errors from them, deriving each detail's `line`/`character` from its `offset` against the source text — offsets are the engine's single positional currency, and the scanner tracks no line or column of its own. Inside a string the scanner ends an unterminated token at `\n` and `\r` only: JSON allows U+2028 and U+2029 there unescaped, and `JSON.stringify` writes them so. A test sweeps every UTF-16 code unit but the surrogates through a string and compares the answer with `JSON.parse`. Between tokens it takes the white space JSON allows, the space, the tab and the two line ends, and one leading byte order mark. A vertical tab, a form feed, a no-break space, U+2028, U+2029 or any later mark there is an `InvalidCharacter` error at its position; a run of them is one error. They scan as `Trivia` carrying the error rather than as `Unknown`: the error alone refuses the text, and the navigator, which reads no scan errors, still finds the value behind the character in place of taking the character for the value. A `//` comment still ends at U+2028 or U+2029, so the separator that ends one is refused, while core's comment runs on to the next line feed or carriage return. Letting it run on would move text that was read as members into the comment without an error. The formatter counts these characters as white space, so it replaces one in a gap it rewrites. An internal module importing a facade module fails the lint, and none does. The parser reaches the node through `internal/node.ts`, which is why the depth cap lives in the zero-dependency leaf `internal/limits.ts` — every recursive surface imports one constant without closing a cycle.

The derivation is one `@effected/source` `LineIndex` per parse, built under its `"unicode"` rule: `\n`, `\r\n`, a bare `\r`, U+2028 and U+2029 each end a line. Counting the two separators is a ruling of the owner, for parity with VS Code's `jsonc-parser`, whose scanner this package ports and which treats them as line breaks; it applies inside a string too, where both are ordinary content that ends nothing; it means a position after a separator sits one line below where an LSP client shows it, and a consumer needing LSP positions rebuilds them from `offset` with a default `LineIndex`.[^owner-unicode] An offset at the `\n` of a `\r\n` reads as the end of its line; the hand-rolled loop this replaced answered `character: -1` there. No parse reaches that offset today (the scanner consumes `\r\n` as one token), so the regression test drives the internal materializer `toDetails` directly. `Jsonc.ParseErrorDetail` satisfies `source`'s `SourceLocation` structurally, and not `SourceDiagnostic`, since it carries no `message`; a type-level test pins both.

## Effect-wrapping policy

Pure synchronous methods where nothing can fail; `Effect` only where the error channel is real — this makes fallibility legible at the call site (an `Effect` return type means "this can produce a `JsoncParseError`") and keeps the pure operations ergonomic without forcing `runSync` on callers.

- **Pure synchronous:** node value extraction, edit application, formatting (computing edits never fails), comment stripping, semantic equality.
- **`Effect`:** parsing, stringifying, modification, the schema decode path.
- **`Result`:** every fallible operation also has a synchronous `Result` twin, and the `Effect` form is *defined in terms of it* via `Effect.fromResult` behind the named span, per the [sync primitive policy](../conventions/sync-primitive-policy.md).
- **`Stream`** for the visitor: demand-driven and `Stream.take`-friendly, with malformed input surfacing as error events in the union rather than the failure channel.

`equals`/`equalsValue` are pure total booleans with a hardened contract: input carrying **any** parse errors compares unequal rather than comparing the recovery parser's best-effort output — malformed input is never equal to anything, including itself.

## Public API shapes

Each operation is a function of its module, with a single optional options parameter rather than overload-object signatures. Only the node has instance methods.

**`JsoncNode.JsoncNode`** is a `Schema.Class` recursive AST node via `Schema.suspend`, with **no parent pointers** — circular references would break structural equality, serialization and Schema encode/decode. Absence is always `Option`, never a `NotFound` error. Its tight token-end offset discipline — node spans never swallow trailing whitespace or comments — is a load-bearing invariant with its own regression tests.

**`JsoncEdit.applyAll`** writes the text once from its start, whatever the number of edits, with every offset taken as one of the source, and **rejects overlapping edits, and edits outside the text, as a defect** (it delegates to `SourceEdit.applyAll` of [`@effected/source`](source.md)): both are a caller wiring error on a hand-constructed array, not recoverable input, so the defect channel is right — a programmer-error guard, not input hardening, and all four format siblings share this posture.

**`JsoncFormat.modify`** treats `value === undefined` as delete (comma handling included) and appends on insert. Layout is decided in the edit computation, never in `Jsonc.stringifyResult`, whose output stays plain `JSON.stringify` text: a generated value is re-indented by line to its position in the document, taken from the sibling's or member's actual line, with the unit and `eol` coming from `formattingOptions` or, absent those, inferred from the document. A line of the document starts after `\n` or `\r` only, so U+2028 or U+2029 in a string neither moves an edit nor lends it an indentation. A new member lines up with the sibling it follows and leaves that sibling's trailing comment with it, which is why an insert can return two edits: a comma at the value and the new line after the comment. `insertAfter` names that sibling and otherwise it is the last entry; an inline container gets no special rule, so the new member opens a line at the sibling's value. `navigate` reports a missing object ancestor as its own `MissingAncestor` result, separate from `Mismatch`, so `createParents` can repair the first and never overwrite the second; with the option off it maps back to the same `JsoncModificationError`. A numeric segment under a missing ancestor still fails, because arrays are never invented. A delete takes the line of an entry that had one to itself and collapses a container left with nothing in it to `{}` or `[]`; it removes the comments inside its cut, between the entry's key and its comma and, for a later entry, back to the preceding comma, and leaves the others. It is defined over `JsoncFormat.modifyResult` and serializes every written value through `Jsonc.stringifyResult`, so its error channel is `JsoncModificationError | JsoncStringifyError`: navigation misses raise the first, and circular, `bigint`, function and symbol values raise the second, exactly as `Jsonc.stringify` would. `JsoncStringifyError` carries no `path`; a caller needing it re-attaches the path it passed. Serialization runs per branch, after navigation, so a mismatch wins over an unserializable value and a delete never serializes. Navigation goes through `internal/navigate.ts`, a scanner-based navigator resolving segments through structural tokens rather than a raw substring match — a correctness property, since a naive backwards string search breaks on keys containing quotes.

Option fields are plain `Schema.optionalKey` with defaults applied at the implementation level (`options?.field ?? default`), keeping the `@public` base annotations tractable; `allowTrailingComma` defaults to `true`, matching the tsconfig/VS Code settings dialect the format exists to serve. The `formattingOptions` of `JsoncFormat.ModifyOptions` accepts `JsoncEdit.FormattingOptionsLike` — the class instance or a structurally matching plain literal — because only the option fields are read and nothing decodes, so requiring construction would buy validation `modify` never performs; `JsoncEdit.FormattingOptions` remains the canonical stored form, the `Like` type is an input accommodation at the boundary only.

## One line ending per formatting pass

`JsoncFormat.format` detects one line ending for the whole document, from the text it is given. With no `eol`, a document that mixes endings can therefore need more than one `format` pass before its output stops changing, because the edits of one pass change which break is the most common. Only line endings differ between passes, never values: `"{\r\r\r\"a\":1}\n\n"` settles by the third pass.

## Value stringify is plain JSON

`Jsonc.stringify` writes exactly what `JSON.stringify(value, null, 2)` writes; comments live only in the document and edit layers, so they never survive a value round trip. Its options reuse the `JsoncEdit.FormattingOptions` vocabulary (`tabSize`, `insertSpaces`) rather than JSON's `space`, so one indent vocabulary covers the formatter and the emitter.

The typed failure set is closed by the underlying primitive rather than invented: circular references and `bigint` are the two exceptions `JSON.stringify` throws, and a top-level unrepresentable is the case where it returns `undefined` instead of a string. **Nested** unrepresentables — functions, `undefined`, symbols — follow `JSON.stringify`'s documented semantics exactly: dropped from objects, `null` in arrays. This is JSON's contract, matched on purpose, and is not "hardened" into a typed error.

## Schema transformation strategy

The string codecs are the reason an Effect-native JSONC library exists at all: `Jsonc.FromString` (the constant between a string and `unknown` on default options), `Jsonc.schemaFromString(Target, options?)` (composes with a target schema, `Schema.Unknown` when the caller wants options and no schema, to yield a `Schema<A, string>` pipeline, threading the target's decode and encode requirements through so a target's service requirements do not silently vanish into `R = never`), and `Jsonc.bind(Target)` (`{ schema, decode, encode }`, both directions derived once — deliberately thin sugar introducing **no new error taxonomy**, both directions failing `Schema.SchemaError` exactly as calling the `Schema` helpers by hand would).

Decode is driven by the internal parser in value mode; encode goes through the stringify path, so circular-reference and `bigint` failures are typed on the encode channel rather than escaping as defects. The domain `JsoncParseError` is constructed directly by the `parse`/`parseTree` path, bypassing `Schema` entirely — a documented contract, which is why `SchemaError` never escapes those methods. The raw schema decode path is the exception: it fails with a `SchemaError` whose issue message is the aggregate parse message, and consumers wanting the domain error normalize at the boundary with `Effect.catchTag("SchemaError", ...)`.

`schemaFromString` is a schema-*producing* function, so each call returns a fresh instance, and v4 derivation caches key by reference — structurally-equal options do not share. Bind the produced schema to a `const` on a hot path; `FromString` is a constant, so the default case needs no such discipline.

## Error set

A restrained aggregate design, correct where a per-error-class explosion would be wrong. Parsing is **error-recovering**: it collects every parse-error detail and fails once with an aggregate carrying the whole batch plus the input, rather than failing at the first bad byte. Each detail is a `Schema.Class` (not an error) carrying a code and a position. Errors are `Schema.TaggedError` with `message` derived via getter from structured fields, never a preformatted string, never a `reason: string`.

## Input hardening

Deeply-nested hostile input must fail through the typed channel — never as a `Cause.Die`, never as a stack overflow. Collection-nesting depth is capped by a shared constant in `src/internal/limits.ts`, a zero-dependency leaf so every recursive surface imports the same cap without closing a cycle; the cap mirrors yaml's composer cap for cross-package parity. jsonc's recursion is spread across several independent surfaces — the parser's value and tree modes, the node walkers, the structural-equality walk, the visitor, and the navigation behind `modify` — and **each is guarded separately**, with no single choke point. Over-deep containers are consumed iteratively by bracket counting so recovery still makes progress; that skip algorithm plus its malformed-closer guard has one implementation, `skipBalancedValue` in `src/internal/skip.ts`, parameterized over a token cursor so the parser, navigator and visitor each keep their own advance discipline over the shared algorithm.

Tree construction is validation-free: a naive `parseTree` is exponential in nesting depth, because `Schema.Class` construction re-validates the recursive `children` field once per level. The parser builds nodes through an internal unsafe path in `internal/node.ts` (never re-exported) that assigns props onto the prototype directly; validity is guaranteed by construction, since every field comes off a scanner token. The public `JsoncNode.JsoncNode.make` and `new` stay fully validating. The one contract the unsafe path carries: absent optional fields must be omitted, never passed as explicit `undefined`.

## Equal and Hash semantics

The AST nodes use plain `Schema.Class` structural equality with no custom equality, load-bearing for the visitor and token tests. `Jsonc.equals`/`equalsValue` implement the *semantic* equality — comment- and format-ignoring, key-order-independent for objects, order-sensitive for arrays — a different relation, so they stay explicit functions rather than overriding structural equality. If a node ever customizes equality it must implement `Hash` too, since `Equal.equals` fast-paths on hash mismatch, and write both methods under their [literal keys](../conventions/module-shape.md#no-computed-member-keys).

## jsonc/yaml parity convention

There is deliberately **no shared-package extraction**: a possible `@effected/text-edit` micro-kernel over Edit/Range/Path/diff is deferred until the shapes prove identical in use. In its place, a binding convention: `JsoncEdit.JsoncEdit`, `JsoncEdit.Range`, `JsoncNode.Path`, `JsoncNode.Segment` and the parse-error-detail shape are **structurally identical** to their `Yaml*` counterparts — same field names, types and optionality, with the same semantics for `applyAll`, `equals` and the composed codec — so codec-generic consumer code can write one function over "a document codec's Edit/Range/Path" and use it against both packages. Two exceptions are recorded rather than fixed: `YamlFormat.FormatOptions` derives its shared fields from `Yaml.StringifyOptions` at runtime by spreading `.fields`, which is not structurally identical even though the names and semantics line up; and `JsoncModificationError` is not bound by the convention at all, since its fields differ from yaml's because the underlying failures differ — the convention binds Edit/Range/Path, not the errors.

## Fingerprinting: canonical JSON and content hashes

`JsoncFingerprint.ts` adds RFC 8785 (JSON Canonicalization Scheme, JCS) serialization plus SHA-256 content hashing over it, for callers needing a stable digest of a JSON value — cache keys, change detection, attestation subjects — independent of key order or source formatting. The pure core is a single recursive JCS emitter: compact output, object keys sorted by UTF-16 code unit, ECMAScript number serialization, and `JSON.stringify` string escaping. It follows the package's `Result` primitive / spanned `Effect` twin arrangement: `canonicalizeResult` is the sync primitive, `canonicalize` is `Effect.fromResult` behind a named span.

Canonicalization is deliberately **stricter** than `Jsonc.stringify`: a fingerprint must never silently alter the document it claims to summarize, so every non-JSON value fails typed instead, carrying a JSON-pointer `path` to the offending value. `JsoncCanonicalizeError`'s closed code set: `UnrepresentableValue` (`undefined`, function, symbol, anywhere), `BigIntValue`, `NonFiniteNumber` (`NaN`/`±Infinity`, which RFC 8785 forbids and `JSON.stringify` would silently null), `NonPlainObject` (anything but a plain object or array — `toJSON` methods are deliberately ignored; encode domain values to plain JSON first), `NestingDepthExceeded` (the shared `MAX_NESTING_DEPTH` cap, which also intercepts cyclic values before they can recurse forever), and `InvalidDigest` (about the hashing twins, below, not the document).

That strictness is the **default**, not the only mode. `JsoncFingerprint.CanonicalizeOptions`, an optional last argument to `canonicalizeResult`, `canonicalize`, `hashResult` and `hash`, opts into one lenient rule per value kind, for consumers that hash decoded YAML or other not-quite-JSON values and must keep existing digests stable (okfit's hand-rolled `Canonical.json` asked for it).[^issue-1121] Every rule is inert on plain JSON input, so lenient output equals strict RFC 8785 there byte for byte, and a property test over `Schema.Json` pins it. The rules:

| Option | Default | Lenient value and its rule |
| --- | --- | --- |
| `bigint` | `"fail"` (`BigIntValue`) | `"number"`: the bare decimal literal. A `bigint` and the `number` of the same value are guaranteed the same text only for a safe integer: past 2^53 a `number` writes its shortest round-trip form (`2 ** 60` → `1152921504606847000`, `2n ** 60n` → `1152921504606846976`) and from `1e21` exponent notation (`1e+21`), while a `bigint` always writes its exact digits. Some larger values coincide (`2 ** 53`, `1e20`); nothing promises it. |
| `undefined` | `"fail"` (`UnrepresentableValue`) | `"omit"`: as `JSON.stringify` — an object member is left out, an array element or a hole is written `null` so indexes never shift. An `undefined` root still fails. |
| `nonFinite` | `"fail"` (`NonFiniteNumber`) | `"null"`: `NaN` and both infinities are written `null`, as `JSON.stringify` writes them (YAML's `.nan` and `.inf` decode to these). |
| `toJSON` | `"ignore"` (a `Date` fails `NonPlainObject`) | `"date"`: a `Date`'s `toJSON` only, the same rule `@effected/crypto`'s `Fingerprint` applies. `"all"`: any object's (arrays included), as `JSON.stringify` does. Called once per position with the member key, the index as a string or `""`, never again on its result; the result is canonicalized under the same options, so a `toJSON` returning `undefined` omits its member under `"omit"`. A throwing `toJSON` fails `UnrepresentableValue` at its path, like a throwing getter. |

No option touches functions, symbols, lone surrogates, other non-plain objects, throwing getters or the depth cap. A cycle therefore still lands on `NestingDepthExceeded` under every lenient rule, whether it runs through properties or through successive `toJSON` results. `nonFinite` goes beyond the three knobs the issue named because YAML decodes `.nan`/`.inf` to non-finite numbers, which okfit's serializer writes `null`; without it a concept carrying one would move from "hashed" to "failed". Lone surrogates remain a known gap against okfit's serializer, which escapes them. Lenient output is deterministic JSON text but no longer RFC 8785 canonical JSON: values differing only where a rule applied fingerprint alike.

Hashing requires core's `Digest.Digest` service (`effect/crypto`) in `R`, and that adds no dependency: `hash`/`hashText` need a real digest backend this package does not own, so the sanctioned pattern is a service required in `R` with the backend supplied by the consumer at the edge (core's `Digest.layerWebCrypto`, or a platform family layer such as `@effect/platform-node`'s `NodeCrypto.layerDigest`). Core's digest cannot fail with a typed error, so `hashText`'s error channel is `never` and `hash` fails only with `JsoncCanonicalizeError`; without `crypto.subtle` a SHA digest dies. This breaks no rule — the dependency policy governs runtime *dependencies* and IO ownership, not service *requirements* threaded through `R`; jsonc's only runtime dependency is the dependency-free `@effected/source`, and it owns no backend.

The sync hashing twins (`hashResult`/`hashTextResult`) bind the platform in the *caller*, not the package: they take a `JsoncFingerprint.Digest` (`(bytes: Uint8Array) => Uint8Array`) and return a `Result`, so a consumer inside a synchronous host hook (a bundler plugin's `preprocess`, a cache `read`/`write` with no fiber to run an `Effect` in) can fingerprint at all — the same shape as `tsconfig-json`'s `TsconfigLoaderSyncOptions`. They are named `*Result`, never `*Sync`, per the [sync primitive policy](../conventions/sync-primitive-policy.md). A caller-supplied digest can fail two ways a `Digest` layer cannot — throwing (an unknown algorithm name) or returning the wrong width — and both arrive as a typed `InvalidDigest` at path `""` rather than crashing the synchronous host. The output format is a cross-package guarantee: exactly 64 lowercase hex characters, no algorithm prefix — the same bare-hex vocabulary `sbom`'s `Sha256Digest` schema decodes, so a fingerprint flows downstream into an attestation subject without jsonc taking a dependency edge on `sbom`. `hashText`/`hashTextResult` additionally expose `normalizeEol` for file content that must fingerprint identically across checkout line-ending settings. The exported `JsoncFingerprint.normalizeEol` is that same normalization, and its body is `LineEnding.normalize` of [`@effected/source`](source.md). Equal JSON values canonicalize (and therefore hash) identically regardless of object key order.

## Observability

`Effect.fn("name")` at public *fallible* boundaries only — parse, tree parse, stringify, modify. Pure synchronous operations carry no `Effect` and no span. The `Result` twins carry no span, since they are not Effects; their `Effect` counterparts keep theirs. `JsoncVisitor.visit` is not span-wrapped: stream construction is lazy and pure, with no clean `Effect.fn` boundary to attach a span to without forcing the stream into an effect it does not need. The library is telemetry-agnostic.

## Testing

`@effect/vitest` with `it.effect` as the default mode; `__test__/` splits per concept. Construct instances via `X.make(...)`, never `new`. The suite is organized around behavior contracts rather than methods: token-end offset discipline, edit byte-minimality, the two equality semantics, delete and insert contracts, offset-preserving comment stripping, the schema decode/encode pipeline, and quote-containing-key navigation. Property tests via `it.effect.prop` assert format idempotence and that parsing comment-stripped text agrees with `JSON.parse`. Hardening regressions pin deep and wide documents, plus structural equality between parser-built and `make`-built nodes.

## Build

Every Effect class factory is written inline with no exported `*_base` const; the synthesized `_base` heritage symbols are suppressed narrowly in the bundler's default config and land in the `issues.json` `suppressed` bucket, keeping it zero-warning. Never widen the suppression.

[^owner-unicode]: The owner ruled on 2026-10-28 that jsonc keeps counting
    U+2028 and U+2029 as line breaks when it adopts `@effected/source`.
[^issue-1121]: Issue 1121, `jsonc: a lenient JsoncFingerprint canonicalization
    mode`, filed for okfit's `Canonical.json`.
