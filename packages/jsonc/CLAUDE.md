# @effected/jsonc

Zero-dependency JSONC parse/edit/format schemas: parse into values or an AST, strip comments offset-preservingly, compute byte-minimal edits, format, modify by path, visit as a `Stream`.

Peer-depends on `effect` only. Two runtime deps: `@effected/telemetry` (pure, for `CauseMessage.fromUnknown`) and the dependency-free `@effected/source` (a regular dependency: pure, no shared-instance contract), whose `LineIndex` derives `Jsonc.ParseErrorDetail`'s `line`/`character` under its `"unicode"` rule — U+2028/U+2029 stay line breaks, an owner ruling for `jsonc-parser` parity, and whose `LineEnding.normalize` is the body of `JsoncFingerprint.normalizeEol`. No IO. Second migration; merged. Six modules in `src/`, each one namespace of the root and a subpath of its own; the engine in `src/internal/`; tests in `__test__/`.

**For the full design:** → `@./okf/modules/jsonc.md`

Load when changing the public API, the error set, the hardening story, or the jsonc/yaml parity convention.

## Engine/facade split

The scanner, parser, navigator and limits in `src/internal/` are a **vendored engine** (~1,245 lines, ported with attribution to Microsoft's `jsonc-parser` design, MIT) — house policy for format packages: vendor and attribute, never take a runtime dep.

The split is a **cycle firewall**, and `noImportCycles` is error-level. The engine returns raw records (`{ code, offset, length }` parse errors, `_tag`-discriminated navigate results); the facade, with `internal/parseErrorDetail.ts`, materializes the `Schema.Class` types and tagged errors, deriving `line`/`character` from `offset`. An internal module importing the facade fails the lint. The parser takes the node class from `internal/node.ts`, which is why the depth cap lives in the zero-dependency leaf `internal/limits.ts`: every recursive surface imports one constant without closing a cycle.

`internal/node.ts` and `internal/parseErrorDetail.ts` hold public classes, not engine: `JsoncNode.ts` and `Jsonc.ts` re-export them by name. They sit there so that `makeNodeUnsafe` and `toDetails` beside them stay off the public modules.

## Hardening invariant

Malformed or hostile input must fail through the typed `E` channel — never as a `Cause.Die` defect, never as `RangeError: Maximum call stack size exceeded`.

`MAX_NESTING_DEPTH = 256` (in `internal/limits.ts`) is enforced independently at five recursive surfaces:

1. `internal/parser.ts` value mode → `NestingDepthExceeded` parse error
2. `internal/parser.ts` tree mode → same
3. `internal/node.ts` walkers (`evaluateNode`, `findAtOffsetImpl`, `buildPath`) → bounded placeholder; reachable only via hand-built trees
4. `Jsonc.ts` `deepEqual` (backs `equals`/`equalsValue`) → returns `false`
5. `JsoncVisitor.ts` `visitValue` → in-band `Error` event, then an iterative `skipDeepContainer()`

`internal/navigate.ts` needs no cap: `skipValue()` is an iterative balanced-bracket skip, so it cannot overflow. The skip algorithm itself (bracket counting over the flat token stream, plus the malformed-closer guard) has a single copy in `internal/skip.ts` (`skipBalancedValue`), parameterized over a token cursor; the parser, navigator and visitor each adapt their own advance discipline to it.

The parser's tree mode constructs nodes via `makeNodeUnsafe` in `internal/node.ts` — a validation-free internal path (not re-exported from `JsoncNode.ts`) that exists because schema construction re-validates the recursive `children` field per node, doubling cost per nesting level (#13). The parser guarantees validity by construction; public `JsoncNode.JsoncNode.make`/`new` remain fully validating.

Errors preserve structure. `JsoncFormat.JsoncModificationError` carries typed `path`/`expected`/`depth`/`offset?` fields — never a `reason: string`.

## Public surface

`src/index.ts` is one `export * as X` line per module, and `__test__/surface.test.ts` pins the keys of each. A class keeps its string identifier (`"JsoncRange"`, `"JsoncParseOptions"`, `"JsoncTextHashOptions"`) where its export name is shorter, and the same test pins every identifier:

- `Jsonc` — `parse`, `parseTree`, `stringify` (`Effect`, failing with the aggregate `JsoncParseError` / `JsoncStringifyError`); `parseResult`, `parseTreeResult`, `stringifyResult` (synchronous `Result` variants the `Effect` forms are defined in terms of); `stripComments`, `equals`, `equalsValue` (pure, total); `FromString` (`unknown`, default options), `schemaFromString(target, options?)` (generic over `RD`/`RE`; with `Schema.Unknown` it is the codec to `unknown` under options), `bind(target)` → a `BoundCodec` `{ schema, decode, encode }` pre-binding both directions, each failing with `Schema.SchemaError` — thin sugar over `schemaFromString(target)` plus `Schema.decodeEffect`/`encodeEffect`, adding no error taxonomy of its own. Plus `JsoncParseError`, `ParseErrorDetail`, `ParseErrorCode`, `ParseOptions` (also what `JsoncVisitor.visit` takes), `JsoncStringifyError`, `StringifyErrorCode`, `StringifyOptions`
- `JsoncNode` — the class `JsoncNode`, `Type`, `Path`, `Segment`: the AST; no parent pointers (they would break equality, serialization and encode/decode)
- `JsoncEdit` — the class `JsoncEdit`, `applyAll` (which delegates to `SourceEdit.applyAll` and **rejects overlapping edits, and edits outside the text, as a thrown defect** — the posture of all four format packages; a programmer-error guard, not input hardening), `Range`, `FormattingOptions`, `FormattingOptionsLike`
- `JsoncFingerprint` — `canonicalizeResult`/`canonicalize` (RFC 8785 canonical JSON, failing typed with `JsoncCanonicalizeError` — deliberately stricter than `Jsonc.stringify`: nested `undefined`/functions/symbols, non-finite numbers and non-plain objects all fail with a JSON-pointer `path`, and the depth cap intercepts cycles — that strictness is the default; `CanonicalizeOptions` (optional last argument to `canonicalize*`/`hash`/`hashResult`, #1121) opts in per value kind to `bigint: "number"`, `undefined: "omit"`, `nonFinite: "null"` and `toJSON: "date" | "all"`, every rule inert on plain JSON, which a `Schema.Json` property test pins byte-for-byte against strict); `hash` / `hashText` (64-char lowercase-hex SHA-256 digests, the same format `@effected/sbom`'s `Sha256Digest` schema decodes — with **no dependency edge on `sbom`**; the `normalizeEol` of `HashTextOptions` opts into CRLF/CR→LF) requiring core's `Digest.Digest` (`effect/crypto`) in `R`, with `hashResult` / `hashTextResult` as their synchronous twins for callers with no fiber — those take the caller's own `JsoncFingerprint.Digest` (`(bytes: Uint8Array) => Uint8Array`, satisfied by a `node:crypto` `createHash` wrapper) and wrap it: a digest that throws or returns anything but 32 bytes fails `InvalidDigest` at path `""` rather than escaping into the synchronous host that called it; they are `*Result`, never `*Sync` — needing a service in `R` adds no dependency, so never "fix" this into an IO-owning dependency; the consumer provides `Digest.layerWebCrypto` or a platform family layer such as `NodeCrypto.layerDigest`; `normalizeEol` (pure, total)
- `JsoncFormat` — `format`, `formatToString`, `modify`, `modifyResult`; `JsoncModificationError`, `ModifyOptions`. The span of `modify` is `effected.jsonc.JsoncModifier.modify`: a span name is frozen and need not match its module
- `JsoncVisitor` — `visit`, `Event`: a SAX `Stream`, infallible at type level

`schemaFromString` and `bind` are schema-producing: bind results to a `const` on hot paths.

**Value-stringify is plain JSON emission, not JSONC.** `Jsonc.stringify` writes what `JSON.stringify(value, null, 2)` writes — comments live only in the document/edit layer, so they never survive a value round-trip. The typed failure is deliberately narrow: `CircularReference`, `BigIntValue` and `TopLevelUnrepresentable` only. **Nested** unrepresentables (functions, `undefined`, symbols) follow `JSON.stringify`'s documented semantics — dropped from objects, nulled in arrays — rather than erroring. Do not "harden" that into a typed error; it is JSON's contract, matched on purpose.

## Working here

```bash
pnpm vitest run packages/jsonc/__test__   # this package's tests
pnpm build --filter @effected/jsonc
```

Tests live in `__test__/`, use `@effect/vitest`, and assert with `assert.*` — never `expect`.

The bundler's default config carries one narrow API Extractor suppression: `{ messageId: "ae-forgotten-export", pattern: "_base" }`, covering the heritage symbols synthesized by inline class factories. Never widen it. `package.json` stays `"private": true` — the bundler emits the publishable manifest.
