# @effected/yaml

YAML 1.2 parsing, editing and formatting as Effect schemas. Inputs are strings; outputs are values, documents, edits, streams or typed errors. No IO: peers only on `effect`, with two regular dependencies, the dependency-free `@effected/source` for positions and `@effected/telemetry` for its spans; the lex→CST→compose→stringify engine is vendored from the `yaml` npm package with attribution — never add `yaml` itself as a dependency alongside it.

## Import

```ts
import { Yaml, YamlDocument, YamlFormat, YamlLint } from "@effected/yaml";
```

Every export is a namespace, and each is also a module subpath (`import * as Yaml from "@effected/yaml/Yaml"`): `Yaml`, `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlFormat`, `YamlLint`, `YamlNode`, `YamlToken`, `YamlVisitor`. Import the subpath under esbuild, which keeps every member of a namespace it takes from the root; rolldown drops unused members from either. `YamlDiagnostic`, `YamlDocument`, `YamlEdit`, `YamlNode` and `YamlToken` hold a class or type of their own name, so a type, an `instanceof` or a schema is written with both parts: `YamlDocument.YamlDocument`, `YamlEdit.YamlEdit.make({ ... })`.

## Parsing outside Effect

**`Yaml.parseResult(text, options?)` is the synchronous entry point**: it returns
`Result<unknown, Yaml.YamlParseError>` with no runtime, for a plain test, a script or
a hook. `Yaml.parseAllResult` is its multi-document form, and the only
one for a stream: a second document fails `Yaml.parseResult`. `Yaml.parse` is the
same parse lifted into `Effect`, so never write `Effect.runSync(Yaml.parse(...))`
to get a value synchronously.

```ts
import { Yaml } from "@effected/yaml";
import { Result } from "effect";

const parsed = Yaml.parseResult("name: Alice");
if (Result.isSuccess(parsed)) {
  console.log(parsed.success);
}
```

## Core API

