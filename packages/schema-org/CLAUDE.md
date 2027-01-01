# @effected/schema-org

schema.org vocabulary as Effect Schema classes, a `JsonLdDocument` that assembles them into one JSON-LD document, a script-safe serializer, and offline conformance validation against the vendored vocabulary.

The one dependency is `@effected/telemetry` (which itself depends only on `effect`), peer-depends on `effect` only, no IO, `"sideEffects": false`. The vendored vocabulary is a compiled TypeScript literal, never a file read — if validation ever needed to *fetch* the vocabulary the package would have to require `FileSystem` or `HttpClient`. Never add a filesystem, network or clock dependency.

**Design docs:**

- `@./okf/modules/schema-org.md` — load before changing the document half: the node vocabulary, `JsonLdDocument`, node identity or the serializer.
- `@./okf/interfaces/schema-org-validate.md` — load before changing the conformance half: `Conformance`, `Vocabulary`, the interned table, the committed data file or the generator.

## The one invariant

**Every string in a graph originates in author-written TSDoc, and `JSON.stringify` does not escape `<`.** A description containing the literal `</script>` closes the JSON-LD block early and injects markup. `toScriptBody()` on a document escapes `<`, `>` and `&` after stringify; there is deliberately **no unescaped text serializer**, because the escaped form is semantically identical to every parser and a second entry point could only be chosen wrongly.

`toJsonLd()` returns the wire *value* and carries the loudest TSDoc in the package: **never `JSON.stringify` it into a page.** It exists because `Schema.encode(JsonLdDocument.JsonLdDocument)` is public regardless, so naming it is the only way to attach the warning.

The `__test__/serializer.test.ts` fixture is mandatory and includes a **positive control** asserting `JSON.stringify` of the same graph *does* contain `</script>`. Without it the escaping assertions pass against an empty graph or a stubbed serializer.

## The modules

One namespace per module, on the root and at `@effected/schema-org/<Module>`. A class is reached through the module of its name (`Person.Person`), and the functions beside it are module exports (`NodeRef.to`, `JsonLdDocument.buildResult`), never statics. `__test__/surface.test.ts` pins every module's keys, and every class's identifier, message and encoded form against `__test__/fixtures/encoded-classes.json`. Never regenerate that file from the current code.

## The vocabulary table stays behind two modules

`src/internal/vocabulary.ts` is ~73 KB. `Vocabulary` and `Conformance` are the only modules that may reach it, and nothing `JsonLdDocument` imports may reach either. That is what keeps the table out of a consumer that only builds documents: a bundler drops it, and an unbundled consumer imports `@effected/schema-org/JsonLdDocument`.

Three checks hold it, since one convenience import would undo it and nothing else would fail: `__test__/entrypoints.test.ts` walks the source with a positive control, `__test__/integration/built-package.int.test.ts` walks the built files, and the bundle budgets of `JsonLdDocument.buildResult` list rows of the table under `absent`.

**No export key may differ from a module name only in case.** A `"./conformance"` beside `Conformance.ts` is one file with it on macOS and Windows. A module is published under its own name, and a key of another name for it is not needed.

## Conventions and gotchas

- **`Schema.optional`, not `Schema.optionalKey` — a scoped exception, not a kit-wide precedent.** Every field originates in a possibly-absent TSDoc tag, so `optionalKey` would make every call site a wall of conditional spreads. Explicit `undefined` is legal and the key is dropped at serialization, which is required anyway: JSON-LD has no undefined and no meaningful null.
- **No schema inheritance.** `APIReference` does not extend `TechArticle`. The `rdfs:subClassOf` chain lives in the vendored vocabulary — the thing the validator reads — and duplicating it in TypeScript would give two sources of truth. Shared fields are spread from the `@public` records `Thing.Fields`, `CreativeWork.Fields`, `TechArticle.Fields`.
- **One arity per property, always the wire shape.** No `T | ReadonlyArray<T>` anywhere. A repeatable property is always an array, even at length one, which is identical to a scalar in the JSON-LD data model. Where arity is uncertain the choice is **many**, because the error costs are asymmetric: wrong toward many costs one pair of brackets, wrong toward one costs a breaking change. `mainEntity` is singular **by schema.org's own definition** — that collapse is not ours to revisit.
- **Node-valued properties hold a `NodeRef`, never an embedded node.** The package declines the inline form at the type level rather than silently flattening one representation into the other.
- **`additional` is the catch-all and the reason the validator is not tautological.** Typed fields are correct by construction; the catch-all is the one door an undefined-on-this-type property can enter through. It is flattened into the node at serialization — a key colliding with a typed field, `@id` or `@type` fails at `JsonLdDocument.buildResult`.
- **Identity is validated at graph assembly, not node construction.** `NodeRef.to` and every `make` are total; `JsonLdDocument.buildResult` raises `NodeRef.InvalidNodeIdError`, `JsonLdDocument.DuplicateNodeIdError` and `JsonLdDocument.ConflictingTermError` on the `E` channel. The `@id` rule is deliberately loose (non-empty, no whitespace, no control characters) because absolute IRIs, `_:blank` and fragments are all legal.
- **A dangling reference is not an error** — it is how a node points at something described on another page. A document's `danglingReferences` reports them so a closed-world consumer can gate; the package refuses to decide whether your graph is closed.
- **The decode direction is declared unimplemented.** Decoding the wire form **succeeds and silently drops the catch-all**, because a flattened term is an excess key — a half-working round trip, which is worse than a failing one. `__test__/JsonLdDocument.test.ts` pins that asymmetry so it cannot start half-working by accident.
- **The conformance side has its own rules** — the interned table's comma-joined index rows, the generator at `lib/scripts/generate-data.ts` over the committed `lib/data/schemaorg-current-https.jsonld` (v30.0, replaced and regenerated in the same commit), and the three-way resolution of prefixed terms. Read the conformance design doc before touching any of them.
- `package.json` stays `"private": true`. The bundler emits the publishable manifest.

## Test and build

```bash
pnpm vitest run packages/schema-org        # this package's tests
pnpm build --filter @effected/schema-org   # from the repo root
```

Tests live in `__test__/`, use `@effect/vitest`, and assert with `assert.*` — **never `expect`**.

A clean build log does not prove a build ran either — a turbo cache hit replays the previous output, so check `dist/prod/issues.json`'s `generatedAt` postdates your last edit.

Inline class factories synthesize `_base` heritage symbols; the bundler's default config suppresses `ae-forgotten-export` narrowly on that pattern. Never widen it — an internal type named on a `@public` signature is genuine surface and must be exported or inlined.