- **`Yaml`** — `parse(text, options?)` / `parseAll(text, options?)` → `Effect<unknown, YamlParseError>`, with the synchronous twins `parseResult` / `parseAllResult` → `Result`; `stringify(value, options?)` → `Effect<string, YamlStringifyError>`; `stripComments`, `equals`/`equalsValue` (pure). `bind(Target)` derives a schema's decode and encode once. String schemas: the constant `Yaml.FromString` (to `unknown`), `Yaml.schemaFromString(Target, options?)` for one document, and `Yaml.schemaAllFromString(Target, options?)` for a stream, where `Target` is the schema of one document. The errors are `Yaml.YamlParseError` and `Yaml.YamlStringifyError`. `Yaml.ParseOptions` fields: `strict` (default `true`), `maxAliasCount` (default `100` — the alias-expansion denial-of-service guard), `uniqueKeys` (default `true`).
- **`Yaml.StringifyOptions`** — construct with `Yaml.StringifyOptions.make({ ... })` (never `new`). Fields: `indent` (default `2`), `lineWidth` (default `0`, which never wraps), `defaultScalarStyle` (`"plain" | "single-quoted" | "double-quoted" | "block-literal" | "block-folded"`, default `"plain"`), `defaultCollectionStyle` (`"block" | "flow"`, default `"block"`), `sortKeys` (default `false`; a comment moves with the entry below it, but for the header of the document, the first block of comments that a blank line divides from what is below; a mapping keeps its order where another one would put an alias above its anchor), `finalNewline` (default `true`), `forceDefaultStyles` (default `false`), and **`indentSequences`** (default `false`) — controls how a block sequence nested under a mapping key is presented: `false` emits it at the key's own column (the kit's byte-compatible legacy form), `true` indents it one level, matching the upstream `yaml` npm package's default output. Top-level sequences stay at column zero either way. `indent` is the width under a mapping key; the later lines of a list entry stand two columns past its `-` at every width.
- **`YamlDiagnostic`** — the class `YamlDiagnostic.YamlDiagnostic`, `fromRaw` and `isFatal`: structured diagnostics (errors AND warnings as data) with staged code unions (`LexErrorCode`, `ComposerErrorCode`, `ModifyErrorCode`, `ParseErrorCode`, `StringifyErrorCode`, and `ErrorCode` over all of them). `StringifyErrorCode` is `CircularReference | UnrepresentableObject | UnrepresentableValue`: `Yaml.stringify` writes a valid `Date` as its quoted ISO 8601 string, and fails typed on any other object that is not a plain object or an array (`UnrepresentableObject`: a `Map`, a `Set`, a class instance) and on a function or symbol (`UnrepresentableValue`), anywhere in the value. `ModifyErrorCode` carries the same codes, and `NestingDepthExceeded`. Convert first: `Object.fromEntries(map)`, `[...set]`, `Schema.encodeSync` for a schema class. A cyclic hand-built AST handed to `YamlDocument.YamlDocument#stringify` fails `CircularReference` on the first re-entry, not `NestingDepthExceeded` at the depth cap.
- **`YamlDocument`** (`parse`/`parseAll` with `parseResult`/`parseAllResult` sync twins; `FromString` and `schemaFromString(options?)` as string schemas; instance `stringify` with a `stringifyResult` twin) / **`YamlNode`** family (`YamlScalar`, `YamlMap`, `YamlSeq`, `YamlPair`, `YamlAlias`) — error-tolerant full AST carrying recovered `errors`/`warnings`. A node's `offset`/`length` spans its value only, never its tag or anchor; read those from `tagRange`/`anchorRange` (on scalars, maps and sequences read from source) instead of re-lexing, and a scalar's text as written (`0.10`, not `0.1`) with `scalar.sourceText(text)`. An empty tagged or anchored scalar (`a: !!null`) is zero-length right after its last property.
- **`YamlEdit`** + `applyAll`, **`YamlFormat`** (`format`/`formatToString`, which keep every comment and normalize the white space; without a range they write LF line ends, also over a CRLF text, and with one they keep the line ends of the text; `modify`/`modifyToString`, structural path-targeted edits, with `modifyResult`/`modifyToStringResult` sync twins; a replacement value's depth budget counts from the document root, so it shrinks with the path) — the edit pipeline, structurally parallel to jsonc's. `applyAll` throws on overlapping edits and on an edit outside the text, so apply edits to the text they were computed from. **`YamlFormat.FormatOptions`** derives every `Yaml.StringifyOptions` field (including `indentSequences`) plus `preserveComments` (default `true`) and `range` (restrict edits to a region). `YamlFormat.modify`/`modifyToString` take a bare `Yaml.StringifyOptions` (not `YamlFormat.FormatOptions` — there is no range to restrict for a path-targeted edit) and lower the replacement value exactly as `Yaml.stringify` does: an array becomes a block sequence, a plain object a block mapping (both in flow style when written into a flow collection), a `Date` its quoted ISO string, a `bigint` renders bare (`a: 10`, keeping a hex or octal source spelling), `undefined` becomes `null`, any other object fails `YamlFormat.YamlModificationError` with `UnrepresentableObject`, and a function or symbol with an `UnrepresentableValue` diagnostic — the typed refusal jsonc's modifier makes for the same values. `YamlModificationError` carries `path`/`diagnostics: ReadonlyArray<YamlDiagnostic.YamlDiagnostic>` — never a collapsed `reason` string.
- **`YamlLint`** — `lint(text, rules, config)` → findings sorted by position; `fixResult(text, rules, config)` → `Result<string, Yaml.YamlParseError>`; `fixReportResult(...)` → `Result<YamlLint.FixReport, Yaml.YamlParseError>` (`{ text, applied, withheld }`); `builtins` is the rule catalog, and `defaultConfig` and `relaxedConfig` are its presets (values of the class `YamlLint.Config`). A custom rule is a `YamlLint.Rule` over a `YamlLint.Context`. To infer a config from existing files: `observe` each, merge with `combineEvidence` from `emptyEvidence`, then `resolveStrictResult` or `resolveLenient`; `inferStrictResult` and `inferLenient` do it for one text. **A fix never changes what the text parses to.** `fixResult` composes its output again and withholds any fix that changed a value, an anchor, an alias or a tag in any document, so it is safe to write the result back without re-checking it. A withheld fix stays a finding of `lint`, and `fixReportResult` names it with a reason: `"overlap"` (an earlier fix took the span), `"value-change"`, or `"unverified"` (the re-parse budget of 128 trials ran out). A custom rule's fix that reaches outside the text (an `offset` or `length` that is not an integer of zero or more, or an end past `text.length`) is never applied and is listed as `"value-change"`; the other fixes still apply. This binds a custom rule too: a fix that rewrites content (`TODO` to `DONE`) is withheld, so apply a content edit with `YamlEdit.applyAll` instead. `fixResult` fails with `Yaml.YamlParseError` only when the first document has a fatal parse error.
- **`YamlToken`** — `tokenizeResult(text)` → every positioned token, malformed input included (lexical errors are `"error"`-kind tokens), and `stream(text)` for the same as a `Stream`.
- **`YamlVisitor`** — `visit(text, options?)` → SAX-style `Stream<YamlVisitor.Event>`; diagnostics surface as `Error` events, never a stream failure.
- **Positions: `LineIndex`** of `@effected/source` (`import * as LineIndex from "@effected/source/LineIndex"`; this package re-exports none of it) — every `line`/`character` the package reports is a `LineIndex` position: zero-based, UTF-16 code units, U+2028/U+2029 NOT line breaks. Diagnostics, tokens, a rule's `context.lines` and lint findings all use `LineIndex.make(text).positionAt(offset)` (`\n` / `\r\n` / bare `\r`), and the parser breaks lines at a bare `\r` too, so a bare-CR document parses and lints as its LF twin. To convert your own offsets over a parsed text, or an LSP `Position`/`Range` back (`offsetAt`, `rangeOf`), build `LineIndex.make(text)` once and query it — never hand-roll the loop. `YamlDiagnostic.fromRaw(text | SourceIndex, raw)` takes a prebuilt index, typed as the structural `SourceIndex` so a second installed copy's `LineIndex` is accepted. A diagnostic satisfies `SourceDiagnostic<YamlDiagnostic.ErrorCode>`, a token satisfies `SourceLocation`.

## Usage

```ts
import { Yaml } from "@effected/yaml";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  return yield* Yaml.parse("name: Alice\ntags:\n  - a\n  - b");
});
```

```ts
import { Yaml } from "@effected/yaml";
import { Effect } from "effect";

// duplicate keys fail by default; opt out explicitly
const value = Effect.runSync(Yaml.parse("a: 1\na: 2", Yaml.ParseOptions.make({ uniqueKeys: false })));
```

Parse → mutate the plain value → stringify round-trip for a YAML config file, run from a synchronous context (e.g. a lint-staged hook) with `Yaml.parseResult` and a `Result` check:

```ts
import { Yaml } from "@effected/yaml";
import { Effect, Result } from "effect";

interface WorkspaceConfig {
  packages?: string[];
  [key: string]: unknown;
}

const STRINGIFY_OPTIONS = Yaml.StringifyOptions.make({ indent: 2, lineWidth: 0 });

function updatePackagesList(source: string, packages: ReadonlyArray<string>): string {
  const parsed = Yaml.parseResult(source);
  if (Result.isFailure(parsed)) {
    throw new Error(`Invalid YAML: ${parsed.failure.message}`);
  }
  const config = { ...(parsed.success as WorkspaceConfig), packages: [...packages].sort() };
  return Effect.runSync(Yaml.stringify(config, STRINGIFY_OPTIONS));
}
```

## Testing machinery

None exported (the yaml-test-suite compliance harness is internal CI, not shipped).

## Gotchas

- Duplicate keys fail by default (`uniqueKeys: true`).
- A scalar tagged `!!int`, `!!float`, `!!bool` or `!!null` whose text has another form (`!!int 7x`, `!!bool yes`, a no-break space beside the number) has no plain value: every function that reads one fails with an `InvalidTagValue` diagnostic at the text. `YamlDocument.parse` succeeds, keeps the text as a string and lists the diagnostic in `errors`.
- A mapping or a list used as a key (`{a: 1}: 2`, or an alias of one) has no place in a plain value: every function that reads one fails with a `CollectionKey` diagnostic at the key. An unquoted template key such as `{{ name }}: x` is one too: quote it. `YamlDocument.parse` represents the key as a node; `toValue()` on a document or a node cannot fail and writes it as `""`.
- **Every function that reads one document fails on a stream of several**, with a `MultiDocumentStream` diagnostic at the second document and a message that names what reads them all: `Yaml.parse`, `Yaml.FromString`, `Yaml.schemaFromString`, `Yaml.bind`, `YamlDocument.parse`, `YamlDocument.schemaFromString`. For a Kubernetes manifest or a `pnpm-lock.yaml`, use `Yaml.parseAll`, `Yaml.schemaAllFromString` or `YamlDocument.parseAll`. `YamlFormat.format` and `YamlLint` take a stream.
- White space is the space and the tab only. A plain value loses those at its ends and keeps everything else: a no-break space, U+2028 or U+3000 pasted beside a key or a value is part of it, and one in a tag is refused. A byte order mark is skipped where a document starts and is content anywhere else.
- `defaultScalarStyle` is a preference: a string that style cannot hold, such as one with a control character or one in a flow collection under a block style, is written double-quoted so that it reads back.
- Per-node comments (`commentBefore`, `comment`, `spaceBefore` on every scalar, collection and alias) round-trip through the node path — `YamlDocument.YamlDocument#stringify` and `YamlFormat`. The value path has no nodes to carry them: `Yaml.parse` → `Yaml.stringify` works on plain values and emits no comments.
- Each comment field has one meaning. `comment` is behind the node: for a flow collection behind the closing bracket, for a block one the lines below its last entry. `commentInside` on a `YamlMap` or a `YamlSeq` is the lines of a flow collection before the closing bracket. `comment` on a `YamlPair` is the one on the line of the `:` of an entry with a `?`; in `a: # c` with the value below, it is the key's. A `YamlVisitor` comment event has the `placement` `"leading"`, `"trailing"`, `"inside"` or `"entry"` for these places, so match on it exhaustively.
- Removing a key or an item with `YamlFormat.modify(text, path, undefined)` removes the comment above it too, except at the top of the document: what stands above the first key or item is the header, and stays.
- Replacing one scalar with another through `YamlFormat.modify` changes that scalar only. Every other edit writes the document again: spacing is normalized, while comments and CRLF line ends stay (a mixed file takes the break most of its lines end with). A `[…]` or `{…}` with a comment between its brackets is written one entry to a line, and so is every one around it. The header stays at the top, except above a root `{…}` or `[…]` with no `---`: adding an entry there writes it inside the brackets, above the first entry.
- `indentSequences` defaults to `false`: a block sequence nested under a mapping key sits at the key's own column, not indented one level under it. Code migrating from another YAML stringifier that indents sequences by default needs `{ indentSequences: true }` to match its byte output.
- Adversarial input (including billion-laughs alias bombs) fails through typed errors — the alias-expansion budget guards materialization, not just input depth; composer nesting caps at 256. A document past it reports that one error and nothing else, and reading stops there: `parseAll` reads no later document.
- Reading YAML costs most of the vendored engine in a bundle, and `YamlLint` adds its rule catalog. Writing alone (`Yaml.stringify`) costs about a seventh of reading. Weigh that in a bundle-sensitive consumer.
- Schema factories return fresh instances per call — bind to a `const`, or use `Yaml.FromString`.
